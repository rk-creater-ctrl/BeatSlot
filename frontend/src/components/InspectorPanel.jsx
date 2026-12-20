import { useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  ImagePlus,
  Layers,
  Palette,
  RotateCcw,
  Scissors,
  Sparkles,
  Sticker,
  Trash2,
  Type,
  Wand2,
} from "lucide-react";

const ANIMATION_PRESETS = [
  { id: "static", label: "Static" },
  { id: "zoom_in", label: "Zoom In" },
  { id: "zoom_out", label: "Zoom Out" },
  { id: "bounce_zoom", label: "Bounce Zoom" },
  { id: "pan_left", label: "Pan Left" },
  { id: "pan_right", label: "Pan Right" },
  { id: "pan_up", label: "Pan Up" },
  { id: "pan_down", label: "Pan Down" },
  { id: "ken_burns", label: "Ken Burns" },
  { id: "rotate_cw", label: "Rotate CW" },
  { id: "rotate_ccw", label: "Rotate CCW" },
  { id: "shake", label: "Shake" },
];

const TRANSITION_OPTIONS = [
  "cut",
  "crossfade",
  "flash_white",
  "fade_black",
  "slide_left",
  "slide_right",
  "slide_up",
  "slide_down",
  "whip_pan",
  "zoom_in",
  "glitch",
];

function buildAnimationPreset(type, prevAnim) {
  const base = {
    ...prevAnim,
    type,
    startScale: 1.0,
    endScale: 1.0,
    startX: 0.0,
    endX: 0.0,
    startY: 0.0,
    endY: 0.0,
    startRotation: 0.0,
    endRotation: 0.0,
    shakeIntensity: 0.0,
  };
  if (type === "zoom_in") return { ...base, startScale: 1.0, endScale: 1.2 };
  if (type === "zoom_out") return { ...base, startScale: 1.2, endScale: 1.0 };
  if (type === "bounce_zoom") return { ...base, startScale: 1.24, endScale: 1.05, easing: "ease_out" };
  if (type === "pan_right") return { ...base, startScale: 1.15, endScale: 1.15, startX: 0.07, endX: -0.07 };
  if (type === "pan_left") return { ...base, startScale: 1.15, endScale: 1.15, startX: -0.07, endX: 0.07 };
  if (type === "pan_down") return { ...base, startScale: 1.15, endScale: 1.15, startY: 0.07, endY: -0.07 };
  if (type === "pan_up") return { ...base, startScale: 1.15, endScale: 1.15, startY: -0.07, endY: 0.07 };
  if (type === "ken_burns") return { ...base, startScale: 1.04, endScale: 1.22, startX: -0.04, endX: 0.04 };
  if (type === "rotate_cw") return { ...base, startScale: 1.14, endScale: 1.14, startRotation: -3.5, endRotation: 3.5 };
  if (type === "rotate_ccw") return { ...base, startScale: 1.14, endScale: 1.14, startRotation: 3.5, endRotation: -3.5 };
  if (type === "shake") return { ...base, startScale: 1.12, endScale: 1.12, shakeIntensity: 0.45 };
  return base;
}

