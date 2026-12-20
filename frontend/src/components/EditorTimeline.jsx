import { useMemo, useRef, useState } from "react";
import {
  Copy,
  Magnet,
  Music,
  Plus,
  Redo2,
  Scissors,
  Sparkles,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { apiUrl } from "../api";

export default function EditorTimeline({
  template,
  currentTime,
  selectedSlotId,
  selectedEffectId,
  selectedOverlayId,
  canUndo,
  canRedo,
  beatSnap,
  onToggleBeatSnap,
  onUndo,
  onRedo,
  onSelectSlot,
  onSelectTransition,
  onSelectEffect,
  onSelectOverlay,
  onSeek,
  onDropMediaOnSlot,
  onSplitAtPlayhead,
  onDuplicateSelected,
  onDeleteSelected,
  onInsertClipClick,
  onResizeOrMoveEffect,
  onResizeOrMoveOverlay,
}) {
  const tracksRef = useRef(null);
  const scrubbingRef = useRef(false);
  const dragOpRef = useRef(null);
  const [zoom, setZoom] = useState(1);
  const [dragSlotId, setDragSlotId] = useState(null);

  const { meta, slots, effectClips, overlays } = template;
  const totalDur = Math.max(0.1, meta.duration);
  const playheadPct = Math.max(0, Math.min(100, (currentTime / totalDur) * 100));

  const snapTime = (t) => {
    if (!beatSnap || !meta.beats?.length) return t;
    let best = t;
    let bestDist = 0.12;
    for (const b of meta.beats) {
      const d = Math.abs(b - t);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  };

  const timeFromClientX = (clientX) => {
    if (!tracksRef.current) return 0;
    const rect = tracksRef.current.getBoundingClientRect();
    const rel = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return rel * totalDur;
  };

  const startTrackDrag = (e, kind, item, mode) => {
    e.stopPropagation();
    if (kind === "fx") onSelectEffect(item.id);
    else onSelectOverlay(item.id);

    dragOpRef.current = {
      kind,
      id: item.id,
      mode, // "move" | "left" | "right"
      startClientX: e.clientX,
      origStart: item.startTime,
      origEnd: item.endTime,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleTrackPointerMove = (e) => {
    const op = dragOpRef.current;
    if (!op || !tracksRef.current) return;
    const rect = tracksRef.current.getBoundingClientRect();
    const dt = ((e.clientX - op.startClientX) / Math.max(1, rect.width)) * totalDur;
    const minLen = 0.25;
    let nextStart = op.origStart;
    let nextEnd = op.origEnd;

    if (op.mode === "move") {
      const span = op.origEnd - op.origStart;
      nextStart = snapTime(Math.max(0, Math.min(totalDur - span, op.origStart + dt)));
      nextEnd = nextStart + span;
    } else if (op.mode === "left") {
      nextStart = snapTime(Math.max(0, Math.min(op.origEnd - minLen, op.origStart + dt)));
    } else if (op.mode === "right") {
      nextEnd = snapTime(Math.min(totalDur, Math.max(op.origStart + minLen, op.origEnd + dt)));
    }

    const patch = {
      startTime: Number(nextStart.toFixed(2)),
      endTime: Number(nextEnd.toFixed(2)),
    };
    if (op.kind === "fx") onResizeOrMoveEffect?.(op.id, patch);
    else onResizeOrMoveOverlay?.(op.id, patch);
  };

  const endTrackDrag = () => {
    dragOpRef.current = null;
  };

  const tickStep = totalDur <= 8 ? 1 : totalDur <= 25 ? 2 : 5;
  const ticks = [];
  for (let t = 0; t <= totalDur + 0.001; t += tickStep) {
    ticks.push(Number(t.toFixed(1)));
  }

  // Deterministic beat-energy waveform bars for Track 4 visual polish
  const waveBars = useMemo(() => {
    const count = 90;
    const bars = [];
    for (let i = 0; i < count; i++) {
      const t = (i / count) * totalDur;
      let nearBeat = 0.25;
      for (const b of meta.beats || []) {
        const d = Math.abs(t - b);
        if (d < 0.14) nearBeat = Math.max(nearBeat, 0.95 - d * 4.5);
      }
      const mod = 0.18 * Math.abs(Math.sin(i * 1.7 + 0.5));
      bars.push(Math.min(1, Math.max(0.18, nearBeat + mod)));
    }
    return bars;
  }, [totalDur, meta.beats]);

  return (
    <div className="cc-timeline-panel">
      <div className="cc-tl-toolbar">
        <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
          <button
            className="btn btn-sm btn-ghost"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
          >
            <Undo2 size={14} />
          </button>
          <button
            className="btn btn-sm btn-ghost"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
          >
            <Redo2 size={14} />
          </button>
          <div className="cc-vsep" />
          <button
            className="btn btn-sm"
            onClick={onSplitAtPlayhead}
            title="Split clip at playhead (Ctrl+B)"
          >
            <Scissors size={13} /> Split
          </button>
          <button
            className="btn btn-sm"
            onClick={onDuplicateSelected}
            title="Duplicate selected clip"
          >
            <Copy size={13} /> Duplicate
          </button>
          <button
            className="btn btn-sm"
            onClick={onDeleteSelected}
            title="Delete selected item (Del)"
          >
            <Trash2 size={13} /> Delete
          </button>
          <button
            className="btn btn-sm btn-primary"
            onClick={onInsertClipClick}
            title="Insert new photo/video clip after current slot"
          >
            <Plus size={13} /> Insert Clip
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            className={`btn btn-sm ${beatSnap ? "btn-active" : ""}`}
            onClick={onToggleBeatSnap}
            title="Magnetic snap to music beats when dragging timeline blocks"
          >
            <Magnet size={13} /> Beat Snap
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => setZoom((z) => Math.max(1, z - 0.5))}
              disabled={zoom <= 1}
            >
              <ZoomOut size={13} />
            </button>
            <input
              type="range"
              min={1}
              max={4}
              step={0.25}
              value={zoom}
              onChange={(e) => setZoom(parseFloat(e.target.value))}
              style={{ width: 72 }}
            />
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => setZoom((z) => Math.min(4, z + 0.5))}
              disabled={zoom >= 4}
            >
              <ZoomIn size={13} />
            </button>
          </div>
        </div>
      </div>

      <div className="timeline-scroll">
        <div className="timeline-inner" style={{ width: `${zoom * 100}%` }}>
          <div className="timeline-grid">
            <div className="track-labels-col">
              <div className="ruler-spacer">Timeline</div>
              <div className="track-label-cell">1. Video/Photo</div>
              <div className="track-label-cell">2. Anim / FX</div>
              <div className="track-label-cell">3. Text / Overlay</div>
              <div className="track-label-cell">4. Song / Beats</div>
            </div>

            <div className="tracks-canvas-col" ref={tracksRef}>
              <div
                className="time-ruler"
                onPointerDown={(e) => {
                  scrubbingRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  onSeek(Number(timeFromClientX(e.clientX).toFixed(3)));
                }}
                onPointerMove={(e) => {
                  if (scrubbingRef.current) {
                    onSeek(Number(timeFromClientX(e.clientX).toFixed(3)));
                  }
                }}
                onPointerUp={() => {
                  scrubbingRef.current = false;
                }}
                title="Click or drag along ruler to scrub video"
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

              {/* Track 1: Filmstrip Clips + Transition Diamonds */}
              <div className="track-row track-clips">
                {slots.map((slot) => {
                  const leftPct = (slot.startTime / totalDur) * 100;
                  const widthPct = Math.max(2, (slot.duration / totalDur) * 100);
                  const thumbSrc =
                    slot.replacement?.mediaType === "image"
                      ? apiUrl(slot.replacement.url)
                      : apiUrl(slot.thumbnailUrl);
                  const hasTrans = slot.index > 0 && slot.transitionIn?.type !== "cut";
                  return (
                    <div key={slot.id}>
                      <div
                        className={`clip-block ${slot.replacement ? "replaced" : ""} ${
                          slot.id === selectedSlotId ? "selected" : ""
                        } ${dragSlotId === slot.id ? "drag-over" : ""}`}
                        style={{
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                          backgroundImage: thumbSrc ? `url("${thumbSrc}")` : undefined,
                          backgroundSize: "auto 100%",
                          backgroundRepeat: "repeat-x",
                        }}
                        title={`Clip #${slot.index + 1} (${slot.duration.toFixed(2)}s) • Drop media to replace`}
                        onClick={(e) => {
                          onSelectSlot(slot.id);
                          onSeek(Number(timeFromClientX(e.clientX).toFixed(3)));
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
                        <div className="clip-scrim" />
                        <span className="clip-tag">
                          #{slot.index + 1} {slot.replacement ? "✓" : ""} • {slot.duration.toFixed(1)}s
                        </span>
                      </div>

                      {slot.index > 0 && (
                        <button
                          type="button"
                          className={`trans-diamond ${hasTrans ? "active" : ""}`}
                          style={{ left: `${leftPct}%` }}
                          title={`Transition into Clip #${slot.index + 1}: ${
                            slot.transitionIn?.type || "cut"
                          } (Click to change)`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectTransition?.(slot.id);
                          }}
                        >
                          ◇
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Track 2: Draggable & Resizable Animation/Effect Blocks */}
              <div className="track-row track-fx">
                {(effectClips || []).map((fx) => {
                  const leftPct = Math.max(0, (fx.startTime / totalDur) * 100);
                  const widthPct = Math.max(2, ((fx.endTime - fx.startTime) / totalDur) * 100);
                  const animLabel =
                    fx.animation.type !== "static"
                      ? fx.animation.type.replace("_", " ")
                      : fx.label || "Effect";
                  return (
                    <div
                      key={fx.id}
                      className={`fx-block ${fx.id === selectedEffectId ? "selected" : ""}`}
                      style={{
                        left: `${leftPct}%`,
                        width: `${Math.min(100 - leftPct, widthPct)}%`,
                      }}
                      title={`${animLabel} (${fx.startTime.toFixed(2)}s–${fx.endTime.toFixed(2)}s) • Drag body to move, edges to resize`}
                      onPointerDown={(e) => startTrackDrag(e, "fx", fx, "move")}
                      onPointerMove={handleTrackPointerMove}
                      onPointerUp={endTrackDrag}
                    >
                      <div
                        className="trim-handle left"
                        onPointerDown={(e) => startTrackDrag(e, "fx", fx, "left")}
                      />
                      <Sparkles size={10} style={{ flexShrink: 0 }} />
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{animLabel}</span>
                      <div
                        className="trim-handle right"
                        onPointerDown={(e) => startTrackDrag(e, "fx", fx, "right")}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Track 3: Draggable & Resizable Text & Sticker Overlays */}
              <div className="track-row track-overlays">
                {(overlays || []).map((ov) => {
                  const leftPct = Math.max(0, (ov.startTime / totalDur) * 100);
                  const widthPct = Math.max(2, ((ov.endTime - ov.startTime) / totalDur) * 100);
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
                      title={`${label} • Drag body to move, edges to resize`}
                      onPointerDown={(e) => startTrackDrag(e, "ov", ov, "move")}
                      onPointerMove={handleTrackPointerMove}
                      onPointerUp={endTrackDrag}
                    >
                      <div
                        className="trim-handle left"
                        onPointerDown={(e) => startTrackDrag(e, "ov", ov, "left")}
                      />
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
                      <div
                        className="trim-handle right"
                        onPointerDown={(e) => startTrackDrag(e, "ov", ov, "right")}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Track 4: Audio Waveform & Beat Ticks */}
              <div
                className="track-row track-audio"
                onClick={(e) => onSeek(Number(timeFromClientX(e.clientX).toFixed(3)))}
              >
                <div className="audio-bar">
                  <div className="waveform-bars">
                    {waveBars.map((amp, i) => (
                      <span key={i} style={{ height: `${Math.round(amp * 100)}%` }} />
                    ))}
                  </div>
                  <div className="audio-label">
                    <Music size={10} />
                    <span>
                      {meta.hasAudio
                        ? `Song${meta.bpm > 0 ? ` • ${Math.round(meta.bpm)} BPM` : ""}`
                        : "No Original Audio"}
                    </span>
                  </div>
                </div>
                {meta.beats.map((b, i) => {
                  const leftPct = (b / totalDur) * 100;
                  if (leftPct < 0 || leftPct > 100) return null;
                  return <div key={`${b}-${i}`} className="beat-tick" style={{ left: `${leftPct}%` }} />;
                })}
              </div>

              {/* Playhead */}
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
