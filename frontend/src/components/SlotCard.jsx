import { useRef, useState } from "react";
import { ImagePlus, RotateCcw, SlidersHorizontal, Sparkles } from "lucide-react";
import { apiUrl } from "../api";

const ANIMATION_OPTIONS = [
  "static",
  "zoom_in",
  "zoom_out",
  "pan_left",
  "pan_right",
  "pan_up",
  "pan_down",
  "ken_burns",
  "rotate_cw",
  "rotate_ccw",
  "shake",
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
  if (type === "zoom_in") return { ...base, startScale: 1.0, endScale: 1.18 };
  if (type === "zoom_out") return { ...base, startScale: 1.18, endScale: 1.0 };
  if (type === "pan_right") return { ...base, startScale: 1.14, endScale: 1.14, startX: 0.06, endX: -0.06 };
  if (type === "pan_left") return { ...base, startScale: 1.14, endScale: 1.14, startX: -0.06, endX: 0.06 };
  if (type === "pan_down") return { ...base, startScale: 1.14, endScale: 1.14, startY: 0.06, endY: -0.06 };
  if (type === "pan_up") return { ...base, startScale: 1.14, endScale: 1.14, startY: -0.06, endY: 0.06 };
  if (type === "ken_burns") return { ...base, startScale: 1.04, endScale: 1.2, startX: -0.04, endX: 0.04 };
  if (type === "rotate_cw") return { ...base, startScale: 1.12, endScale: 1.12, startRotation: -3, endRotation: 3 };
  if (type === "rotate_ccw") return { ...base, startScale: 1.12, endScale: 1.12, startRotation: 3, endRotation: -3 };
  if (type === "shake") return { ...base, startScale: 1.1, endScale: 1.1, shakeIntensity: 0.45 };
  return base;
}

export default function SlotCard({
  slot,
  highlighted,
  onUploadMedia,
  onClearMedia,
  onPatchSlot,
}) {
  const inputRef = useRef(null);
  const [dragOver, setDragOver] = useState(false);
  const [showTweaks, setShowTweaks] = useState(false);
  const [uploading, setUploading] = useState(false);

  const handleFile = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      await onUploadMedia(slot.id, file);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      id={`slot-card-${slot.id}`}
      className={`slot-card ${dragOver ? "drag-over" : ""} ${
        slot.replacement ? "has-replacement" : ""
      }`}
      style={
        highlighted
          ? { boxShadow: "0 0 0 2px var(--accent)" }
          : undefined
      }
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) handleFile(file);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*,video/*,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
          e.target.value = "";
        }}
      />

      <div className="slot-media-stage">
        <div className="slot-media-pane">
          <img src={apiUrl(slot.thumbnailUrl)} alt={`Reference slot ${slot.index + 1}`} />
          <span className="pane-tag">Original</span>
        </div>

        <div className="slot-media-pane">
          {slot.replacement ? (
            <>
              {slot.replacement.mediaType === "image" ? (
                <img
                  src={apiUrl(slot.replacement.url)}
                  alt={`Replacement for slot ${slot.index + 1}`}
                  onClick={() => inputRef.current?.click()}
                  style={{ cursor: "pointer" }}
                  title="Click to change photo/video"
                />
              ) : (
                <video
                  src={apiUrl(slot.replacement.url)}
                  muted
                  loop
                  autoPlay
                  playsInline
                  onClick={() => inputRef.current?.click()}
                  style={{ cursor: "pointer" }}
                  title="Click to change photo/video"
                />
              )}
              <span className="pane-tag new-tag">Replaced</span>
            </>
          ) : (
            <div
              className="slot-empty-replace"
              onClick={() => inputRef.current?.click()}
            >
              <ImagePlus size={22} />
              <div style={{ fontSize: "0.78rem", fontWeight: 600 }}>
                {uploading ? "Uploading..." : "Drop or Click"}
              </div>
              <div style={{ fontSize: "0.7rem" }}>Photo or Video</div>
            </div>
          )}
        </div>
      </div>

      <div className="slot-body">
        <div className="slot-title-row">
          <div>
            <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
              Slot #{slot.index + 1}
            </div>
            <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
              {slot.startTime.toFixed(2)}s – {slot.endTime.toFixed(2)}s ({slot.duration.toFixed(2)}s)
            </div>
          </div>

          <div style={{ display: "flex", gap: 6 }}>
            <button
              className="btn btn-sm btn-ghost"
              title="Adjust traced animation/transition"
              onClick={() => setShowTweaks((v) => !v)}
            >
              <SlidersHorizontal size={14} />
            </button>
            {slot.replacement && (
              <button
                className="btn btn-sm btn-ghost"
                title="Revert to original clip"
                onClick={() => onClearMedia(slot.id)}
              >
                <RotateCcw size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="slot-badges">
          {slot.detectedLabels.map((lbl) => (
            <span key={lbl} className="pill">
              <Sparkles size={10} /> {lbl}
            </span>
          ))}
        </div>

        {showTweaks && (
          <div className="tweak-panel">
            <div className="tweak-row">
              <span style={{ color: "var(--text-muted)" }}>Animation</span>
              <select
                className="input"
                style={{ padding: "5px 8px", fontSize: "0.78rem" }}
                value={slot.animation.type}
                onChange={(e) =>
                  onPatchSlot(slot.id, {
                    animation: buildAnimationPreset(e.target.value, slot.animation),
                  })
                }
              >
                {ANIMATION_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt.replace("_", " ")}
                  </option>
                ))}
              </select>
            </div>

            {slot.index > 0 && (
              <div className="tweak-row">
                <span style={{ color: "var(--text-muted)" }}>Trans. In</span>
                <select
                  className="input"
                  style={{ padding: "5px 8px", fontSize: "0.78rem" }}
                  value={slot.transitionIn.type}
                  onChange={(e) =>
                    onPatchSlot(slot.id, {
                      transitionIn: {
                        type: e.target.value,
                        duration: e.target.value === "cut" ? 0 : slot.transitionIn.duration || 0.25,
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
            )}

            <div className="tweak-row">
              <span style={{ color: "var(--text-muted)" }}>Beat Pulse</span>
              <input
                type="checkbox"
                checked={slot.effects.beatPulse > 0.1}
                onChange={(e) =>
                  onPatchSlot(slot.id, {
                    effects: {
                      ...slot.effects,
                      beatPulse: e.target.checked ? 0.45 : 0.0,
                    },
                  })
                }
              />
            </div>
          </div>
        )}

        <button
          className="btn btn-sm"
          style={{ marginTop: "auto", width: "100%" }}
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
        >
          <ImagePlus size={14} />{" "}
          {uploading
            ? "Uploading..."
            : slot.replacement
            ? "Change Photo / Video"
            : "Replace Photo / Video"}
        </button>
      </div>
    </div>
  );
}
