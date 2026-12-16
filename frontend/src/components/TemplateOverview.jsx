import { useState } from "react";
import { Code2, Music, Scissors, Sparkles } from "lucide-react";
import { apiUrl } from "../api";

export default function TemplateOverview({ template, onSelectSlot }) {
  const [showJson, setShowJson] = useState(false);
  const { meta, slots } = template;
  const replacedCount = slots.filter((s) => s.replacement).length;

  return (
    <div className="card" style={{ marginBottom: 22 }}>
      <div className="overview-grid">
        <div className="ref-video-box">
          <video src={apiUrl(template.sourceVideoUrl)} controls playsInline preload="metadata" />
        </div>

        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 14 }}>
          <div>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                marginBottom: 10,
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: "1.3rem" }}>{template.name}</h2>
                <div style={{ color: "var(--text-muted)", fontSize: "0.83rem", marginTop: 4 }}>
                  {meta.width}×{meta.height} ({meta.aspectRatio}) • {meta.fps} FPS •{" "}
                  {meta.duration.toFixed(2)}s • {slots.length} Media Slots ({replacedCount} replaced)
                </div>
              </div>

              <button
                className="btn btn-sm"
                onClick={() => setShowJson((v) => !v)}
              >
                <Code2 size={14} /> {showJson ? "Hide" : "View"} Traced JSON
              </button>
            </div>

            <div className="slot-badges" style={{ marginBottom: 14 }}>
              <span className="pill pill-accent">
                <Scissors size={12} /> {slots.length} Detected Cuts
              </span>
              {meta.bpm > 0 && (
                <span className="pill pill-amber">
                  <Music size={12} /> {Math.round(meta.bpm)} BPM
                  {meta.beatSynced ? " (Beat-Synced)" : ""}
                </span>
              )}
              {template.summaryTags.map((tag) => (
                <span key={tag} className="pill">
                  <Sparkles size={11} /> {tag}
                </span>
              ))}
            </div>
          </div>

          <div>
            <div
              style={{
                fontSize: "0.78rem",
                color: "var(--text-muted)",
                marginBottom: 6,
                display: "flex",
                justifyContent: "space-between",
              }}
            >
              <span>Extracted Timeline &amp; Beat Markers</span>
              <span>Amber lines = detected audio beats</span>
            </div>

            <div className="timeline-strip">
              {slots.map((slot) => {
                const widthPct = Math.max(4, (slot.duration / Math.max(0.1, meta.duration)) * 100);
                const thumbSrc = slot.replacement?.mediaType === "image"
                  ? apiUrl(slot.replacement.url)
                  : apiUrl(slot.thumbnailUrl);
                return (
                  <div
                    key={slot.id}
                    className={`timeline-seg ${slot.replacement ? "replaced" : ""}`}
                    style={{ width: `${widthPct}%` }}
                    title={`Slot ${slot.index + 1}: ${slot.startTime.toFixed(2)}s – ${slot.endTime.toFixed(2)}s (${slot.animation.type})`}
                    onClick={() => onSelectSlot?.(slot.id)}
                  >
                    <img src={thumbSrc} alt={`Slot ${slot.index + 1}`} />
                    <span className="timeline-seg-label">#{slot.index + 1}</span>
                  </div>
                );
              })}

              {meta.beats.map((b, i) => {
                const leftPct = (b / Math.max(0.1, meta.duration)) * 100;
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
          </div>
        </div>
      </div>

      {showJson && (
        <pre
          style={{
            margin: 0,
            padding: 14,
            background: "var(--bg)",
            borderRadius: "var(--radius-sm)",
            border: "1px solid var(--border)",
            fontSize: "0.76rem",
            maxHeight: 280,
            overflow: "auto",
            color: "#cbd5e1",
          }}
        >
          {JSON.stringify(template, null, 2)}
        </pre>
      )}
    </div>
  );
}
