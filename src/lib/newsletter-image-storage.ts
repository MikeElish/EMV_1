import "server-only";
import { mkdir, unlink, writeFile } from "fs/promises";
import path from "path";

const UPLOAD_DIR = path.join(process.cwd(), "public", "uploads", "newsletter");

export async function uploadNewsletterImage(buffer: Buffer, filename: string): Promise<string> {
  await mkdir(UPLOAD_DIR, { recursive: true });
  const safe = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
  await writeFile(path.join(UPLOAD_DIR, safe), buffer);
  return `/uploads/newsletter/${safe}`;
}

export async function deleteNewsletterImage(url: string): Promise<void> {
  try {
    await unlink(path.join(UPLOAD_DIR, path.basename(url)));
  } catch {
    // ignore
  }
}
