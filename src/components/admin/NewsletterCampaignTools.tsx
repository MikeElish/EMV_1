"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createCampaign, sendCampaign, deleteCampaign, type CampaignView, type CampaignInput } from "@/actions/admin/newsletter-campaign";
import { Modal } from "@/components/Modal";
import { CrmTableScroll, STICKY_THEAD } from "@/components/admin/CrmTableFrame";

export function CampaignTools({ campaigns }: { campaigns: CampaignView[] }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Рассылки</h1>
          <p className="text-xs text-foreground/50">
            Поздравления и рекламные письма с картинкой в теле письма. Отправка идёт пачками с задержкой, чтобы снизить риск попадания в спам.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="rounded-md bg-foreground px-4 py-1.5 text-sm font-medium text-background"
        >
          + Новая рассылка
        </button>
      </div>

      {result && <p className={`mt-2 text-sm ${result.ok ? "text-green-600" : "text-red-600"}`}>{result.message}</p>}

      <CrmTableScroll className="mt-3">
        <table className="w-full text-sm">
          <thead className={STICKY_THEAD}>
            <tr className="text-left text-foreground/50">
              <th className="py-2 pr-3">Тема</th>
              <th className="py-2 pr-3">Статус</th>
              <th className="py-2 pr-3">Получателей</th>
              <th className="py-2 pr-3">Отправлено</th>
              <th className="py-2 pr-3">Ошибок</th>
              <th className="py-2 pr-3">Дата создания</th>
              <th className="py-2"></th>
            </tr>
          </thead>
          <tbody>
            {campaigns.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-foreground/40">Рассылок пока нет.</td>
              </tr>
            ) : (
              campaigns.map((c) => (
                <tr key={c.id} className="border-b border-foreground/10">
                  <td className="py-2 pr-3">{c.subject}</td>
                  <td className="py-2 pr-3">
                    <CampaignStatus status={c.status} />
                  </td>
                  <td className="py-2 pr-3">{c.totalCount}</td>
                  <td className="py-2 pr-3">{c.sentCount}</td>
                  <td className="py-2 pr-3">{c.failedCount}</td>
                  <td className="py-2 pr-3">{new Date(c.createdAt).toLocaleString("ru-RU")}</td>
                  <td className="py-2 text-right">
                    {c.status === "draft" && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={async () => {
                          setLoading(true);
                          setResult(null);
                          const r = await sendCampaign(c.id);
                          setLoading(false);
                          setResult(r.ok ? { ok: true, message: "Рассылка отправлена" } : { ok: false, message: r.error });
                          router.refresh();
                        }}
                        className="text-sm text-blue-600 hover:underline disabled:opacity-50"
                      >
                        Отправить
                      </button>
                    )}
                    {c.status === "draft" && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={async () => {
                          if (!confirm("Удалить рассылку?")) return;
                          setLoading(true);
                          const r = await deleteCampaign(c.id);
                          setLoading(false);
                          if (r.ok) router.refresh();
                        }}
                        className="ml-3 text-sm text-red-600 hover:underline disabled:opacity-50"
                      >
                        Удалить
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </CrmTableScroll>

      {creating && <CampaignForm onClose={() => setCreating(false)} />}
    </>
  );
}

function CampaignStatus({ status }: { status: string }) {
  const map: Record<string, { label: string; className: string }> = {
    draft: { label: "Черновик", className: "text-foreground/60" },
    sending: { label: "Отправка...", className: "text-amber-600" },
    sent: { label: "Отправлено", className: "text-green-600" },
  };
  const s = map[status] ?? { label: status, className: "text-foreground/60" };
  return <span className={s.className}>{s.label}</span>;
}

function CampaignForm({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [includeSubscribers, setIncludeSubscribers] = useState(true);
  const [data, setData] = useState<CampaignInput>({
    subject: "",
    bodyText: "",
    bodyHtml: "",
    senderName: "",
    extraEmails: "",
    includeSubscribers: true,
  });

  async function submit() {
    setLoading(true);
    setResult(null);

    let image: { buffer: Uint8Array; name: string; type: string } | undefined;
    if (file) {
      image = { buffer: new Uint8Array(await file.arrayBuffer()), name: file.name, type: file.type };
    }

    const r = await createCampaign({ ...data, includeSubscribers }, image);
    setLoading(false);
    if (!r.ok) {
      setResult({ ok: false, message: r.error });
      return;
    }
    setResult({ ok: true, message: "Рассылка создана" });
    router.refresh();
    setTimeout(onClose, 500);
  }

  return (
    <Modal onClose={onClose} title="Новая рассылка" maxWidthClassName="max-w-2xl">
      <div className="space-y-4">
        {result && <p className={`text-sm ${result.ok ? "text-green-600" : "text-red-600"}`}>{result.message}</p>}

        <label className="block text-sm">
          <span className="text-foreground/60">Тема письма</span>
          <input
            type="text"
            value={data.subject}
            onChange={(e) => setData({ ...data, subject: e.target.value })}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-background px-2 py-1.5 text-sm"
          />
        </label>

        <label className="block text-sm">
          <span className="text-foreground/60">От имени</span>
          <input
            type="text"
            value={data.senderName}
            onChange={(e) => setData({ ...data, senderName: e.target.value })}
            placeholder="EMV"
            className="mt-1 w-full rounded-md border border-foreground/20 bg-background px-2 py-1.5 text-sm"
          />
        </label>

        <label className="block text-sm">
          <span className="text-foreground/60">Картинка</span>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="mt-1 block w-full text-sm"
          />
          <span className="text-xs text-foreground/40">Будет встроена в тело письма (inline). Вставьте в HTML ниже плейсхолдер {'{{image}}'}.</span>
        </label>

        <label className="block text-sm">
          <span className="text-foreground/60">HTML-тело письма</span>
          <textarea
            value={data.bodyHtml}
            onChange={(e) => setData({ ...data, bodyHtml: e.target.value })}
            rows={6}
            placeholder="<p>С Новым годом!</p>\n<p>{{image}}</p>"
            className="mt-1 w-full rounded-md border border-foreground/20 bg-background px-2 py-1.5 text-sm font-mono"
          />
        </label>

        <label className="block text-sm">
          <span className="text-foreground/60">Текстовая версия (для клиентов без HTML)</span>
          <textarea
            value={data.bodyText}
            onChange={(e) => setData({ ...data, bodyText: e.target.value })}
            rows={4}
            placeholder="С Новым годом!"
            className="mt-1 w-full rounded-md border border-foreground/20 bg-background px-2 py-1.5 text-sm font-mono"
          />
        </label>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={includeSubscribers}
            onChange={(e) => setIncludeSubscribers(e.target.checked)}
          />
          <span>Включить подтверждённых подписчиков</span>
        </label>

        <label className="block text-sm">
          <span className="text-foreground/60">Дополнительные адреса</span>
          <textarea
            value={data.extraEmails}
            onChange={(e) => setData({ ...data, extraEmails: e.target.value })}
            rows={4}
            placeholder="По одному в строке: email@example.com Имя"
            className="mt-1 w-full rounded-md border border-foreground/20 bg-background px-2 py-1.5 text-sm font-mono"
          />
        </label>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={loading} className="rounded-md border border-foreground/20 px-3 py-1.5 text-sm">
            Отмена
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={loading || !data.subject.trim() || (!data.bodyHtml.trim() && !data.bodyText.trim())}
            className="rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background disabled:opacity-50"
          >
            {loading ? "Создание..." : "Создать рассылку"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