export default function InspectorPanel({
  template,
  selectedSlot,
  selectedOverlayId,
  activeTab,
  onChangeTab,
  onUploadSlotMedia,
  onClearSlotMedia,
  onPatchSlot,
  onApplySlotToAll,
  onSplitSlot,
  onDuplicateSlot,
  onDeleteSlot,
  onMoveSlot,
  onSelectOverlay,
  onAddTextOverlay,
  onAddImageOverlay,
  onAddFilterOverlay,
  onUpdateOverlay,
  onDeleteOverlay,
}) {
  const replaceInputRef = useRef(null);
  const stickerInputRef = useRef(null);
  const [busySticker, setBusySticker] = useState(false);

  const selectedOverlay = (template.overlays || []).find((o) => o.id === selectedOverlayId);

  return (
    <div className="card">
      <div className="inspector-tabs">
        <button
          className={`inspector-tab ${activeTab === "media" ? "active" : ""}`}
          onClick={() => onChangeTab("media")}
        >
          <ImagePlus size={13} /> Clip
        </button>
        <button
          className={`inspector-tab ${activeTab === "animation" ? "active" : ""}`}
          onClick={() => onChangeTab("animation")}
        >
          <Wand2 size={13} /> Motion
        </button>
        <button
          className={`inspector-tab ${activeTab === "color" ? "active" : ""}`}
          onClick={() => onChangeTab("color")}
        >
          <Palette size={13} /> Color/FX
        </button>
        <button
          className={`inspector-tab ${activeTab === "overlays" ? "active" : ""}`}
          onClick={() => onChangeTab("overlays")}
        >
          <Type size={13} /> Text / FX
        </button>
      </div>

      {activeTab === "media" && selectedSlot && (
        <div className="inspector-section">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <strong>Slot #{selectedSlot.index + 1}</strong>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                {selectedSlot.startTime.toFixed(2)}s – {selectedSlot.endTime.toFixed(2)}s
              </div>
            </div>
            <div style={{ display: "flex", gap: 4 }}>
              <button
                className="btn btn-sm"
                title="Move earlier"
                disabled={selectedSlot.index === 0}
                onClick={() => onMoveSlot(selectedSlot.id, -1)}
              >
                <ArrowLeft size={13} />
              </button>
              <button
                className="btn btn-sm"
                title="Move later"
                disabled={selectedSlot.index === template.slots.length - 1}
                onClick={() => onMoveSlot(selectedSlot.id, 1)}
              >
                <ArrowRight size={13} />
              </button>
            </div>
          </div>

          <input
            ref={replaceInputRef}
            type="file"
            accept="image/*,video/*,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadSlotMedia(selectedSlot.id, f);
              e.target.value = "";
            }}
          />

          <div style={{ display: "flex", gap: 8 }}>
            <button
              className="btn btn-primary btn-sm"
              style={{ flex: 1 }}
              onClick={() => replaceInputRef.current?.click()}
            >
              <ImagePlus size={14} />{" "}
              {selectedSlot.replacement ? "Change Photo / Video" : "Replace Photo / Video"}
            </button>
            {selectedSlot.replacement && (
              <button
                className="btn btn-sm"
                onClick={() => onClearSlotMedia(selectedSlot.id)}
                title="Revert to original clip"
              >
                <RotateCcw size={14} />
              </button>
            )}
          </div>

          <div className="field-row">
            <div className="field-label">
              <span>Slot Duration</span>
              <strong>{selectedSlot.duration.toFixed(2)}s</strong>
            </div>
            <input
              type="range"
              min={0.3}
              max={10.0}
              step={0.05}
              value={selectedSlot.duration}
              onChange={(e) =>
                onPatchSlot(selectedSlot.id, { duration: parseFloat(e.target.value) })
              }
            />
          </div>

          <div className="two-col">
            <div className="field-row">
              <div className="field-label">
                <span>Fit Mode</span>
              </div>
              <select
                className="input"
                value={selectedSlot.fitMode || "cover"}
                onChange={(e) => onPatchSlot(selectedSlot.id, { fitMode: e.target.value })}
              >
                <option value="cover">Crop to Fill</option>
                <option value="contain_blur">Blur Background Fit</option>
              </select>
            </div>

            <div className="field-row">
              <div className="field-label">
                <span>Mirror Flip</span>
              </div>
              <button
                className={`btn btn-sm ${selectedSlot.flipX ? "btn-active" : ""}`}
                onClick={() => onPatchSlot(selectedSlot.id, { flipX: !selectedSlot.flipX })}
              >
                {selectedSlot.flipX ? "Flipped Horizontally" : "Normal"}
              </button>
            </div>
          </div>

          <div className="field-row">
            <div className="field-label">
              <span>Video Speed</span>
              <strong>{(selectedSlot.speed || 1).toFixed(2)}x</strong>
            </div>
            <input
              type="range"
              min={0.5}
              max={2.0}
              step={0.05}
              value={selectedSlot.speed || 1.0}
              onChange={(e) =>
                onPatchSlot(selectedSlot.id, { speed: parseFloat(e.target.value) })
              }
            />
          </div>

          {selectedSlot.replacement?.mediaType === "video" && (
            <div className="field-row">
              <div className="field-label">
                <span>Video Trim Start</span>
                <strong>{(selectedSlot.replacement.trimStart || 0).toFixed(2)}s</strong>
              </div>
              <input
                type="range"
                min={0}
                max={15}
                step={0.1}
                value={selectedSlot.replacement.trimStart || 0}
                onChange={(e) =>
                  onPatchSlot(selectedSlot.id, { trimStart: parseFloat(e.target.value) })
                }
              />
            </div>
          )}

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", paddingTop: 4 }}>
            <button
              className="btn btn-sm"
              disabled={selectedSlot.duration < 0.5}
              onClick={() => onSplitSlot(selectedSlot.id)}
            >
              <Scissors size={13} /> Split
            </button>
            <button className="btn btn-sm" onClick={() => onDuplicateSlot(selectedSlot.id)}>
              <Copy size={13} /> Duplicate
            </button>
            <button
              className="btn btn-sm btn-danger"
              disabled={template.slots.length <= 1}
              onClick={() => onDeleteSlot(selectedSlot.id)}
            >
              <Trash2 size={13} /> Delete
            </button>
          </div>
        </div>
      )}

      {activeTab === "animation" && selectedSlot && (
        <div className="inspector-section">
          <div className="field-label">
            <span>Replace / Choose Animation (Slot #{selectedSlot.index + 1})</span>
            <strong>{selectedSlot.animation.type.replace("_", " ")}</strong>
          </div>

          <div className="preset-grid">
            {ANIMATION_PRESETS.map((p) => (
              <button
                key={p.id}
                className={`preset-chip ${
                  selectedSlot.animation.type === p.id ? "active" : ""
                }`}
                onClick={() =>
                  onPatchSlot(selectedSlot.id, {
                    animation: buildAnimationPreset(p.id, selectedSlot.animation),
                  })
                }
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="two-col">
            <div className="field-row">
              <div className="field-label">
                <span>Start Scale</span>
                <strong>{selectedSlot.animation.startScale.toFixed(2)}x</strong>
              </div>
              <input
                type="range"
                min={0.85}
                max={1.6}
                step={0.02}
                value={selectedSlot.animation.startScale}
                onChange={(e) =>
                  onPatchSlot(selectedSlot.id, {
                    animation: { ...selectedSlot.animation, startScale: parseFloat(e.target.value) },
                  })
                }
              />
            </div>

            <div className="field-row">
              <div className="field-label">
                <span>End Scale</span>
                <strong>{selectedSlot.animation.endScale.toFixed(2)}x</strong>
              </div>
              <input
                type="range"
                min={0.85}
                max={1.6}
                step={0.02}
                value={selectedSlot.animation.endScale}
                onChange={(e) =>
                  onPatchSlot(selectedSlot.id, {
                    animation: { ...selectedSlot.animation, endScale: parseFloat(e.target.value) },
                  })
                }
              />
            </div>
          </div>

          <div className="two-col">
            <div className="field-row">
              <div className="field-label">
                <span>Start Pan X</span>
                <strong>{Math.round(selectedSlot.animation.startX * 100)}%</strong>
              </div>
              <input
                type="range"
                min={-0.2}
                max={0.2}
                step={0.01}
                value={selectedSlot.animation.startX}
                onChange={(e) =>
                  onPatchSlot(selectedSlot.id, {
                    animation: { ...selectedSlot.animation, startX: parseFloat(e.target.value) },
                  })
                }
              />
            </div>

            <div className="field-row">
              <div className="field-label">
                <span>End Pan X</span>
                <strong>{Math.round(selectedSlot.animation.endX * 100)}%</strong>
              </div>
              <input
                type="range"
                min={-0.2}
                max={0.2}
                step={0.01}
                value={selectedSlot.animation.endX}
                onChange={(e) =>
                  onPatchSlot(selectedSlot.id, {
                    animation: { ...selectedSlot.animation, endX: parseFloat(e.target.value) },
                  })
                }
              />
            </div>
          </div>

          <div className="two-col">
            <div className="field-row">
              <div className="field-label">
                <span>Start Pan Y</span>
                <strong>{Math.round(selectedSlot.animation.startY * 100)}%</strong>
              </div>
              <input
                type="range"
                min={-0.2}
                max={0.2}
                step={0.01}
                value={selectedSlot.animation.startY}
                onChange={(e) =>
                  onPatchSlot(selectedSlot.id, {
                    animation: { ...selectedSlot.animation, startY: parseFloat(e.target.value) },
                  })
                }
              />
            </div>

            <div className="field-row">
              <div className="field-label">
                <span>End Pan Y</span>
                <strong>{Math.round(selectedSlot.animation.endY * 100)}%</strong>
              </div>
              <input
                type="range"
                min={-0.2}
                max={0.2}
                step={0.01}
                value={selectedSlot.animation.endY}
                onChange={(e) =>
                  onPatchSlot(selectedSlot.id, {
                    animation: { ...selectedSlot.animation, endY: parseFloat(e.target.value) },
                  })
                }
              />
            </div>
          </div>

          <div className="two-col">
            <div className="field-row">
              <div className="field-label">
                <span>End Rotation</span>
                <strong>{selectedSlot.animation.endRotation.toFixed(1)}°</strong>
              </div>
              <input
                type="range"
                min={-20}
                max={20}
                step={0.5}
                value={selectedSlot.animation.endRotation}
                onChange={(e) =>
                  onPatchSlot(selectedSlot.id, {
                    animation: {
                      ...selectedSlot.animation,
                      startRotation: -parseFloat(e.target.value),
                      endRotation: parseFloat(e.target.value),
                    },
                  })
                }
              />
            </div>

            <div className="field-row">
              <div className="field-label">
                <span>Easing</span>
              </div>
              <select
                className="input"
                value={selectedSlot.animation.easing}
                onChange={(e) =>
                  onPatchSlot(selectedSlot.id, {
                    animation: { ...selectedSlot.animation, easing: e.target.value },
                  })
                }
              >
                <option value="ease_in_out">Ease In-Out</option>
                <option value="ease_out">Snap / Ease Out</option>
                <option value="linear">Linear</option>
              </select>
            </div>
          </div>

          <div className="field-row">
            <div className="field-label">
              <span>Camera Shake Intensity</span>
              <strong>{Math.round(selectedSlot.animation.shakeIntensity * 100)}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={0.9}
              step={0.05}
              value={selectedSlot.animation.shakeIntensity}
              onChange={(e) =>
                onPatchSlot(selectedSlot.id, {
                  animation: { ...selectedSlot.animation, shakeIntensity: parseFloat(e.target.value) },
                })
              }
            />
          </div>

          {selectedSlot.index > 0 && (
            <div className="two-col">
              <div className="field-row">
                <div className="field-label">
                  <span>Transition In</span>
                </div>
                <select
                  className="input"
                  value={selectedSlot.transitionIn.type}
                  onChange={(e) =>
                    onPatchSlot(selectedSlot.id, {
                      transitionIn: {
                        type: e.target.value,
                        duration: e.target.value === "cut" ? 0 : selectedSlot.transitionIn.duration || 0.28,
                      },
                    })
                  }
                >
                  {TRANSITION_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-row">
                <div className="field-label">
                  <span>Trans. Duration</span>
                  <strong>{selectedSlot.transitionIn.duration.toFixed(2)}s</strong>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={0.9}
                  step={0.05}
                  disabled={selectedSlot.transitionIn.type === "cut"}
                  value={selectedSlot.transitionIn.duration || 0.25}
                  onChange={(e) =>
                    onPatchSlot(selectedSlot.id, {
                      transitionIn: {
                        ...selectedSlot.transitionIn,
                        duration: parseFloat(e.target.value),
                      },
                    })
                  }
                />
              </div>
            </div>
          )}

          <button
            className="btn btn-sm"
            onClick={() => onApplySlotToAll(selectedSlot.id)}
          >
            <Sparkles size={13} /> Apply This Motion &amp; Color to All Slots
          </button>
        </div>
      )}

      {activeTab === "color" && selectedSlot && (
        <div className="inspector-section">
          <div className="field-row">
            <div className="field-label">
              <span>Brightness</span>
              <strong>{selectedSlot.effects.colorGrade.brightness.toFixed(2)}</strong>
            </div>
            <input
              type="range"
              min={-0.35}
              max={0.35}
              step={0.02}
              value={selectedSlot.effects.colorGrade.brightness}
              onChange={(e) =>
                onPatchSlot(selectedSlot.id, {
                  effects: {
                    ...selectedSlot.effects,
                    colorGrade: {
                      ...selectedSlot.effects.colorGrade,
                      brightness: parseFloat(e.target.value),
                    },
                  },
                })
              }
            />
          </div>

          <div className="field-row">
            <div className="field-label">
              <span>Contrast</span>
              <strong>{selectedSlot.effects.colorGrade.contrast.toFixed(2)}x</strong>
            </div>
            <input
              type="range"
              min={0.6}
              max={1.6}
              step={0.03}
              value={selectedSlot.effects.colorGrade.contrast}
              onChange={(e) =>
                onPatchSlot(selectedSlot.id, {
                  effects: {
                    ...selectedSlot.effects,
                    colorGrade: {
                      ...selectedSlot.effects.colorGrade,
                      contrast: parseFloat(e.target.value),
                    },
                  },
                })
              }
            />
          </div>

          <div className="field-row">
            <div className="field-label">
              <span>Saturation</span>
              <strong>{selectedSlot.effects.colorGrade.saturation.toFixed(2)}x</strong>
            </div>
            <input
              type="range"
              min={0}
              max={1.8}
              step={0.05}
              value={selectedSlot.effects.colorGrade.saturation}
              onChange={(e) =>
                onPatchSlot(selectedSlot.id, {
                  effects: {
                    ...selectedSlot.effects,
                    colorGrade: {
                      ...selectedSlot.effects.colorGrade,
                      saturation: parseFloat(e.target.value),
                    },
                  },
                })
              }
            />
          </div>

          <div className="field-row">
            <div className="field-label">
              <span>Warmth (Cool ↔ Warm)</span>
              <strong>{selectedSlot.effects.colorGrade.warmth.toFixed(2)}</strong>
            </div>
            <input
              type="range"
              min={-0.6}
              max={0.6}
              step={0.03}
              value={selectedSlot.effects.colorGrade.warmth}
              onChange={(e) =>
                onPatchSlot(selectedSlot.id, {
                  effects: {
                    ...selectedSlot.effects,
                    colorGrade: {
                      ...selectedSlot.effects.colorGrade,
                      warmth: parseFloat(e.target.value),
                    },
                  },
                })
              }
            />
          </div>

          <div className="two-col">
            <div className="field-row">
              <div className="field-label">
                <span>Vignette</span>
                <strong>{Math.round(selectedSlot.effects.colorGrade.vignette * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={selectedSlot.effects.colorGrade.vignette}
                onChange={(e) =>
                  onPatchSlot(selectedSlot.id, {
                    effects: {
                      ...selectedSlot.effects,
                      colorGrade: {
                        ...selectedSlot.effects.colorGrade,
                        vignette: parseFloat(e.target.value),
                      },
                    },
                  })
                }
              />
            </div>

            <div className="field-row">
              <div className="field-label">
                <span>Beat Pulse</span>
                <strong>{Math.round(selectedSlot.effects.beatPulse * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={selectedSlot.effects.beatPulse}
                onChange={(e) =>
                  onPatchSlot(selectedSlot.id, {
                    effects: { ...selectedSlot.effects, beatPulse: parseFloat(e.target.value) },
                  })
                }
              />
            </div>
          </div>

          <div className="two-col">
            <div className="field-row">
              <div className="field-label">
                <span>Glitch RGB</span>
                <strong>{Math.round(selectedSlot.effects.glitchIntensity * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={selectedSlot.effects.glitchIntensity}
                onChange={(e) =>
                  onPatchSlot(selectedSlot.id, {
                    effects: { ...selectedSlot.effects, glitchIntensity: parseFloat(e.target.value) },
                  })
                }
              />
            </div>

            <div className="field-row">
              <div className="field-label">
                <span>Letterbox</span>
                <strong>{Math.round(selectedSlot.effects.letterboxRatio * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0}
                max={0.28}
                step={0.02}
                value={selectedSlot.effects.letterboxRatio}
                onChange={(e) =>
                  onPatchSlot(selectedSlot.id, {
                    effects: { ...selectedSlot.effects, letterboxRatio: parseFloat(e.target.value) },
                  })
                }
              />
            </div>
          </div>
        </div>
      )}

      {activeTab === "overlays" && (
        <div className="inspector-section">
          <input
            ref={stickerInputRef}
            type="file"
            accept="image/*,.png,.webp,.jpg,.jpeg"
            style={{ display: "none" }}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) {
                setBusySticker(true);
                try {
                  await onAddImageOverlay(f);
                } finally {
                  setBusySticker(false);
                }
              }
              e.target.value = "";
            }}
          />

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button className="btn btn-primary btn-sm" onClick={onAddTextOverlay}>
              <Type size={13} /> + Text
            </button>
            <button
              className="btn btn-sm"
              disabled={busySticker}
              onClick={() => stickerInputRef.current?.click()}
            >
              <Sticker size={13} /> {busySticker ? "Uploading..." : "+ Sticker / Logo"}
            </button>
            <button className="btn btn-sm" onClick={onAddFilterOverlay}>
              <Sparkles size={13} /> + Filter FX
            </button>
          </div>

          {(template.overlays || []).length === 0 ? (
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", padding: "12px 0" }}>
              No overlays yet. Add text captions, logos/stickers, or cinematic filter layers.
            </div>
          ) : (
            <div style={{ display: "grid", gap: 6, maxHeight: 135, overflowY: "auto" }}>
              {template.overlays.map((ov) => (
                <div
                  key={ov.id}
                  onClick={() => onSelectOverlay(ov.id)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "6px 9px",
                    borderRadius: 7,
                    background: ov.id === selectedOverlayId ? "rgba(99,102,241,0.22)" : "var(--bg)",
                    border: `1px solid ${
                      ov.id === selectedOverlayId ? "var(--accent)" : "var(--border)"
                    }`,
                    cursor: "pointer",
                    fontSize: "0.78rem",
                  }}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {ov.kind === "text"
                      ? `Text: ${ov.text}`
                      : ov.kind === "image"
                      ? `Sticker: ${ov.filename}`
                      : `Filter: ${ov.filterPreset.replace("_", " ")}`}{" "}
                    ({ov.startTime.toFixed(1)}s–{ov.endTime.toFixed(1)}s)
                  </span>
                  <button
                    className="btn btn-sm btn-ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteOverlay(ov.id);
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {selectedOverlay && (
            <div
              style={{
                borderTop: "1px solid var(--border)",
                paddingTop: 10,
                display: "grid",
                gap: 10,
              }}
            >
              {selectedOverlay.kind === "text" && (
                <>
                  <div className="field-row">
                    <div className="field-label">
                      <span>Edit Text (also double-click on video)</span>
                      <button
                        type="button"
                        className={`btn btn-sm ${selectedOverlay.bold ? "btn-active" : ""}`}
                        style={{ padding: "2px 8px", fontSize: "0.7rem" }}
                        onClick={() =>
                          onUpdateOverlay(selectedOverlay.id, { bold: !selectedOverlay.bold })
                        }
                      >
                        B Bold
                      </button>
                    </div>
                    <textarea
                      key={selectedOverlay.id}
                      autoFocus
                      className="textarea"
                      rows={2}
                      placeholder="Type your text overlay..."
                      value={selectedOverlay.text}
                      onChange={(e) =>
                        onUpdateOverlay(selectedOverlay.id, { text: e.target.value })
                      }
                    />
                  </div>
                  <div className="two-col">
                    <div className="field-row">
                      <div className="field-label">
                        <span>Size</span>
                        <strong>{Math.round(selectedOverlay.fontSize * 100)}</strong>
                      </div>
                      <input
                        type="range"
                        min={0.025}
                        max={0.14}
                        step={0.005}
                        value={selectedOverlay.fontSize}
                        onChange={(e) =>
                          onUpdateOverlay(selectedOverlay.id, {
                            fontSize: parseFloat(e.target.value),
                          })
                        }
                      />
                    </div>
                    <div className="field-row">
                      <div className="field-label">
                        <span>Colors (Text / Box)</span>
                      </div>
                      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <input
                          type="color"
                          value={selectedOverlay.color}
                          onChange={(e) =>
                            onUpdateOverlay(selectedOverlay.id, { color: e.target.value })
                          }
                        />
                        <input
                          type="color"
                          value={selectedOverlay.bgColor}
                          onChange={(e) =>
                            onUpdateOverlay(selectedOverlay.id, { bgColor: e.target.value })
                          }
                        />
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={selectedOverlay.bgOpacity}
                          title="Background pill opacity"
                          onChange={(e) =>
                            onUpdateOverlay(selectedOverlay.id, {
                              bgOpacity: parseFloat(e.target.value),
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onUpdateOverlay(selectedOverlay.id, { x: 0.5, y: 0.16 })}
                    >
                      Top
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onUpdateOverlay(selectedOverlay.id, { x: 0.5, y: 0.5 })}
                    >
                      Center
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onUpdateOverlay(selectedOverlay.id, { x: 0.5, y: 0.82 })}
                    >
                      Bottom
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        onUpdateOverlay(selectedOverlay.id, {
                          startTime: 0,
                          endTime: template.meta.duration,
                        })
                      }
                    >
                      Full Video
                    </button>
                  </div>
                </>
              )}

              {selectedOverlay.kind === "image" && (
                <div className="two-col">
                  <div className="field-row">
                    <div className="field-label">
                      <span>Sticker Scale</span>
                      <strong>{Math.round(selectedOverlay.scale * 100)}%</strong>
                    </div>
                    <input
                      type="range"
                      min={0.08}
                      max={0.9}
                      step={0.02}
                      value={selectedOverlay.scale}
                      onChange={(e) =>
                        onUpdateOverlay(selectedOverlay.id, { scale: parseFloat(e.target.value) })
                      }
                    />
                  </div>
                  <div className="field-row">
                    <div className="field-label">
                      <span>Opacity</span>
                      <strong>{Math.round(selectedOverlay.opacity * 100)}%</strong>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={selectedOverlay.opacity}
                      onChange={(e) =>
                        onUpdateOverlay(selectedOverlay.id, { opacity: parseFloat(e.target.value) })
                      }
                    />
                  </div>
                </div>
              )}

              {selectedOverlay.kind === "filter" && (
                <div className="two-col">
                  <div className="field-row">
                    <div className="field-label">
                      <span>Filter Preset</span>
                    </div>
                    <select
                      className="input"
                      value={selectedOverlay.filterPreset}
                      onChange={(e) =>
                        onUpdateOverlay(selectedOverlay.id, { filterPreset: e.target.value })
                      }
                    >
                      <option value="grain">Film Grain</option>
                      <option value="warm_glow">Warm Glow</option>
                      <option value="cool_tint">Cool Tint</option>
                      <option value="vignette_frame">Vignette Frame</option>
                      <option value="cinematic_bars">Cinematic Bars</option>
                    </select>
                  </div>
                  <div className="field-row">
                    <div className="field-label">
                      <span>Intensity</span>
                      <strong>{Math.round(selectedOverlay.intensity * 100)}%</strong>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={selectedOverlay.intensity}
                      onChange={(e) =>
                        onUpdateOverlay(selectedOverlay.id, {
                          intensity: parseFloat(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>
              )}

              <div className="two-col">
                <div className="field-row">
                  <div className="field-label">
                    <span>Start Time</span>
                    <strong>{selectedOverlay.startTime.toFixed(1)}s</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0.2, template.meta.duration - 0.2)}
                    step={0.1}
                    value={selectedOverlay.startTime}
                    onChange={(e) => {
                      const st = parseFloat(e.target.value);
                      onUpdateOverlay(selectedOverlay.id, {
                        startTime: st,
                        endTime: Math.max(st + 0.2, selectedOverlay.endTime),
                      });
                    }}
                  />
                </div>
                <div className="field-row">
                  <div className="field-label">
                    <span>End Time</span>
                    <strong>{selectedOverlay.endTime.toFixed(1)}s</strong>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={template.meta.duration}
                    step={0.1}
                    value={selectedOverlay.endTime}
                    onChange={(e) => {
                      const et = parseFloat(e.target.value);
                      onUpdateOverlay(selectedOverlay.id, {
                        endTime: Math.max(selectedOverlay.startTime + 0.2, et),
                      });
                    }}
                  />
                </div>
              </div>

              {selectedOverlay.kind !== "filter" && (
                <div className="two-col">
                  <div className="field-row">
                    <div className="field-label">
                      <span>Animation</span>
                    </div>
                    <select
                      className="input"
                      value={selectedOverlay.animation}
                      onChange={(e) =>
                        onUpdateOverlay(selectedOverlay.id, { animation: e.target.value })
                      }
                    >
                      <option value="fade">Fade</option>
                      <option value="pop">Pop Bounce</option>
                      <option value="slide_up">Slide Up</option>
                      <option value="none">None</option>
                    </select>
                  </div>
                  <div className="field-row">
                    <div className="field-label">
                      <span>Rotation</span>
                      <strong>{selectedOverlay.rotation}°</strong>
                    </div>
                    <input
                      type="range"
                      min={-45}
                      max={45}
                      step={1}
                      value={selectedOverlay.rotation}
                      onChange={(e) =>
                        onUpdateOverlay(selectedOverlay.id, {
                          rotation: parseFloat(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
