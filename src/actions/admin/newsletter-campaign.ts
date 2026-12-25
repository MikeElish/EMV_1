"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { accessDenied, requireSection } from "@/lib/access-server";
import { sendSiteMail } from "@/lib/mailer";
import { uploadNewsletterImage, deleteNewsletterImage } from "@/lib/newsletter-image-storage";
import { unsubscribeUrl, oneClickUnsubscribeUrl } from "@/lib/newsletter";

export type ActionResult = { ok: true } | { ok: false; error: string };

export type CampaignInput = {
  subject: string;
  bodyText: string;
  bodyHtml: string;
  senderName?: string;
  extraEmails?: string;
  includeSubscribers?: boolean;
};

export type CampaignView = {
  id: string;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  imageUrl: string | null;
  imageName: string | null;
  senderName: string | null;
  extraEmails: string;
  includeSubscribers: boolean;
  status: string;
  totalCount: number;
  sentCount: number;
  failedCount: number;
  sentAt: Date | null;
  createdAt: Date;
};

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const BATCH_SIZE = 50;
const DELAY_MS = 2000;

function parseEmails(text: string): { email: string; name: string | null }[] {
  const result: { email: string; name: string | null }[] = [];
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^([^\s,;<>]+@[^\s,;<>]+\.[^\s,;<>]+)(?:[\s\t;]+(.*))?$/);
    if (!match) continue;
    const raw = match[1].toLowerCase();
    if (!EMAIL.test(raw)) continue;
    if (seen.has(raw)) continue;
    seen.add(raw);
    const name = match[2]?.trim().slice(0, 120) || null;
    result.push({ email: raw, name });
  }
  return result;
}

export async function listCampaigns(): Promise<CampaignView[]> {
  await requireSection("crm.newsletter");
  return prisma.newsletterCampaign.findMany({
    orderBy: { createdAt: "desc" },
  });
}

export async function getCampaign(id: string): Promise<CampaignView | null> {
  await requireSection("crm.newsletter");
  return prisma.newsletterCampaign.findUnique({ where: { id } });
}

export async function createCampaign(
  input: CampaignInput,
  image?: { buffer: Uint8Array; name: string; type: string }
): Promise<ActionResult & { id?: string }> {
  const denied = await accessDenied("crm.newsletter");
  if (denied) return denied;

  if (!input.subject.trim()) return { ok: false, error: "Укажите тему письма" };
  if (!input.bodyText.trim() && !input.bodyHtml.trim()) return { ok: false, error: "Введите текст письма" };

  let imageUrl: string | null = null;
  let imageName: string | null = null;
  if (image) {
    imageUrl = await uploadNewsletterImage(Buffer.from(image.buffer), image.name);
    imageName = image.name;
  }

  const campaign = await prisma.newsletterCampaign.create({
    data: {
      subject: input.subject.trim(),
      bodyText: input.bodyText.trim(),
      bodyHtml: input.bodyHtml.trim(),
      imageUrl,
      imageName,
      senderName: input.senderName?.trim() || null,
      extraEmails: input.extraEmails?.trim() || "",
      includeSubscribers: input.includeSubscribers ?? true,
      status: "draft",
    },
  });

  revalidatePath("/admin/crm/newsletter");
  return { ok: true, id: campaign.id };
}

export async function updateCampaign(
  id: string,
  input: CampaignInput,
  image?: { buffer: Uint8Array; name: string; type: string } | null
): Promise<ActionResult> {
  const denied = await accessDenied("crm.newsletter");
  if (denied) return denied;

  const existing = await prisma.newsletterCampaign.findUnique({ where: { id } });
  if (!existing) return { ok: false, error: "Рассылка не найдена" };
  if (existing.status === "sent") return { ok: false, error: "Отправленную рассылку нельзя редактировать" };

  let imageUrl = existing.imageUrl;
  let imageName = existing.imageName;
  if (image) {
    if (imageUrl) await deleteNewsletterImage(imageUrl);
    imageUrl = await uploadNewsletterImage(Buffer.from(image.buffer), image.name);
    imageName = image.name;
  }

  await prisma.newsletterCampaign.update({
    where: { id },
    data: {
      subject: input.subject.trim(),
      bodyText: input.bodyText.trim(),
      bodyHtml: input.bodyHtml.trim(),
      imageUrl,
      imageName,
      senderName: input.senderName?.trim() || null,
      extraEmails: input.extraEmails?.trim() || "",
      includeSubscribers: input.includeSubscribers ?? true,
    },
  });

  revalidatePath("/admin/crm/newsletter");
  return { ok: true };
}

export async function deleteCampaign(id: string): Promise<ActionResult> {
  const denied = await accessDenied("crm.newsletter");
  if (denied) return denied;

  const campaign = await prisma.newsletterCampaign.findUnique({ where: { id } });
  if (!campaign) return { ok: false, error: "Рассылка не найдена" };
  if (campaign.imageUrl) await deleteNewsletterImage(campaign.imageUrl);

  await prisma.newsletterCampaign.delete({ where: { id } });
  revalidatePath("/admin/crm/newsletter");
  return { ok: true };
}

