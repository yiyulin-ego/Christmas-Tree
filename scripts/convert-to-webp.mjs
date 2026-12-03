import { copyFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const photosDirectory = path.join(projectRoot, "photos");
const backupDirectory = path.join(projectRoot, ".originals", "photos");
const convertibleExtensions = new Set([".jpg", ".jpeg", ".png"]);

await mkdir(backupDirectory, { recursive: true });
const entries = await readdir(photosDirectory, { withFileTypes: true });
const files = entries.filter(
  (entry) => entry.isFile() && convertibleExtensions.has(path.extname(entry.name).toLowerCase()),
);

for (const file of files) {
  const source = path.join(photosDirectory, file.name);
  await copyFile(source, path.join(backupDirectory, file.name));
}

for (const file of files) {
  const source = path.join(photosDirectory, file.name);
  const output = path.join(photosDirectory, `${path.basename(file.name, path.extname(file.name))}.webp`);
  const temporary = `${output}.tmp`;
  await sharp(source)
    .rotate()
    .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 78, effort: 5 })
    .toFile(temporary);
  const outputStat = await stat(temporary);
  if (!outputStat.size) throw new Error(`${file.name} 转换失败`);
  await rename(temporary, output);
  try {
    await rm(source, { force: true });
  } catch {
    console.warn(`WebP 已生成，但原图被占用，暂时保留：${file.name}`);
  }
  console.log(`${file.name} -> ${path.basename(output)}`);
}

console.log(`完成：${files.length} 张图片已转换为 WebP，原图备份在 .originals/photos`);
