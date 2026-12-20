import { useRef, useState } from "react";
import { Music, Palette, Plus, Scissors, Sparkles, Sticker, Type, Wand2, ZoomIn, ZoomOut } from "lucide-react";
import { apiUrl } from "../api";

export default function EditorTimeline({
  template,
  currentTime,
  selectedSlotId,
  selectedEffectId,
  selectedOverlayId,
  onSelectSlot,
  onSelectEffect,
  onSelectOverlay,
  onSeek,
  onDropMediaOnSlot,
  onSplitAtPlayhead,
  onInsertClipClick,
  onAddEffectClip,
  onAddTextOverlay,
  onAddStickerClick,
}) {
  const tracksRef = useRef(null);
  const scrubbingRef = useRef(false);
  const [zoom, setZoom] = useState(1);
  const [dragSlotId, setDragSlotId] = useState(null);

  const { meta, slots, effectClips, overlays } = template;
  const totalDur = Math.max(0.1, meta.duration);
  const playheadPct = Math.max(0, Math.min(100, (currentTime / totalDur) * 100));

  const seekFromPointer = (e) => {
    if (!tracksRef.current) return;
    const rect = tracksRef.current.getBoundingClientRect();
    const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    onSeek(Number((rel * totalDur).toFixed(3)));
  };

  // Generate clean ruler ticks
  const tickStep = totalDur <= 8 ? 1 : totalDur <= 25 ? 2 : 5;
  const ticks = [];
  for (let t = 0; t <= totalDur + 0.001; t += tickStep) {
    ticks.push(Number(t.toFixed(1)));
  }

  return (
    <div className="card timeline-studio">
      {/* CapCut-style Action Toolbar right above the Timeline */}
      <div className="timeline-toolbar">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          <button
            className="btn btn-sm"
            onClick={onSplitAtPlayhead}
            title="Split current clip at playhead"
          >
            <Scissors size={13} /> Split Here
          </button>
          <button
            className="btn btn-sm"
            onClick={onInsertClipClick}
            title="Insert a new photo or video clip after current slot"
          >
            <Plus size={13} /> Add Clip
          </button>
          <button
            className="btn btn-sm"
            onClick={() => onAddEffectClip("zoom_in")}
            title="Add independent Animation block on Track 2 at playhead"
          >
            <Wand2 size={13} /> + Animation
          </button>
          <button
            className="btn btn-sm"
            onClick={() => onAddEffectClip("effect")}
            title="Add independent Color/FX block on Track 2 at playhead"
          >
            <Palette size={13} /> + Effect
          </button>
          <button
            className="btn btn-primary btn-sm"
            onClick={onAddTextOverlay}
            title="Add text caption at playhead"
          >
            <Type size={13} /> + Text
          </button>
          <button
            className="btn btn-sm"
            onClick={onAddStickerClick}
            title="Add image/sticker overlay at playhead"
          >
            <Sticker size={13} /> + Sticker
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: "0.73rem", color: "var(--text-muted)" }}>
            Zoom {zoom}x
          </span>
          <button
            className="btn btn-sm"
            onClick={() => setZoom((z) => Math.max(1, z - 1))}
            disabled={zoom <= 1}
          >
            <ZoomOut size={13} />
          </button>
          <button
            className="btn btn-sm"
            onClick={() => setZoom((z) => Math.min(4, z + 1))}
            disabled={zoom >= 4}
          >
            <ZoomIn size={13} />
          </button>
        </div>
      </div>

      {/* Scrollable Multi-Track Canvas */}
      <div className="timeline-scroll">
        <div
          className="timeline-inner"
          style={{ width: `${zoom * 100}%` }}
        >
          {/* Left Labels Column + Right Scrubbing Area */}
          <div className="timeline-grid">
            <div className="track-labels-col">
              <div className="ruler-spacer">Time</div>
              <div className="track-label-cell">1. Clips</div>
              <div className="track-label-cell">2. Anim / FX</div>
              <div className="track-label-cell">3. Text / Overlay</div>
              <div className="track-label-cell">4. Song / Beats</div>
            </div>

            <div className="tracks-canvas-col" ref={tracksRef}>
              {/* Draggable Time Ruler */}
              <div
                className="time-ruler"
                onPointerDown={(e) => {
                  scrubbingRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  seekFromPointer(e);
                }}
                onPointerMove={(e) => {
                  if (scrubbingRef.current) seekFromPointer(e);
                }}
                onPointerUp={() => {
                  scrubbingRef.current = false;
                }}
                title="Click or drag anywhere to scrub video"
              >
                {ticks.map((t) => (
                  <span
                    key={t}
                    className="ruler-tick"
                    style={{ left: `${(t / totalDur) * 100}%` }}
                  >
                    {t}s
                  </span>
                ))}
              </div>

              {/* Track 1: Video & Photo Media Clips */}
              <div className="track-row track-clips">
                {slots.map((slot) => {
                  const leftPct = (slot.startTime / totalDur) * 100;
                  const widthPct = Math.max(2, (slot.duration / totalDur) * 100);
                  const thumbSrc =
                    slot.replacement?.mediaType === "image"
                      ? apiUrl(slot.replacement.url)
                      : apiUrl(slot.thumbnailUrl);
                  return (
                    <div
                      key={slot.id}
                      className={`clip-block ${slot.replacement ? "replaced" : ""} ${
                        slot.id === selectedSlotId ? "selected" : ""
                      } ${dragSlotId === slot.id ? "drag-over" : ""}`}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      title={`Slot #${slot.index + 1} (${slot.duration.toFixed(2)}s) — Click to select or drop new media`}
                      onClick={(e) => {
                        onSelectSlot(slot.id);
                        seekFromPointer(e);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragSlotId(slot.id);
                      }}
                      onDragLeave={() => setDragSlotId(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragSlotId(null);
                        const file = e.dataTransfer.files?.[0];
                        if (file) onDropMediaOnSlot?.(slot.id, file);
                      }}
                    >
                      {thumbSrc && <img src={thumbSrc} alt={`Slot ${slot.index + 1}`} />}
                      <span className="clip-tag">
                        #{slot.index + 1} {slot.replacement ? "✓" : ""}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Track 2: Independent Animations & Effects */}
              <div className="track-row track-fx">
                {(effectClips || []).map((fx) => {
                  const leftPct = Math.max(0, (fx.startTime / totalDur) * 100);
                  const widthPct = Math.max(
                    2,
                    ((fx.endTime - fx.startTime) / totalDur) * 100
                  );
                  const animLabel =
                    fx.animation.type !== "static"
                      ? fx.animation.type.replace("_", " ")
                      : fx.label || "Color/FX";
                  return (
                    <div
                      key={fx.id}
                      className={`fx-block ${fx.id === selectedEffectId ? "selected" : ""}`}
                      style={{
                        left: `${leftPct}%`,
                        width: `${Math.min(100 - leftPct, widthPct)}%`,
                      }}
                      title={`${fx.label || animLabel} (${fx.startTime.toFixed(2)}s–${fx.endTime.toFixed(2)}s)`}
                      onClick={() => {
                        onSelectEffect(fx.id);
                        onSeek(fx.startTime);
                      }}
                    >
                      <Sparkles size={10} style={{ flexShrink: 0 }} />
                      <span>{animLabel}</span>
                    </div>
                  );
                })}
              </div>

              {/* Track 3: Text & Sticker Overlays */}
              <div className="track-row track-overlays">
                {(overlays || []).map((ov) => {
                  const leftPct = Math.max(0, (ov.startTime / totalDur) * 100);
                  const widthPct = Math.max(
                    2,
                    ((ov.endTime - ov.startTime) / totalDur) * 100
                  );
                  const label =
                    ov.kind === "text"
                      ? `T: ${ov.text || "Text"}`
                      : ov.kind === "image"
                      ? `Sticker: ${ov.filename || "Image"}`
                      : `FX: ${ov.filterPreset.replace("_", " ")}`;
                  return (
                    <div
                      key={ov.id}
                      className={`overlay-block ${ov.id === selectedOverlayId ? "selected" : ""}`}
                      style={{
                        left: `${leftPct}%`,
                        width: `${Math.min(100 - leftPct, widthPct)}%`,
                      }}
                      title={label}
                      onClick={() => {
                        onSelectOverlay(ov.id);
                        onSeek(ov.startTime);
                      }}
                    >
                      {label}
                    </div>
                  );
                })}
              </div>

              {/* Track 4: Audio & Beat Markers */}
              <div
                className="track-row track-audio"
                onClick={seekFromPointer}
              >
                <div className="audio-bar">
                  <Music size={11} />
                  <span>
                    {meta.hasAudio
                      ? `Song Track${meta.bpm > 0 ? ` • ${Math.round(meta.bpm)} BPM` : ""}`
                      : "No Original Audio"}
                  </span>
                </div>
                {meta.beats.map((b, i) => {
                  const leftPct = (b / totalDur) * 100;
                  if (leftPct < 0 || leftPct > 100) return null;
                  return (
                    <div
                      key={`${b}-${i}`}
                      className="beat-tick"
                      style={{ left: `${leftPct}%` }}
                    />
                  );
                })}
              </div>

              {/* Global Playhead */}
              <div className="playhead-line" style={{ left: `${playheadPct}%` }}>
                <div className="playhead-knob" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
