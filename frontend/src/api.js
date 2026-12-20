import { upload } from "@vercel/blob/client";

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

let _capsCache = null;

export function apiUrl(path) {
  if (!path) return "";
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE}${normalized}`;
}

async function handleJson(res) {
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      msg = data.detail || data.message || msg;
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg);
  }
  return res.json();
}

async function readNdjsonStream(res, onProgress) {
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      msg = data.detail || data.message || msg;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error("Streaming response body is unavailable");
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let finalEvent = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let nlIdx;
    while ((nlIdx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nlIdx).trim();
      buffer = buffer.slice(nlIdx + 1);
      if (!line) continue;

      const evt = JSON.parse(line);
      if (evt.heartbeat) continue;
      if (evt.status === "error") {
        throw new Error(evt.error || evt.message || "Operation failed");
      }
      if (onProgress) onProgress(evt);
      if (evt.status === "done") {
        finalEvent = evt;
      }
    }
  }

  const tail = buffer.trim();
  if (tail) {
    const evt = JSON.parse(tail);
    if (evt.status === "error") {
      throw new Error(evt.error || evt.message || "Operation failed");
    }
    if (!evt.heartbeat) {
      if (onProgress) onProgress(evt);
      if (evt.status === "done") finalEvent = evt;
    }
  }

  if (!finalEvent) {
    throw new Error("Stream ended before completion");
  }
  return finalEvent;
}

export async function getCapabilities() {
  if (_capsCache) return _capsCache;
  try {
    const health = await getHealth();
    _capsCache = {
      blobEnabled: Boolean(health.blobEnabled),
      blobAccess: health.blobAccess || "public",
    };
  } catch {
    _capsCache = { blobEnabled: false, blobAccess: "public" };
  }
  return _capsCache;
}

export async function getHealth() {
  return handleJson(await fetch(apiUrl("/api/health")));
}

export async function listProjects() {
  return handleJson(await fetch(apiUrl("/api/projects")));
}

export async function getProject(projectId) {
  return handleJson(await fetch(apiUrl(`/api/projects/${projectId}`)));
}

export async function deleteProject(projectId) {
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}`), { method: "DELETE" })
  );
}

async function uploadFileToBlob(file, prefix, access, onPct) {
  const safeName = (file.name || "media").replace(/[^a-zA-Z0-9._-]/g, "_");
  const pathname = `${prefix}/${Date.now()}_${safeName}`;
  return upload(pathname, file, {
    access,
    handleUploadUrl: apiUrl("/api/blob/upload"),
    multipart: file.size > 4 * 1024 * 1024,
    onUploadProgress: (evt) => {
      if (onPct && typeof evt?.percentage === "number") {
        onPct(evt.percentage);
      }
    },
  });
}

export async function analyzeVideo(file, name, onProgress) {
  const caps = await getCapabilities();
  if (caps.blobEnabled) {
    onProgress?.({
      status: "running",
      progress: 2,
      message: "Uploading video directly to Vercel Blob...",
    });
    const uploaded = await uploadFileToBlob(
      file,
      "vtm-uploads",
      caps.blobAccess,
      (pct) => {
        onProgress?.({
          status: "running",
          progress: Math.max(2, Math.min(24, Math.round(pct * 0.24))),
          message: `Uploading video (${Math.round(pct)}%)...`,
        });
      }
    );
    const res = await fetch(apiUrl("/api/projects/analyze-blob"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        blobUrl: uploaded.url,
        filename: file.name,
        name: name || undefined,
      }),
    });
    return readNdjsonStream(res, (evt) => {
      const scaled = evt.progress != null ? Math.max(25, evt.progress) : undefined;
      onProgress?.({ ...evt, progress: scaled ?? evt.progress });
    });
  }

  const fd = new FormData();
  fd.append("file", file);
  if (name) fd.append("name", name);
  const res = await fetch(apiUrl("/api/projects/analyze"), {
    method: "POST",
    body: fd,
  });
  return readNdjsonStream(res, onProgress);
}

export async function createDemoProject(onProgress) {
  const res = await fetch(apiUrl("/api/projects/demo"), { method: "POST" });
  return readNdjsonStream(res, onProgress);
}

