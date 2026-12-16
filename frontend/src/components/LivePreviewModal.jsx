import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, X } from "lucide-react";
import { apiUrl } from "../api";

function easeProgress(t, mode) {
  const c = Math.max(0, Math.min(1, t));
  if (mode === "linear") return c;
  if (mode === "ease_out") return 1 - (1 - c) ** 3;
  return c < 0.5 ? 4 * c * c * c : 1 - ((-2 * c + 2) ** 3) / 2;
}

function drawCover(ctx, media, w, h) {
  const mw = media.videoWidth || media.naturalWidth || w;
  const mh = media.videoHeight || media.naturalHeight || h;
  if (!mw || !mh) return;
  const scale = Math.max(w / mw, h / mh);
  const dw = mw * scale;
  const dh = mh * scale;
  ctx.drawImage(media, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
}

function drawSlotOnCanvas(ctx, media, slot, localT, globalT, beats, w, h) {
  if (!media) return;
  const anim = slot.animation;
  const eff = slot.effects;
  const cg = eff.colorGrade;
  const p = easeProgress(localT / Math.max(0.05, slot.duration), anim.easing);

  let scale = anim.startScale + (anim.endScale - anim.startScale) * p;
  let dx = anim.startX + (anim.endX - anim.startX) * p;
  let dy = anim.startY + (anim.endY - anim.startY) * p;
  let angle = anim.startRotation + (anim.endRotation - anim.startRotation) * p;

  if (anim.shakeIntensity > 0.01) {
    const f = Math.max(4, anim.shakeFrequency || 12);
    const amp = anim.shakeIntensity * 0.025;
    dx += Math.sin(globalT * f * 2 * Math.PI) * amp;
    dy += Math.cos(globalT * f * 2.3 * Math.PI) * amp;
    angle += Math.sin(globalT * f * 1.7 * Math.PI) * anim.shakeIntensity * 1.6;
    scale = Math.max(scale, 1 + anim.shakeIntensity * 0.09);
  }

  let beatEnv = 0;
  if (eff.beatPulse > 0.05 && beats?.length) {
    for (const b of beats) {
      const dt = globalT - b;
      if (dt >= 0 && dt <= 0.18) {
        beatEnv = Math.max(beatEnv, Math.exp(-dt * 18));
      }
    }
    scale += beatEnv * eff.beatPulse * 0.06;
  }

  ctx.save();
  const bright = 1 + (cg.brightness || 0) + beatEnv * eff.beatPulse * 0.08;
  const contrast = cg.contrast || 1;
  const sat = cg.saturation || 1;
  ctx.filter = `brightness(${bright.toFixed(2)}) contrast(${contrast.toFixed(2)}) saturate(${sat.toFixed(2)})`;

  ctx.translate(w * 0.5 + dx * w, h * 0.5 + dy * h);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.scale(scale, scale);
  ctx.translate(-w * 0.5, -h * 0.5);
  drawCover(ctx, media, w, h);
  ctx.restore();

  if (Math.abs(cg.warmth || 0) > 0.04) {
    ctx.save();
    ctx.fillStyle =
      cg.warmth > 0
        ? `rgba(255, 145, 55, ${Math.min(0.22, cg.warmth * 0.25)})`
        : `rgba(55, 145, 255, ${Math.min(0.22, Math.abs(cg.warmth) * 0.25)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  if (cg.vignette > 0.05) {
    const grad = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      Math.min(w, h) * 0.25,
      w * 0.5,
      h * 0.5,
      Math.max(w, h) * 0.72
    );
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(0,0,0,${(cg.vignette * 0.72).toFixed(2)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  if (eff.letterboxRatio > 0.04) {
    const bar = Math.round(h * eff.letterboxRatio * 0.5);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, bar);
    ctx.fillRect(0, h - bar, w, bar);
  }
}

export default function LivePreviewModal({ template, audioMode, onClose }) {
  const canvasRef = useRef(null);
  const audioRef = useRef(null);
  const mediaMapRef = useRef({});
  const [playing, setPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [ready, setReady] = useState(false);

  const { meta, slots } = template;
  const maxDim = 480;
  const scale = Math.min(maxDim / meta.width, maxDim / meta.height, 1);
  const cw = Math.max(180, Math.round((meta.width * scale) / 2) * 2);
  const ch = Math.max(180, Math.round((meta.height * scale) / 2) * 2);

  useEffect(() => {
    let cancelled = false;
    const loaded = {};
    const promises = slots.map((slot) => {
      if (slot.replacement?.mediaType === "image") {
        return new Promise((resolve) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => {
            loaded[slot.id] = { type: "image", el: img };
            resolve();
          };
          img.onerror = resolve;
          img.src = apiUrl(slot.replacement.url);
        });
      }
      if (slot.replacement?.mediaType === "video") {
        return new Promise((resolve) => {
          const vid = document.createElement("video");
          vid.crossOrigin = "anonymous";
          vid.muted = true;
          vid.loop = true;
          vid.playsInline = true;
          vid.onloadeddata = () => {
            loaded[slot.id] = { type: "video", el: vid };
            resolve();
          };
          vid.onerror = resolve;
          vid.src = apiUrl(slot.replacement.url);
        });
      }
      // Fallback: reference slot thumbnail for smooth instant preview
      return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          loaded[slot.id] = { type: "image", el: img };
          resolve();
        };
        img.onerror = resolve;
        img.src = apiUrl(slot.thumbnailUrl);
      });
    });

    Promise.all(promises).then(() => {
      if (cancelled) return;
      mediaMapRef.current = loaded;
      setReady(true);
    });

    return () => {
      cancelled = true;
      for (const item of Object.values(loaded)) {
        if (item.type === "video") {
          item.el.pause();
          item.el.src = "";
        }
      }
    };
  }, [slots]);

  useEffect(() => {
    if (!ready) return;
    const audioEl = audioRef.current;
    if (playing && audioEl && audioMode === "reference" && meta.audioUrl) {
      audioEl.play().catch(() => {});
    } else if (audioEl) {
      audioEl.pause();
    }
  }, [playing, ready, audioMode, meta.audioUrl]);

  useEffect(() => {
    if (!ready) return;
    let rafId = 0;
    let lastTs = performance.now();
    let tCursor = currentTime;

    const renderFrame = (now) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;

      if (playing) {
        const audioEl = audioRef.current;
        if (audioEl && !audioEl.paused && audioMode === "reference" && meta.audioUrl) {
          tCursor = audioEl.currentTime;
        } else {
          tCursor += dt;
        }
        if (tCursor >= meta.duration) {
          tCursor = 0;
          if (audioEl && meta.audioUrl) {
            audioEl.currentTime = 0;
          }
        }
        setCurrentTime(tCursor);
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, cw, ch);

        let idx = slots.findIndex((s) => tCursor >= s.startTime && tCursor < s.endTime);
        if (idx === -1) idx = slots.length - 1;
        const slot = slots[idx];
        const mediaObj = mediaMapRef.current[slot.id];

        if (mediaObj?.type === "video") {
          const v = mediaObj.el;
          if (playing && v.paused) v.play().catch(() => {});
          if (!playing && !v.paused) v.pause();
        }

        drawSlotOnCanvas(
          ctx,
          mediaObj?.el,
          slot,
          Math.max(0, tCursor - slot.startTime),
          tCursor,
          meta.beats,
          cw,
          ch
        );

        // Apply boundary transition flash / fade / crossfade overlay.
        if (idx > 0 && slot.transitionIn.type !== "cut" && slot.transitionIn.duration > 0.02) {
          const half = Math.min(slot.transitionIn.duration * 0.5, slot.duration * 0.35);
          const dist = tCursor - slot.startTime;
          if (dist >= 0 && dist <= half) {
            const strength = 1 - dist / half;
            if (slot.transitionIn.type === "flash_white") {
              ctx.fillStyle = `rgba(255,255,255,${(strength * 0.92).toFixed(2)})`;
              ctx.fillRect(0, 0, cw, ch);
            } else if (slot.transitionIn.type === "fade_black") {
              ctx.fillStyle = `rgba(0,0,0,${(strength * 0.95).toFixed(2)})`;
              ctx.fillRect(0, 0, cw, ch);
            }
          }
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [ready, playing, cw, ch, slots, meta.duration, meta.beats, meta.audioUrl, audioMode]);

  const restart = () => {
    setCurrentTime(0);
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
    }
    setPlaying(true);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 14,
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: "1.08rem" }}>Live Template Preview</h3>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
              Instant browser preview • Export MP4 for full-resolution frame-accurate transitions
            </div>
          </div>
          <button className="btn btn-sm btn-ghost" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="canvas-stage">
          <canvas ref={canvasRef} width={cw} height={ch} />
        </div>

        {meta.audioUrl && audioMode === "reference" && (
          <audio ref={audioRef} src={apiUrl(meta.audioUrl)} preload="auto" />
        )}

        <div
          style={{
            marginTop: 14,
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <button
            className="btn btn-primary btn-sm"
            onClick={() => setPlaying((p) => !p)}
            disabled={!ready}
          >
            {playing ? <Pause size={15} /> : <Play size={15} />}
            {playing ? "Pause" : "Play"}
          </button>
          <button className="btn btn-sm" onClick={restart} disabled={!ready}>
            <RotateCcw size={14} />
          </button>
          <input
            type="range"
            min={0}
            max={meta.duration}
            step={0.03}
            value={currentTime}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              setCurrentTime(v);
              if (audioRef.current) audioRef.current.currentTime = v;
            }}
            style={{ flex: 1 }}
          />
          <span style={{ fontSize: "0.78rem", color: "var(--text-muted)", minWidth: 74, textAlign: "right" }}>
            {currentTime.toFixed(1)}s / {meta.duration.toFixed(1)}s
          </span>
        </div>
      </div>
    </div>
  );
}
