const STATE_KEY = "tree-state";
const MEDIA_PREFIX = "media:";
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const MAX_MUSIC_BYTES = 15 * 1024 * 1024;
const MAX_PHOTOS = 8;

const json = (body, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...corsHeaders,
      ...extraHeaders,
    },
  });

const corsHeaders = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "Authorization, Content-Type",
  "access-control-max-age": "86400",
};

async function readState(env) {
  const value = await env.TREE_DATA.get(STATE_KEY, "json");
  return {
    version: 1,
    updatedAt: null,
    photos: [],
    music: null,
    ...(value || {}),
  };
}

function publicState(state) {
  return {
    version: state.version,
    updatedAt: state.updatedAt,
    photos: (state.photos || []).map(({ id, name, placement }) => ({
      id,
      name,
      placement,
      url: `/api/media/${id}`,
    })),
    music: state.music
      ? {
          id: state.music.id,
          name: state.music.name,
          url: `/api/media/${state.music.id}`,
        }
      : null,
  };
}

function isAuthorized(request, env) {
  const expected = env.OWNER_SECRET;
  if (!expected) return false;
  return request.headers.get("authorization") === `Bearer ${expected}`;
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function safeExtension(type, name = "") {
  const byType = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/aac": "aac",
    "audio/wav": "wav",
    "audio/ogg": "ogg",
  };
  if (byType[type]) return byType[type];
  const extension = name.split(".").pop()?.toLowerCase() || "";
  return /^[a-z0-9]{1,5}$/.test(extension) ? extension : "bin";
}

async function storeMedia(env, file, kind) {
  const id = `${kind}-${crypto.randomUUID()}`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = file.type || (kind === "photo" ? "image/jpeg" : "audio/mpeg");
  const record = {
    name: file.name || `${kind}.${safeExtension(type)}`,
    type,
    extension: safeExtension(type, file.name),
    data: bytesToBase64(bytes),
  };
  await env.TREE_DATA.put(`${MEDIA_PREFIX}${id}`, JSON.stringify(record), {
    metadata: { contentType: type },
  });
  return {
    id,
    name: record.name,
    type,
    size: bytes.length,
  };
}

async function handlePhotos(request, env) {
  if (!isAuthorized(request, env)) return json({ error: "主人同步密钥错误" }, 401);
  const form = await request.formData();
  const files = form.getAll("files").filter((entry) => entry instanceof File);
  if (!files.length) return json({ error: "没有收到照片" }, 400);

  const state = await readState(env);
  const remaining = MAX_PHOTOS - state.photos.length;
  if (remaining <= 0) return json({ error: `最多挂 ${MAX_PHOTOS} 张照片` }, 409);

  const placementJson = form.get("placements");
  let placements = [];
  try {
    placements = placementJson ? JSON.parse(placementJson) : [];
  } catch {
    placements = [];
  }

  const accepted = files.slice(0, remaining);
  for (const [index, file] of accepted.entries()) {
    if (!file.type.startsWith("image/")) {
      return json({ error: `${file.name || "文件"} 不是图片` }, 415);
    }
    if (file.size > MAX_PHOTO_BYTES) {
      return json({ error: `${file.name || "照片"} 超过 8 MB` }, 413);
    }
    const media = await storeMedia(env, file, "photo");
    const placement = placements[index] || {};
    state.photos.push({
      id: media.id,
      name: media.name,
      placement: {
        y: Number.isFinite(Number(placement.y)) ? Number(placement.y) : 0.5,
        a: Number.isFinite(Number(placement.a)) ? Number(placement.a) : index,
        t: Number.isFinite(Number(placement.t)) ? Number(placement.t) : 0,
      },
    });
  }

  state.updatedAt = new Date().toISOString();
  await env.TREE_DATA.put(STATE_KEY, JSON.stringify(state));
  return json(publicState(state));
}

async function handleMusic(request, env) {
  if (!isAuthorized(request, env)) return json({ error: "主人同步密钥错误" }, 401);
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "没有收到音乐文件" }, 400);
  if (!file.type.startsWith("audio/") && !/\.(mp3|m4a|aac|wav|ogg)$/i.test(file.name)) {
    return json({ error: "请选择音频文件" }, 415);
  }
  if (file.size > MAX_MUSIC_BYTES) return json({ error: "音乐文件超过 15 MB" }, 413);

  const state = await readState(env);
  const previousId = state.music?.id;
  const media = await storeMedia(env, file, "music");
  state.music = media;
  state.updatedAt = new Date().toISOString();
  await env.TREE_DATA.put(STATE_KEY, JSON.stringify(state));
  if (previousId && previousId !== media.id) {
    await env.TREE_DATA.delete(`${MEDIA_PREFIX}${previousId}`);
  }
  return json(publicState(state));
}

async function handleMedia(id, env) {
  const record = await env.TREE_DATA.get(`${MEDIA_PREFIX}${id}`, "json");
  if (!record?.data) return new Response("Not found", { status: 404 });
  const bytes = base64ToBytes(record.data);
  return new Response(bytes, {
    headers: {
      "content-type": record.type || "application/octet-stream",
      "cache-control": "public, max-age=31536000, immutable",
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(record.name || id)}`,
      ...corsHeaders,
    },
  });
}

async function handleApi(request, env) {
  if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const url = new URL(request.url);

  if (url.pathname === "/api/tree" && request.method === "GET") {
    return json(publicState(await readState(env)), 200, corsHeaders);
  }
  if (url.pathname === "/api/tree/photos" && request.method === "POST") {
    return handlePhotos(request, env);
  }
  if (url.pathname === "/api/tree/music" && request.method === "POST") {
    return handleMusic(request, env);
  }
  const mediaMatch = url.pathname.match(/^\/api\/media\/([a-z0-9-]+)$/i);
  if (mediaMatch && request.method === "GET") {
    return handleMedia(mediaMatch[1], env);
  }
  return json({ error: "接口不存在" }, 404, corsHeaders);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env);
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "同步服务异常" }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  },
};
