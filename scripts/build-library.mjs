import { readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const photosDirectory = path.join(projectRoot, "photos");
const musicDirectory = path.join(projectRoot, "music");
const imageExtensions = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic", ".heif", ".avif"]);
const audioExtensions = new Set([".mp3", ".m4a", ".aac", ".wav", ".ogg", ".flac"]);

async function listFiles(directory) {
  try {
    await stat(directory);
  } catch {
    return [];
  }
  const entries = await readdir(directory, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true, sensitivity: "base" }));
}

function preferWebp(files) {
  const webpNames = new Set(
    files.filter((name) => path.extname(name).toLowerCase() === ".webp").map((name) => name.toLowerCase()),
  );
  return files.filter((name) => {
    const extension = path.extname(name).toLowerCase();
    if (extension === ".webp") return true;
    const webpName = `${name.slice(0, -extension.length)}.webp`.toLowerCase();
    return !webpNames.has(webpName);
  });
}

const [rootFiles, photoFiles, musicFiles] = await Promise.all([
  listFiles(projectRoot),
  listFiles(photosDirectory),
  listFiles(musicDirectory),
]);
const rootPhotos = preferWebp(rootFiles)
  .filter((name) => imageExtensions.has(path.extname(name).toLowerCase()))
  .map((name) => ({ id: `root:${name}`, name, url: encodeURIComponent(name) }));
const photos = preferWebp(photoFiles)
  .filter((name) => imageExtensions.has(path.extname(name).toLowerCase()))
  .map((name) => ({ id: `photos:${name}`, name, url: `photos/${encodeURIComponent(name)}` }));
const rootMusic = rootFiles.filter((name) => audioExtensions.has(path.extname(name).toLowerCase()));
const folderMusic = musicFiles.filter((name) => audioExtensions.has(path.extname(name).toLowerCase()));
const musicNames = [...rootMusic, ...folderMusic].sort(
  (a, b) => Number(!/^bgm\./i.test(a)) - Number(!/^bgm\./i.test(b)),
);
const musicName = musicNames[0];
const music = musicName
  ? {
      id: rootMusic.includes(musicName) ? `root:${musicName}` : `music:${musicName}`,
      name: musicName,
      url: rootMusic.includes(musicName) ? encodeURIComponent(musicName) : `music/${encodeURIComponent(musicName)}`,
    }
  : null;

const library = {
  updatedAt: new Date().toISOString(),
  photos: [...rootPhotos, ...photos],
  music,
};
await writeFile(path.join(projectRoot, "library.json"), `${JSON.stringify(library, null, 2)}\n`);
await writeFile(
  path.join(projectRoot, "library.js"),
  `window.CHRISTMAS_LIBRARY = ${JSON.stringify(library, null, 2)};\n`,
);
console.log(`library.json: ${library.photos.length} 张照片，${music ? music.name : "没有音乐"}`);