export async function uploadSlotMedia(projectId, slotId, file, trimStart = 0) {
  const caps = await getCapabilities();
  if (caps.blobEnabled) {
    const uploaded = await uploadFileToBlob(
      file,
      `vtm/${projectId}/uploads`,
      caps.blobAccess
    );
    return handleJson(
      await fetch(apiUrl(`/api/projects/${projectId}/slots/register-blobs`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: [
            {
              slotId,
              blobUrl: uploaded.url,
              filename: file.name,
              contentType: file.type || undefined,
              trimStart,
            },
          ],
        }),
      })
    );
  }

  const fd = new FormData();
  fd.append("file", file);
  fd.append("trimStart", String(trimStart));
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/slots/${slotId}/media`), {
      method: "POST",
      body: fd,
    })
  );
}

export async function uploadBulkSlotMedia(projectId, files) {
  const caps = await getCapabilities();
  if (caps.blobEnabled) {
    const uploaded = await Promise.all(
      files.map(async (f) => {
        const res = await uploadFileToBlob(
          f,
          `vtm/${projectId}/uploads`,
          caps.blobAccess
        );
        return {
          blobUrl: res.url,
          filename: f.name,
          contentType: f.type || undefined,
          trimStart: 0,
        };
      })
    );
    return handleJson(
      await fetch(apiUrl(`/api/projects/${projectId}/slots/register-blobs`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: uploaded }),
      })
    );
  }

  const fd = new FormData();
  for (const f of files) {
    fd.append("files", f);
  }
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/slots/bulk-media`), {
      method: "POST",
      body: fd,
    })
  );
}

export async function clearSlotMedia(projectId, slotId) {
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/slots/${slotId}/media`), {
      method: "DELETE",
    })
  );
}

export async function patchSlot(projectId, slotId, patch) {
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/slots/${slotId}`), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    })
  );
}

export async function applySlotToAll(projectId, slotId) {
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/slots/${slotId}/apply-all`), {
      method: "POST",
    })
  );
}

export async function splitSlot(projectId, slotId) {
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/slots/${slotId}/split`), {
      method: "POST",
    })
  );
}

export async function splitSlotAtTime(projectId, time) {
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/slots/split-at`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ time }),
    })
  );
}

export async function addSlot(projectId, afterSlotId = null, duration = 2.0) {
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/slots/add`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ afterSlotId, duration }),
    })
  );
}

export async function duplicateSlot(projectId, slotId) {
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/slots/${slotId}/duplicate`), {
      method: "POST",
    })
  );
}

export async function deleteSlot(projectId, slotId) {
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/slots/${slotId}`), {
      method: "DELETE",
    })
  );
}

export async function reorderSlots(projectId, slotIds) {
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/slots/reorder`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slotIds }),
    })
  );
}

export async function saveOverlays(projectId, overlays) {
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/overlays`), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ overlays }),
    })
  );
}

export async function saveEffectClips(projectId, effectClips) {
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/effect-clips`), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ effectClips }),
    })
  );
}

export async function syncTemplateState(projectId, { slots, effectClips, overlays }) {
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/state`), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slots, effectClips, overlays }),
    })
  );
}

export async function uploadOverlayImage(projectId, file) {
  const caps = await getCapabilities();
  if (caps.blobEnabled) {
    const uploaded = await uploadFileToBlob(
      file,
      `vtm/${projectId}/overlays`,
      caps.blobAccess
    );
    return handleJson(
      await fetch(apiUrl(`/api/projects/${projectId}/overlays/register-image-blob`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          blobUrl: uploaded.url,
          filename: file.name,
        }),
      })
    );
  }

  const fd = new FormData();
  fd.append("file", file);
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/overlays/upload-image`), {
      method: "POST",
      body: fd,
    })
  );
}

export async function uploadCustomAudio(projectId, file) {
  const caps = await getCapabilities();
  if (caps.blobEnabled) {
    const uploaded = await uploadFileToBlob(
      file,
      `vtm/${projectId}/audio`,
      caps.blobAccess
    );
    return handleJson(
      await fetch(apiUrl(`/api/projects/${projectId}/audio/register-blob`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          blobUrl: uploaded.url,
          filename: file.name,
        }),
      })
    );
  }

  const fd = new FormData();
  fd.append("file", file);
  return handleJson(
    await fetch(apiUrl(`/api/projects/${projectId}/audio`), {
      method: "POST",
      body: fd,
    })
  );
}

export function getSongDownloadUrl(projectId, format = "mp3") {
  return apiUrl(`/api/projects/${projectId}/download-audio?format=${format}`);
}

export async function startRender(projectId, payload, onProgress) {
  const res = await fetch(apiUrl(`/api/projects/${projectId}/render`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readNdjsonStream(res, onProgress);
}
