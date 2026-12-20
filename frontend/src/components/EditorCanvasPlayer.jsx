import { useEffect, useRef, useState } from "react";
import { Pencil, Pause, Play, RotateCcw, SplitSquareHorizontal } from "lucide-react";
import { apiUrl } from "../api";

function easeProgress(t, mode) {
  const c = Math.max(0, Math.min(1, t));
  if (mode === "linear") return c;
  if (mode === "ease_out") return 1 - (1 - c) ** 3;
  return c < 0.5 ? 4 * c * c * c : 1 - ((-2 * c + 2) ** 3) / 2;
}

function drawFittedMedia(ctx, media, w, h, fitMode, flipX) {
  const mw = media.videoWidth || media.naturalWidth || w;
  const mh = media.videoHeight || media.naturalHeight || h;
  if (!mw || !mh) return;

  ctx.save();
  if (flipX) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }

  if (fitMode === "contain_blur") {
    const coverScale = Math.max(w / mw, h / mh);
    const bw = mw * coverScale;
    const bh = mh * coverScale;
    ctx.save();
    ctx.filter = "blur(18px) brightness(0.65)";
    ctx.drawImage(media, (w - bw) * 0.5, (h - bh) * 0.5, bw, bh);
    ctx.restore();

    const fitScale = Math.min(w / mw, h / mh);
    const fw = mw * fitScale;
    const fh = mh * fitScale;
    ctx.drawImage(media, (w - fw) * 0.5, (h - fh) * 0.5, fw, fh);
  } else {
    const scale = Math.max(w / mw, h / mh);
    const dw = mw * scale;
    const dh = mh * scale;
    ctx.drawImage(media, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
  }
  ctx.restore();
}

function evaluateTransformAndEffects(slot, effectClips, globalT, beats) {
  const activeFx = (effectClips || []).filter(
    (fx) => globalT >= fx.startTime && globalT <= fx.endTime
  );

  // If independent Track 2 effectClips exist, evaluate them; otherwise fall back to slot animation/effects.
  const layers =
    activeFx.length > 0
      ? activeFx.map((fx) => ({
          anim: fx.animation,
          eff: fx.effects,
          prog: (globalT - fx.startTime) / Math.max(0.05, fx.endTime - fx.startTime),
        }))
      : effectClips && effectClips.length > 0
      ? []
      : [
          {
            anim: slot.animation,
            eff: slot.effects,
            prog: (globalT - slot.startTime) / Math.max(0.05, slot.duration),
          },
        ];

  let scale = 1.0;
  let dx = 0.0;
  let dy = 0.0;
  let angle = 0.0;
  let brightness = 0.0;
  let contrast = 1.0;
  let saturation = 1.0;
  let warmth = 0.0;
  let vignette = 0.0;
  let letterboxRatio = 0.0;
  let beatPulse = 0.0;

  for (const layer of layers) {
    const { anim, eff } = layer;
    const rawProg = Math.max(0, Math.min(1, layer.prog));
    const p = easeProgress(rawProg, anim.easing);

    if (anim.type === "bounce_zoom") {
      const peak = Math.max(anim.startScale, anim.endScale, 1.2);
      if (rawProg < 0.25) {
        scale *= 1.0 + (peak - 1.0) * Math.sin((rawProg / 0.25) * Math.PI * 0.5);
      } else {
        const tail = (rawProg - 0.25) / 0.75;
        scale *= peak - (peak - Math.max(1.0, anim.endScale)) * easeProgress(tail, "ease_out");
      }
    } else {
      scale *= anim.startScale + (anim.endScale - anim.startScale) * p;
    }

    dx += anim.startX + (anim.endX - anim.startX) * p;
    dy += anim.startY + (anim.endY - anim.startY) * p;
    angle += anim.startRotation + (anim.endRotation - anim.startRotation) * p;

    if (anim.shakeIntensity > 0.01) {
      const f = Math.max(4, anim.shakeFrequency || 12);
      const amp = anim.shakeIntensity * 0.025;
      dx += Math.sin(globalT * f * 2 * Math.PI) * amp;
      dy += Math.cos(globalT * f * 2.3 * Math.PI) * amp;
      angle += Math.sin(globalT * f * 1.7 * Math.PI) * anim.shakeIntensity * 1.6;
      scale = Math.max(scale, 1 + anim.shakeIntensity * 0.09);
    }

    const cg = eff.colorGrade;
    brightness += cg.brightness || 0;
    contrast *= cg.contrast || 1;
    saturation *= cg.saturation || 1;
    warmth += cg.warmth || 0;
    vignette = Math.max(vignette, cg.vignette || 0);
    letterboxRatio = Math.max(letterboxRatio, eff.letterboxRatio || 0);
    beatPulse = Math.max(beatPulse, eff.beatPulse || 0);
  }

  let beatEnv = 0;
  if (beatPulse > 0.05 && beats?.length) {
    for (const b of beats) {
      const dt = globalT - b;
      if (dt >= 0 && dt <= 0.18) {
        beatEnv = Math.max(beatEnv, Math.exp(-dt * 18));
      }
    }
    scale += beatEnv * beatPulse * 0.06;
  }

  return {
    scale,
    dx,
    dy,
    angle,
    brightness: brightness + beatEnv * beatPulse * 0.08,
    contrast,
    saturation,
    warmth,
    vignette,
    letterboxRatio,
  };
}

