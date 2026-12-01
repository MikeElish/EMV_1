import { readdir } from "fs/promises";
import path from "path";
import sharp from "sharp";

const UPLOAD_DIR = path.join(process.cwd(), "public", "uploads", "products");

async function main() {
  let converted = 0;
  let skipped = 0;
  let failed = 0;

  const entries = await readdir(UPLOAD_DIR).catch(() => [] as string[]);
  const jpegs = entries.filter((name) => /\.jpe?g$/i.test(name));

  for (const filename of jpegs) {
    const input = path.join(UPLOAD_DIR, filename);
    const output = path.join(UPLOAD_DIR, filename.replace(/\.jpe?g$/i, ".webp"));

    try {
      if (entries.includes(path.basename(output))) {
        skipped++;
        continue;
      }
      await sharp(input).webp({ quality: 90 }).toFile(output);
      converted++;
      console.log(`converted: ${filename} -> ${path.basename(output)}`);
    } catch (err) {
      failed++;
      console.error(`failed: ${filename}`, err);
    }
  }

  console.log(`\nDone: ${converted} converted, ${skipped} already exist, ${failed} failed`);
}

main();
