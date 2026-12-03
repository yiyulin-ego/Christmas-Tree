import { createReadStream } from "node:fs";
import { mkdir, readdir, stat } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const photosDirectory = path.join(projectRoot, "photos");
const musicDirectory = path.join(projectRoot, "music");
const host = process.env.HOST || "0.0.0.0";
const port = Number(process.env.PORT || 8787);

const imageExtensions = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic", ".heif", ".avif"]);
const audioExtensions = new Set([".mp3", ".m4a", ".aac", ".wav", ".ogg", ".flac"]);
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".avif": "image/avif",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
};

await mkdir(photosDirectory, { recursive: true });
await mkdir(musicDirectory, { recursive: true });

function sendJson(response, body, status = 200) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}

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

async function buildLibrary() {
  const rootFiles = await listFiles(projectRoot);
  const rootPhotos = preferWebp(rootFiles)
    .filter((name) => imageExtensions.has(path.extname(name).toLowerCase()))
    .map((name) => ({ id: `root:${name}`, name, url: encodeURIComponent(name) }));
  const folderPhotos = preferWebp(await listFiles(photosDirectory))
    .filter((name) => imageExtensions.has(path.extname(name).toLowerCase()))
    .map((name) => ({ id: `photos:${name}`, name, url: `photos/${encodeURIComponent(name)}` }));
  const rootMusic = rootFiles.filter((name) => audioExtensions.has(path.extname(name).toLowerCase()));
  const folderMusic = (await listFiles(musicDirectory)).filter((name) =>
    audioExtensions.has(path.extname(name).toLowerCase()),
  );
  const musicNames = [...rootMusic, ...folderMusic].sort(
    (a, b) => Number(!/^bgm\./i.test(a)) - Number(!/^bgm\./i.test(b)),
  );
  let updatedAt = null;
  for (const directory of [projectRoot, photosDirectory, musicDirectory]) {
    try {
      await stat(directory);
    } catch {
      continue;
    }
    const directoryStat = await stat(directory);
    if (!updatedAt || directoryStat.mtimeMs > Date.parse(updatedAt)) {
      updatedAt = directoryStat.mtime.toISOString();
    }
  }
  return {
    updatedAt,
    photos: [...rootPhotos, ...folderPhotos],
    music: musicNames[0]
      ? {
          id: rootMusic.includes(musicNames[0]) ? `root:${musicNames[0]}` : `music:${musicNames[0]}`,
          name: musicNames[0],
          url: rootMusic.includes(musicNames[0])
            ? encodeURIComponent(musicNames[0])
            : `music/${encodeURIComponent(musicNames[0])}`,
        }
      : null,
  };
}

async function serveFile(request, response, filePath, cacheControl = "no-store") {
  let fileStat;
  try {
    fileStat = await stat(filePath);
  } catch {
    response.writeHead(404);
    response.end("Not found");
    return;
  }
  if (!fileStat.isFile()) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }

  const contentType = contentTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream";
  const range = request.headers.range;
  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    const start = match?.[1] ? Number(match[1]) : 0;
    const end = match?.[2] ? Math.min(Number(match[2]), fileStat.size - 1) : fileStat.size - 1;
    if (!match || start > end || start >= fileStat.size) {
      response.writeHead(416, { "content-range": `bytes */${fileStat.size}` });
      response.end();
      return;
    }
    response.writeHead(206, {
      "content-type": contentType,
      "content-length": end - start + 1,
      "content-range": `bytes ${start}-${end}/${fileStat.size}`,
      "accept-ranges": "bytes",
      "cache-control": cacheControl,
    });
    createReadStream(filePath, { start, end }).pipe(response);
    return;
  }
  response.writeHead(200, {
    "content-type": contentType,
    "content-length": fileStat.size,
    "accept-ranges": "bytes",
    "cache-control": cacheControl,
  });
  createReadStream(filePath).pipe(response);
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    const pathname = decodeURIComponent(url.pathname);
    if (request.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
      await serveFile(request, response, path.join(projectRoot, "index.html"));
      return;
    }
    if (request.method === "GET" && (pathname === "/library.json" || pathname === "/api/tree")) {
      sendJson(response, await buildLibrary());
      return;
    }
    if (request.method === "GET" && pathname === "/library.js") {
      const library = await buildLibrary();
      response.writeHead(200, {
        "content-type": "application/javascript; charset=utf-8",
        "cache-control": "no-store",
      });
      response.end(`window.CHRISTMAS_LIBRARY = ${JSON.stringify(library)};`);
      return;
    }
    if (request.method === "GET" || request.method === "HEAD") {
      const filePath = path.resolve(projectRoot, pathname.slice(1));
      const allowedExtensions = new Set([...imageExtensions, ...audioExtensions, ".js"]);
      if (filePath.startsWith(`${projectRoot}${path.sep}`) &&
          allowedExtensions.has(path.extname(filePath).toLowerCase())) {
        await serveFile(request, response, filePath, "public, max-age=60");
        return;
      }
    }
    if (pathname === "/favicon.ico") {
      response.writeHead(204);
      response.end();
      return;
    }
    response.writeHead(404);
    response.end("Not found");
  } catch (error) {
    console.error(error);
    sendJson(response, { error: error instanceof Error ? error.message : "本地服务异常" }, 400);
  }
});

server.listen(port, host, () => {
  console.log(`\nChristmas Tree 本地服务已启动`);
  console.log(`本机链接：http://127.0.0.1:${port}/`);
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family === "IPv4" && !address.internal) {
        console.log(`局域网链接：http://${address.address}:${port}/`);
      }
    }
  }
  console.log("\n照片读取 photos/ 或项目根目录，音乐读取 music/ 或项目根目录。按 Ctrl+C 停止。\n");
});