function drawSlotOnCanvas(ctx, media, slot, effectClips, globalT, beats, w, h) {
  if (!media) {
    ctx.fillStyle = "#111522";
    ctx.fillRect(0, 0, w, h);
    return;
  }

  const fx = evaluateTransformAndEffects(slot, effectClips, globalT, beats);

  ctx.save();
  const bright = Math.max(0.2, 1 + fx.brightness);
  ctx.filter = `brightness(${bright.toFixed(2)}) contrast(${fx.contrast.toFixed(
    2
  )}) saturate(${fx.saturation.toFixed(2)})`;

  ctx.translate(w * 0.5 + fx.dx * w, h * 0.5 + fx.dy * h);
  ctx.rotate((fx.angle * Math.PI) / 180);
  ctx.scale(fx.scale, fx.scale);
  ctx.translate(-w * 0.5, -h * 0.5);
  drawFittedMedia(ctx, media, w, h, slot.fitMode, slot.flipX);
  ctx.restore();

  if (Math.abs(fx.warmth) > 0.04) {
    ctx.save();
    ctx.fillStyle =
      fx.warmth > 0
        ? `rgba(255, 145, 55, ${Math.min(0.24, fx.warmth * 0.25)})`
        : `rgba(55, 145, 255, ${Math.min(0.24, Math.abs(fx.warmth) * 0.25)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  if (fx.vignette > 0.05) {
    const grad = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      Math.min(w, h) * 0.25,
      w * 0.5,
      h * 0.5,
      Math.max(w, h) * 0.72
    );
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(0,0,0,${(fx.vignette * 0.72).toFixed(2)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  if (fx.letterboxRatio > 0.04) {
    const bar = Math.round(h * fx.letterboxRatio * 0.5);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, bar);
    ctx.fillRect(0, h - bar, w, bar);
  }
}

function drawOverlaysOnCanvas(ctx, overlays, overlayImgs, timeSec, w, h, selectedOverlayId) {
  const hitBoxes = [];
  for (const ov of overlays || []) {
    if (timeSec < ov.startTime || timeSec > ov.endTime) continue;

    if (ov.kind === "filter") {
      const k = Math.max(0, Math.min(1, (ov.intensity ?? 0.5) * (ov.opacity ?? 1)));
      if (ov.filterPreset === "cinematic_bars") {
        const bar = Math.round(h * 0.12 * k);
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, w, bar);
        ctx.fillRect(0, h - bar, w, bar);
      } else if (ov.filterPreset === "warm_glow") {
        ctx.fillStyle = `rgba(255, 160, 60, ${(0.22 * k).toFixed(2)})`;
        ctx.fillRect(0, 0, w, h);
      } else if (ov.filterPreset === "cool_tint") {
        ctx.fillStyle = `rgba(60, 150, 255, ${(0.22 * k).toFixed(2)})`;
        ctx.fillRect(0, 0, w, h);
      } else if (ov.filterPreset === "vignette_frame") {
        const grad = ctx.createRadialGradient(
          w * 0.5,
          h * 0.5,
          Math.min(w, h) * 0.25,
          w * 0.5,
          h * 0.5,
          Math.max(w, h) * 0.72
        );
        grad.addColorStop(0, "rgba(0,0,0,0)");
        grad.addColorStop(1, `rgba(0,0,0,${(0.75 * k).toFixed(2)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }
      continue;
    }

    const localT = timeSec - ov.startTime;
    const dur = Math.max(0.1, ov.endTime - ov.startTime);
    const fadeDur = Math.min(0.25, dur * 0.3);

    let alpha = ov.opacity ?? 1;
    let scaleAnim = 1;
    let dyOff = 0;

    if (ov.animation === "fade" && fadeDur > 0.01) {
      if (localT < fadeDur) alpha *= localT / fadeDur;
      else if (ov.endTime - timeSec < fadeDur)
        alpha *= Math.max(0, (ov.endTime - timeSec) / fadeDur);
    } else if (ov.animation === "pop" && fadeDur > 0.01 && localT < fadeDur) {
      const e = easeProgress(localT / fadeDur, "ease_out");
      scaleAnim = 0.65 + 0.38 * e;
      alpha *= Math.min(1, (localT / fadeDur) * 1.4);
    } else if (ov.animation === "slide_up" && fadeDur > 0.01 && localT < fadeDur) {
      const e = easeProgress(localT / fadeDur, "ease_out");
      dyOff = (1 - e) * 0.06;
      alpha *= localT / fadeDur;
    }

    const cx = (ov.x ?? 0.5) * w;
    const cy = ((ov.y ?? 0.5) + dyOff) * h;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(cx, cy);
    ctx.rotate(((ov.rotation || 0) * Math.PI) / 180);
    ctx.scale(scaleAnim, scaleAnim);

    if (ov.kind === "text") {
      const fontPx = Math.max(
        14,
        Math.round(h * Math.max(0.02, Math.min(0.16, ov.fontSize || 0.05)))
      );
      ctx.font = `${ov.bold ? "700" : "400"} ${fontPx}px Inter, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lines = (ov.text || "Text").split("\n");
      const lineH = fontPx * 1.25;
      const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), 24);
      const boxW = maxW + fontPx * 1.0;
      const boxH = lines.length * lineH + fontPx * 0.5;

      hitBoxes.push({
        id: ov.id,
        kind: "text",
        x0: cx - boxW * 0.5,
        y0: cy - boxH * 0.5,
        x1: cx + boxW * 0.5,
        y1: cy + boxH * 0.5,
      });

      if ((ov.bgOpacity ?? 0.55) > 0.02) {
        ctx.save();
        ctx.globalAlpha *= ov.bgOpacity ?? 0.55;
        ctx.fillStyle = ov.bgColor || "#000000";
        ctx.beginPath();
        ctx.roundRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH, Math.max(6, fontPx * 0.35));
        ctx.fill();
        ctx.restore();
      }

      ctx.fillStyle = ov.color || "#ffffff";
      ctx.shadowColor = "rgba(0,0,0,0.55)";
      ctx.shadowBlur = 4;
      lines.forEach((line, idx) => {
        const ly = (idx - (lines.length - 1) * 0.5) * lineH;
        ctx.fillText(line, 0, ly);
      });

      if (ov.id === selectedOverlayId) {
        ctx.strokeStyle = "#818cf8";
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(-boxW * 0.5 - 4, -boxH * 0.5 - 4, boxW + 8, boxH + 8);
      }
    } else if (ov.kind === "image") {
      const img = overlayImgs[ov.id];
      if (img) {
        const targetImgW = w * Math.max(0.05, Math.min(1, ov.scale || 0.28));
        const targetImgH = targetImgW * (img.naturalHeight / Math.max(1, img.naturalWidth));
        hitBoxes.push({
          id: ov.id,
          kind: "image",
          x0: cx - targetImgW * 0.5,
          y0: cy - targetImgH * 0.5,
          x1: cx + targetImgW * 0.5,
          y1: cy + targetImgH * 0.5,
        });
        ctx.drawImage(img, -targetImgW * 0.5, -targetImgH * 0.5, targetImgW, targetImgH);
        if (ov.id === selectedOverlayId) {
          ctx.strokeStyle = "#818cf8";
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.strokeRect(-targetImgW * 0.5 - 4, -targetImgH * 0.5 - 4, targetImgW + 8, targetImgH + 8);
        }
      }
    }

    ctx.restore();
  }
  return hitBoxes;
}

export default function EditorCanvasPlayer({
  template,
  audioMode,
  currentTime,
  onTimeChange,
  selectedOverlayId,
  onSelectOverlay,
  onUpdateOverlayPosition,
  onUpdateOverlayText,
}) {
  const canvasRef = useRef(null);
  const audioRef = useRef(null);
  const sourceVideoRef = useRef(null);
  const mediaMapRef = useRef({});
  const overlayImgMapRef = useRef({});
  const overlayBoxesRef = useRef([]);
  const dragOverlayRef = useRef(null);
  const timeRef = useRef(currentTime);
  timeRef.current = currentTime;

  const [playing, setPlaying] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const [inlineEditingId, setInlineEditingId] = useState(null);
  const [, setRedrawTick] = useState(0);

  const { meta, slots, effectClips, overlays } = template;
  const maxDim = 420;
  const scale = Math.min(maxDim / meta.width, maxDim / meta.height, 1);
  const cw = Math.max(180, Math.round((meta.width * scale) / 2) * 2);
  const ch = Math.max(180, Math.round((meta.height * scale) / 2) * 2);

  useEffect(() => {
    let cancelled = false;
    const loaded = {};

    Promise.all(
      slots.map((slot) => {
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
        if (!slot.thumbnailUrl) return Promise.resolve();
        return new Promise((resolve) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => {
            loaded[slot.id] = { type: "thumb", el: img };
            resolve();
          };
          img.onerror = resolve;
          img.src = apiUrl(slot.thumbnailUrl);
        });
      })
    ).then(() => {
      if (!cancelled) {
        mediaMapRef.current = loaded;
        setRedrawTick((n) => n + 1);
      }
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
    let cancelled = false;
    const loadedOv = {};
    const imgOverlays = (overlays || []).filter((o) => o.kind === "image" && o.imageUrl);
    Promise.all(
      imgOverlays.map(
        (ov) =>
          new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = "anonymous";
            img.onload = () => {
              loadedOv[ov.id] = img;
              resolve();
            };
            img.onerror = resolve;
            img.src = apiUrl(ov.imageUrl);
          })
      )
    ).then(() => {
      if (!cancelled) {
        overlayImgMapRef.current = loadedOv;
        setRedrawTick((n) => n + 1);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [overlays]);

  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl) return;
    if (playing && !showOriginal && audioMode === "reference" && meta.audioUrl) {
      audioEl.currentTime = timeRef.current;
      audioEl.play().catch(() => {});
    } else {
      audioEl.pause();
    }
  }, [playing, showOriginal, audioMode, meta.audioUrl]);

  useEffect(() => {
    if (showOriginal) return;
    let rafId = 0;
    let lastTs = performance.now();

    const loop = (now) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      let t = timeRef.current;

      if (playing) {
        const audioEl = audioRef.current;
        if (audioEl && !audioEl.paused && audioMode === "reference" && meta.audioUrl) {
          t = audioEl.currentTime;
        } else {
          t += dt;
        }
        if (t >= meta.duration) {
          t = 0;
          if (audioEl && meta.audioUrl) audioEl.currentTime = 0;
        }
        timeRef.current = t;
        onTimeChange(t);
      }

      const canvas = canvasRef.current;
      if (canvas && slots.length) {
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, cw, ch);

        let idx = slots.findIndex((s) => t >= s.startTime && t < s.endTime);
        if (idx === -1) idx = slots.length - 1;
        const slot = slots[idx];
        const localT = Math.max(0, t - slot.startTime);
        let drawMedia = null;

        if (slot.replacement) {
          const mediaObj = mediaMapRef.current[slot.id];
          if (mediaObj?.type === "video") {
            const v = mediaObj.el;
            v.playbackRate = Math.max(0.25, Math.min(3, slot.speed || 1));
            const repTime = (slot.replacement.trimStart || 0) + localT * (slot.speed || 1);
            if (!playing && !v.seeking && Math.abs(v.currentTime - (repTime % (v.duration || 999))) > 0.08) {
              v.currentTime = repTime % (v.duration || 999);
            }
            if (playing && v.paused) v.play().catch(() => {});
            if (!playing && !v.paused) v.pause();
            drawMedia = v;
          } else if (mediaObj) {
            drawMedia = mediaObj.el;
          }
        } else {
          const srcVid = sourceVideoRef.current;
          const desiredSrcTime =
            (slot.sourceStartTime ?? slot.startTime) + localT * (slot.speed || 1);
          if (srcVid && srcVid.readyState >= 2) {
            srcVid.playbackRate = Math.max(0.25, Math.min(3, slot.speed || 1));
            // Only issue seek when not already seeking to prevent frozen frames while scrubbing!
            if (!srcVid.seeking && Math.abs(srcVid.currentTime - desiredSrcTime) > (playing ? 0.30 : 0.08)) {
              srcVid.currentTime = Math.min(srcVid.duration || desiredSrcTime, desiredSrcTime);
            }
            if (playing && srcVid.paused) srcVid.play().catch(() => {});
            if (!playing && !srcVid.paused) srcVid.pause();
            drawMedia = srcVid;
          } else {
            drawMedia = mediaMapRef.current[slot.id]?.el || null;
          }
        }

        drawSlotOnCanvas(ctx, drawMedia, slot, effectClips, t, meta.beats, cw, ch);

        if (idx > 0 && slot.transitionIn.type !== "cut" && slot.transitionIn.duration > 0.02) {
          const half = Math.min(slot.transitionIn.duration * 0.5, slot.duration * 0.35);
          const dist = t - slot.startTime;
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

        overlayBoxesRef.current = drawOverlaysOnCanvas(
          ctx,
          overlays,
          overlayImgMapRef.current,
          t,
          cw,
          ch,
          selectedOverlayId
        );
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [playing, showOriginal, cw, ch, slots, effectClips, overlays, meta.duration, meta.beats, meta.audioUrl, audioMode, selectedOverlayId]);

  const hitTestOverlay = (e) => {
    if (!canvasRef.current) return null;
    const rect = canvasRef.current.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * cw;
    const cy = ((e.clientY - rect.top) / rect.height) * ch;
    const boxes = overlayBoxesRef.current || [];
    for (let i = boxes.length - 1; i >= 0; i--) {
      const b = boxes[i];
      if (cx >= b.x0 - 8 && cx <= b.x1 + 8 && cy >= b.y0 - 8 && cy <= b.y1 + 8) {
        return b;
      }
    }
    return null;
  };

  const handleCanvasPointerDown = (e) => {
    if (!canvasRef.current) return;
    const hit = hitTestOverlay(e);
    if (hit) {
      onSelectOverlay?.(hit.id);
      dragOverlayRef.current = hit.id;
      return;
    }
    if (!selectedOverlayId) return;
    const ov = (overlays || []).find((o) => o.id === selectedOverlayId);
    if (!ov || ov.kind === "filter") return;
    dragOverlayRef.current = selectedOverlayId;
    const rect = canvasRef.current.getBoundingClientRect();
    const nx = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.05, Math.min(0.95, (e.clientY - rect.top) / rect.height));
    onUpdateOverlayPosition?.(selectedOverlayId, nx, ny);
  };

  const handleCanvasPointerMove = (e) => {
    if (!dragOverlayRef.current || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const nx = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.05, Math.min(0.95, (e.clientY - rect.top) / rect.height));
    onUpdateOverlayPosition?.(dragOverlayRef.current, nx, ny);
  };

  const handleCanvasPointerUp = () => {
    dragOverlayRef.current = null;
  };

  const handleCanvasDoubleClick = (e) => {
    const hit = hitTestOverlay(e);
    if (hit && hit.kind === "text") {
      setPlaying(false);
      onSelectOverlay?.(hit.id);
      setInlineEditingId(hit.id);
    }
  };

  const activeSelectedTextOv =
    selectedOverlayId &&
    (overlays || []).find(
      (o) =>
        o.id === selectedOverlayId &&
        o.kind === "text" &&
        currentTime >= o.startTime &&
        currentTime <= o.endTime
    );

  const inlineOv = inlineEditingId
    ? (overlays || []).find((o) => o.id === inlineEditingId && o.kind === "text")
    : null;

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 8,
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <strong style={{ fontSize: "1rem" }}>{template.name}</strong>
          <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
            {meta.width}×{meta.height} ({meta.aspectRatio}) • {meta.fps} FPS • {meta.duration.toFixed(2)}s
            {meta.bpm > 0 ? ` • ${Math.round(meta.bpm)} BPM` : ""}
          </span>
        </div>

        <button
          className={`btn btn-sm ${showOriginal ? "btn-active" : ""}`}
          onClick={() => {
            setPlaying(false);
            setShowOriginal((v) => !v);
          }}
        >
          <SplitSquareHorizontal size={13} />
          {showOriginal ? "Viewing Original" : "Compare Original"}
        </button>
      </div>

      <div className="player-stage">
        <video
          ref={sourceVideoRef}
          src={apiUrl(template.sourceVideoUrl)}
          crossOrigin="anonymous"
          muted
          playsInline
          preload="auto"
          onSeeked={() => setRedrawTick((n) => n + 1)}
          style={{ display: "none" }}
        />

        {showOriginal ? (
          <video src={apiUrl(template.sourceVideoUrl)} controls playsInline />
        ) : (
          <div style={{ position: "relative", display: "inline-block" }}>
            <canvas
              ref={canvasRef}
              width={cw}
              height={ch}
              style={{ cursor: selectedOverlayId ? "move" : "default", display: "block" }}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerLeave={handleCanvasPointerUp}
              onDoubleClick={handleCanvasDoubleClick}
              title="Click text/sticker to drag • Double-click text to edit directly"
            />

            {activeSelectedTextOv && !inlineOv && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setPlaying(false);
                  setInlineEditingId(activeSelectedTextOv.id);
                }}
                style={{
                  position: "absolute",
                  left: `${(activeSelectedTextOv.x ?? 0.5) * 100}%`,
                  top: `${Math.max(8, (activeSelectedTextOv.y ?? 0.5) * 100 - 12)}%`,
                  transform: "translate(-50%, -100%)",
                  padding: "3px 8px",
                  fontSize: "0.7rem",
                  zIndex: 8,
                }}
              >
                <Pencil size={11} /> Edit Text
              </button>
            )}

            {inlineOv && (
              <input
                type="text"
                autoFocus
                className="input"
                value={inlineOv.text}
                onChange={(e) => onUpdateOverlayText?.(inlineOv.id, e.target.value)}
                onBlur={() => setInlineEditingId(null)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === "Escape") setInlineEditingId(null);
                }}
                style={{
                  position: "absolute",
                  left: `${(inlineOv.x ?? 0.5) * 100}%`,
                  top: `${(inlineOv.y ?? 0.5) * 100}%`,
                  transform: "translate(-50%, -50%)",
                  width: "82%",
                  textAlign: "center",
                  fontWeight: 700,
                  background: "rgba(10,12,20,0.94)",
                  border: "2px solid var(--accent)",
                  zIndex: 12,
                }}
              />
            )}
          </div>
        )}
      </div>

      {meta.audioUrl && audioMode === "reference" && (
        <audio ref={audioRef} src={apiUrl(meta.audioUrl)} preload="auto" />
      )}

      {!showOriginal && (
        <div className="player-controls">
          <button
            className="btn btn-primary btn-sm"
            onClick={() => setPlaying((p) => !p)}
          >
            {playing ? <Pause size={14} /> : <Play size={14} />}
            {playing ? "Pause" : "Play"}
          </button>
          <button
            className="btn btn-sm"
            onClick={() => {
              onTimeChange(0);
              if (audioRef.current) audioRef.current.currentTime = 0;
              setPlaying(true);
            }}
            title="Restart from 0s"
          >
            <RotateCcw size={14} />
          </button>
          <input
            type="range"
            min={0}
            max={meta.duration}
            step={0.02}
            value={Math.min(meta.duration, currentTime)}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              onTimeChange(v);
              if (audioRef.current) audioRef.current.currentTime = v;
            }}
            style={{ flex: 1 }}
          />
          <span style={{ fontSize: "0.78rem", color: "var(--text-muted)", minWidth: 86, textAlign: "right" }}>
            {currentTime.toFixed(2)}s / {meta.duration.toFixed(2)}s
          </span>
        </div>
      )}
    </div>
  );
}
