import { useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  ImagePlus,
  Palette,
  Plus,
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
  selectedEffectId,
  selectedOverlayId,
  activeTab,
  onChangeTab,
  onUploadSlotMedia,
  onClearSlotMedia,
  onPatchSlot,
  onSplitSlot,
  onDuplicateSlot,
  onDeleteSlot,
  onMoveSlot,
  onSelectEffect,
  onAddEffectClip,
  onUpdateEffectClip,
  onDeleteEffectClip,
  onApplyEffectToAll,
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

  const effectClips = template.effectClips || [];
  const selectedEffect =
    effectClips.find((f) => f.id === selectedEffectId) || effectClips[0] || null;
  const selectedOverlay = (template.overlays || []).find((o) => o.id === selectedOverlayId);

  // Use Track 2 effectClip when present; fall back to slot-level animation/effects for legacy templates.
  const activeAnim = selectedEffect ? selectedEffect.animation : selectedSlot?.animation;
  const activeEff = selectedEffect ? selectedEffect.effects : selectedSlot?.effects;

  const commitAnim = (nextAnim) => {
    if (selectedEffect) {
      onUpdateEffectClip(selectedEffect.id, {
        animation: nextAnim,
        label: nextAnim.type.replace("_", " "),
      });
    } else if (selectedSlot) {
      onPatchSlot(selectedSlot.id, { animation: nextAnim });
    }
  };

  const commitEffects = (nextEff) => {
    if (selectedEffect) {
      onUpdateEffectClip(selectedEffect.id, { effects: nextEff });
    } else if (selectedSlot) {
      onPatchSlot(selectedSlot.id, { effects: nextEff });
    }
  };

  return (
    <div className="card inspector-card">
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
          <Wand2 size={13} /> Animation
        </button>
        <button
          className={`inspector-tab ${activeTab === "color" ? "active" : ""}`}
          onClick={() => onChangeTab("color")}
        >
          <Palette size={13} /> Effects
        </button>
        <button
          className={`inspector-tab ${activeTab === "overlays" ? "active" : ""}`}
          onClick={() => onChangeTab("overlays")}
        >
          <Type size={13} /> Text / FX
        </button>
      </div>

      {/* TAB 1: MEDIA CLIP (Replacing media here NEVER clears Track 2 animations/effects!) */}
      {activeTab === "media" && selectedSlot && (
        <div className="inspector-section">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <strong>Clip #{selectedSlot.index + 1}</strong>
              <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                {selectedSlot.startTime.toFixed(2)}s – {selectedSlot.endTime.toFixed(2)}s • Replacing
                media keeps Track 2 animations intact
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
              <span>Clip Duration</span>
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
                {selectedSlot.flipX ? "Flipped" : "Normal"}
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
              <Scissors size={13} /> Split Mid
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

      {/* TAB 2: INDEPENDENT ANIMATION TRACK */}
      {activeTab === "animation" && (
        <div className="inspector-section">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
              Track 2 Animation Blocks ({effectClips.length})
            </span>
            <button className="btn btn-primary btn-sm" onClick={() => onAddEffectClip("zoom_in")}>
              <Plus size={12} /> + Add Animation
            </button>
          </div>

          {effectClips.length > 0 && (
            <div style={{ display: "flex", gap: 5, flexWrap: "wrap", maxHeight: 74, overflowY: "auto" }}>
              {effectClips.map((fx, idx) => (
                <button
                  key={fx.id}
                  className={`preset-chip ${selectedEffect?.id === fx.id ? "active" : ""}`}
                  style={{ padding: "4px 8px" }}
                  onClick={() => onSelectEffect(fx.id)}
                >
                  #{idx + 1} {fx.animation.type.replace("_", " ")} ({fx.startTime.toFixed(1)}s)
                </button>
              ))}
            </div>
          )}

          {activeAnim ? (
            <>
              <div className="preset-grid">
                {ANIMATION_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    className={`preset-chip ${activeAnim.type === p.id ? "active" : ""}`}
                    onClick={() => commitAnim(buildAnimationPreset(p.id, activeAnim))}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {selectedEffect && (
                <div className="two-col">
                  <div className="field-row">
                    <div className="field-label">
                      <span>Start Time</span>
                      <strong>{selectedEffect.startTime.toFixed(2)}s</strong>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0.2, template.meta.duration - 0.2)}
                      step={0.05}
                      value={selectedEffect.startTime}
                      onChange={(e) => {
                        const st = parseFloat(e.target.value);
                        onUpdateEffectClip(selectedEffect.id, {
                          startTime: st,
                          endTime: Math.max(st + 0.2, selectedEffect.endTime),
                        });
                      }}
                    />
                  </div>
                  <div className="field-row">
                    <div className="field-label">
                      <span>End Time</span>
                      <strong>{selectedEffect.endTime.toFixed(2)}s</strong>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={template.meta.duration}
                      step={0.05}
                      value={selectedEffect.endTime}
                      onChange={(e) => {
                        const et = parseFloat(e.target.value);
                        onUpdateEffectClip(selectedEffect.id, {
                          endTime: Math.max(selectedEffect.startTime + 0.2, et),
                        });
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="two-col">
                <div className="field-row">
                  <div className="field-label">
                    <span>Start Scale</span>
                    <strong>{activeAnim.startScale.toFixed(2)}x</strong>
                  </div>
                  <input
                    type="range"
                    min={0.85}
                    max={1.6}
                    step={0.02}
                    value={activeAnim.startScale}
                    onChange={(e) =>
                      commitAnim({ ...activeAnim, startScale: parseFloat(e.target.value) })
                    }
                  />
                </div>
                <div className="field-row">
                  <div className="field-label">
                    <span>End Scale</span>
                    <strong>{activeAnim.endScale.toFixed(2)}x</strong>
                  </div>
                  <input
                    type="range"
                    min={0.85}
                    max={1.6}
                    step={0.02}
                    value={activeAnim.endScale}
                    onChange={(e) =>
                      commitAnim({ ...activeAnim, endScale: parseFloat(e.target.value) })
                    }
                  />
                </div>
              </div>

              <div className="two-col">
                <div className="field-row">
                  <div className="field-label">
                    <span>End Pan X</span>
                    <strong>{Math.round(activeAnim.endX * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min={-0.2}
                    max={0.2}
                    step={0.01}
                    value={activeAnim.endX}
                    onChange={(e) =>
                      commitAnim({
                        ...activeAnim,
                        startX: -parseFloat(e.target.value),
                        endX: parseFloat(e.target.value),
                      })
                    }
                  />
                </div>
                <div className="field-row">
                  <div className="field-label">
                    <span>End Pan Y</span>
                    <strong>{Math.round(activeAnim.endY * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min={-0.2}
                    max={0.2}
                    step={0.01}
                    value={activeAnim.endY}
                    onChange={(e) =>
                      commitAnim({
                        ...activeAnim,
                        startY: -parseFloat(e.target.value),
                        endY: parseFloat(e.target.value),
                      })
                    }
                  />
                </div>
              </div>

              <div className="two-col">
                <div className="field-row">
                  <div className="field-label">
                    <span>Rotation</span>
                    <strong>{activeAnim.endRotation.toFixed(1)}°</strong>
                  </div>
                  <input
                    type="range"
                    min={-20}
                    max={20}
                    step={0.5}
                    value={activeAnim.endRotation}
                    onChange={(e) =>
                      commitAnim({
                        ...activeAnim,
                        startRotation: -parseFloat(e.target.value),
                        endRotation: parseFloat(e.target.value),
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
                    value={activeAnim.easing}
                    onChange={(e) => commitAnim({ ...activeAnim, easing: e.target.value })}
                  >
                    <option value="ease_in_out">Ease In-Out</option>
                    <option value="ease_out">Snap / Ease Out</option>
                    <option value="linear">Linear</option>
                  </select>
                </div>
              </div>

              <div className="field-row">
                <div className="field-label">
                  <span>Camera Shake</span>
                  <strong>{Math.round(activeAnim.shakeIntensity * 100)}%</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.9}
                  step={0.05}
                  value={activeAnim.shakeIntensity}
                  onChange={(e) =>
                    commitAnim({ ...activeAnim, shakeIntensity: parseFloat(e.target.value) })
                  }
                />
              </div>

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  className="btn btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => onApplyEffectToAll(selectedEffect?.id)}
                >
                  <Sparkles size={13} /> Apply to All
                </button>
                {selectedEffect && (
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={() => onDeleteEffectClip(selectedEffect.id)}
                  >
                    <Trash2 size={13} /> Remove Block
                  </button>
                )}
              </div>
            </>
          ) : (
            <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
              No animation block selected. Click <strong>+ Add Animation</strong> above!
            </div>
          )}
        </div>
      )}

      {/* TAB 3: INDEPENDENT EFFECTS & COLOR GRADING */}
      {activeTab === "color" && (
        <div className="inspector-section">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
              {selectedEffect
                ? `Effect Block (${selectedEffect.startTime.toFixed(1)}s–${selectedEffect.endTime.toFixed(1)}s)`
                : "Slot Color & Effects"}
            </span>
            <button className="btn btn-primary btn-sm" onClick={() => onAddEffectClip("effect")}>
              <Plus size={12} /> + Add Effect Block
            </button>
          </div>

          {activeEff ? (
            <>
              <div className="field-row">
                <div className="field-label">
                  <span>Brightness</span>
                  <strong>{activeEff.colorGrade.brightness.toFixed(2)}</strong>
                </div>
                <input
                  type="range"
                  min={-0.35}
                  max={0.35}
                  step={0.02}
                  value={activeEff.colorGrade.brightness}
                  onChange={(e) =>
                    commitEffects({
                      ...activeEff,
                      colorGrade: { ...activeEff.colorGrade, brightness: parseFloat(e.target.value) },
                    })
                  }
                />
              </div>

              <div className="field-row">
                <div className="field-label">
                  <span>Contrast</span>
                  <strong>{activeEff.colorGrade.contrast.toFixed(2)}x</strong>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={1.6}
                  step={0.03}
                  value={activeEff.colorGrade.contrast}
                  onChange={(e) =>
                    commitEffects({
                      ...activeEff,
                      colorGrade: { ...activeEff.colorGrade, contrast: parseFloat(e.target.value) },
                    })
                  }
                />
              </div>

              <div className="field-row">
                <div className="field-label">
                  <span>Saturation</span>
                  <strong>{activeEff.colorGrade.saturation.toFixed(2)}x</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.8}
                  step={0.05}
                  value={activeEff.colorGrade.saturation}
                  onChange={(e) =>
                    commitEffects({
                      ...activeEff,
                      colorGrade: { ...activeEff.colorGrade, saturation: parseFloat(e.target.value) },
                    })
                  }
                />
              </div>

              <div className="field-row">
                <div className="field-label">
                  <span>Warmth (Cool ↔ Warm)</span>
                  <strong>{activeEff.colorGrade.warmth.toFixed(2)}</strong>
                </div>
                <input
                  type="range"
                  min={-0.6}
                  max={0.6}
                  step={0.03}
                  value={activeEff.colorGrade.warmth}
                  onChange={(e) =>
                    commitEffects({
                      ...activeEff,
                      colorGrade: { ...activeEff.colorGrade, warmth: parseFloat(e.target.value) },
                    })
                  }
                />
              </div>

              <div className="two-col">
                <div className="field-row">
                  <div className="field-label">
                    <span>Vignette</span>
                    <strong>{Math.round(activeEff.colorGrade.vignette * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={activeEff.colorGrade.vignette}
                    onChange={(e) =>
                      commitEffects({
                        ...activeEff,
                        colorGrade: { ...activeEff.colorGrade, vignette: parseFloat(e.target.value) },
                      })
                    }
                  />
                </div>
                <div className="field-row">
                  <div className="field-label">
                    <span>Beat Pulse</span>
                    <strong>{Math.round(activeEff.beatPulse * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={activeEff.beatPulse}
                    onChange={(e) =>
                      commitEffects({ ...activeEff, beatPulse: parseFloat(e.target.value) })
                    }
                  />
                </div>
              </div>

              <div className="two-col">
                <div className="field-row">
                  <div className="field-label">
                    <span>Glitch RGB</span>
                    <strong>{Math.round(activeEff.glitchIntensity * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={activeEff.glitchIntensity}
                    onChange={(e) =>
                      commitEffects({ ...activeEff, glitchIntensity: parseFloat(e.target.value) })
                    }
                  />
                </div>
                <div className="field-row">
                  <div className="field-label">
                    <span>Letterbox</span>
                    <strong>{Math.round(activeEff.letterboxRatio * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.28}
                    step={0.02}
                    value={activeEff.letterboxRatio}
                    onChange={(e) =>
                      commitEffects({ ...activeEff, letterboxRatio: parseFloat(e.target.value) })
                    }
                  />
                </div>
              </div>
            </>
          ) : (
            <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
              Click <strong>+ Add Effect Block</strong> above to add color grading, beat pulse, or glitch!
            </div>
          )}
        </div>
      )}

      {/* TAB 4: TEXT, STICKERS & FILTER OVERLAYS */}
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
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", padding: "10px 0" }}>
              No text or overlays yet. Click <strong>+ Text</strong> above to add and edit captions!
            </div>
          ) : (
            <div style={{ display: "grid", gap: 5, maxHeight: 110, overflowY: "auto" }}>
              {template.overlays.map((ov) => (
                <div
                  key={ov.id}
                  onClick={() => onSelectOverlay(ov.id)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "5px 8px",
                    borderRadius: 7,
                    background: ov.id === selectedOverlayId ? "rgba(99,102,241,0.22)" : "var(--bg)",
                    border: `1px solid ${
                      ov.id === selectedOverlayId ? "var(--accent)" : "var(--border)"
                    }`,
                    cursor: "pointer",
                    fontSize: "0.76rem",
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
                gap: 9,
              }}
            >
              {selectedOverlay.kind === "text" && (
                <>
                  <div className="field-row">
                    <div className="field-label">
                      <span>Edit Text (or double-click on video)</span>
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