export async function sendCampaign(id: string): Promise<ActionResult> {
  const denied = await accessDenied("crm.newsletter");
  if (denied) return denied;

  const campaign = await prisma.newsletterCampaign.findUnique({ where: { id } });
  if (!campaign) return { ok: false, error: "Рассылка не найдена" };
  if (campaign.status === "sent") return { ok: false, error: "Рассылка уже отправлена" };

  // Build recipient list
  const recipients: { email: string; name: string | null; token: string | null }[] = [];
  const seen = new Set<string>();

  if (campaign.includeSubscribers) {
    const subscribers = await prisma.newsletterSubscriber.findMany({
      where: { confirmedAt: { not: null }, unsubscribedAt: null },
    });
    for (const s of subscribers) {
      if (seen.has(s.email)) continue;
      seen.add(s.email);
      recipients.push({ email: s.email, name: null, token: s.token });
    }
  }

  const extras = parseEmails(campaign.extraEmails);
  for (const e of extras) {
    if (seen.has(e.email)) continue;
    seen.add(e.email);
    recipients.push({ email: e.email, name: e.name, token: null });
  }

  await prisma.newsletterCampaignRecipient.deleteMany({ where: { campaignId: id } });
  await prisma.newsletterCampaignRecipient.createMany({
    data: recipients.map((r) => ({ campaignId: id, email: r.email, name: r.name, status: "pending" })),
  });

  await prisma.newsletterCampaign.update({
    where: { id },
    data: { status: "sending", totalCount: recipients.length, sentCount: 0, failedCount: 0 },
  });

  // Load image
  let imageBuffer: Buffer | null = null;
  let imageCid = "newsletter-image";
  if (campaign.imageUrl) {
    try {
      const { default: fs } = await import("fs/promises");
      const path = await import("path");
      imageBuffer = await fs.readFile(path.join(process.cwd(), "public", campaign.imageUrl));
    } catch {
      imageBuffer = null;
    }
  }

  const fromName = campaign.senderName || "EMV";
  const subject = campaign.subject;

  let sent = 0;
  let failed = 0;

  for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
    const batch = recipients.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (recipient) => {
        const person = recipient.name?.split(/\s*[(,]/)[0].trim();
        const hello = person ? `Здравствуйте, ${person}!` : "Здравствуйте!";
        const unsubscribeLink = recipient.token ? unsubscribeUrl(recipient.token) : undefined;
        const oneClick = recipient.token ? oneClickUnsubscribeUrl(recipient.token) : undefined;

        let html = campaign.bodyHtml;
        let text = campaign.bodyText;

        // Replace placeholders
        html = html.replace(/\{\{name\}\}/g, person || "").replace(/\{\{email\}\}/g, recipient.email);
        text = text.replace(/\{\{name\}\}/g, person || "").replace(/\{\{email\}\}/g, recipient.email);

        // Insert image if exists
        if (imageBuffer) {
          html = html.replace(
            /\{\{image\}\}/g,
            `<img src="cid:${imageCid}" alt="" style="max-width:100%;height:auto;display:block">`
          );
        } else {
          html = html.replace(/\{\{image\}\}/g, "");
        }

        // Footer with unsubscribe
        const footerHtml = `<div style="margin-top:24px;padding-top:12px;border-top:1px solid #e5e5e5;font-family:Arial,sans-serif;font-size:13px;color:#555">
  <p style="margin:0">С уважением,<br><b style="color:#111">команда EMV</b></p>
  <p style="margin:6px 0 0"><a href="https://emv.one" style="color:#555">emv.one</a></p>
  ${unsubscribeLink ? `<p style="margin:6px 0 0">Если больше не хотите получать рассылку, <a href="${unsubscribeLink}" style="color:#555">отписаться</a>.</p>` : ""}
</div>`;
        const footerText = `\n\n--\nС уважением,\nкоманда EMV\nemv.one${unsubscribeLink ? `\nОтписаться: ${unsubscribeLink}` : ""}`;

        const attachments = imageBuffer
          ? [
              {
                filename: campaign.imageName || "image.jpg",
                content: imageBuffer,
                cid: imageCid,
              },
            ]
          : undefined;

        const headers: Record<string, string> = {
          Precedence: "bulk",
          "X-Mailer": "EMV Newsletter",
        };
        if (unsubscribeLink) {
          headers["List-Unsubscribe"] = `<${unsubscribeLink}>`;
          if (oneClick) headers["List-Unsubscribe-Post"] = `List-Unsubscribe=One-Click<${oneClick}>`;
        }

        try {
          await sendSiteMail({
            to: recipient.email,
            subject,
            text: text + footerText,
            html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#111;line-height:1.5">
  ${hello ? `<p>${hello}</p>` : ""}
  ${html}
</div>${footerHtml}`,
            attachments,
            headers,
          });
          await prisma.newsletterCampaignRecipient.updateMany({
            where: { campaignId: id, email: recipient.email },
            data: { status: "sent", sentAt: new Date() },
          });
          sent++;
        } catch (error) {
          const message = error instanceof Error ? error.message : "Ошибка отправки";
          await prisma.newsletterCampaignRecipient.updateMany({
            where: { campaignId: id, email: recipient.email },
            data: { status: "failed", error: message },
          });
          failed++;
        }
      })
    );

    if (i + BATCH_SIZE < recipients.length) {
      await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
    }
  }

  await prisma.newsletterCampaign.update({
    where: { id },
    data: { status: "sent", sentCount: sent, failedCount: failed, sentAt: new Date() },
  });

  revalidatePath("/admin/crm/newsletter");
  return { ok: true };
}
