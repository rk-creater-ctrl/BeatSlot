import { apiUrl } from "../api";

export default function EditorTimeline({
  template,
  currentTime,
  selectedSlotId,
  selectedOverlayId,
  onSelectSlot,
  onSelectOverlay,
  onSeek,
}) {
  const { meta, slots, overlays } = template;
  const totalDur = Math.max(0.1, meta.duration);
  const playheadPct = Math.max(0, Math.min(100, (currentTime / totalDur) * 100));

  return (
    <div className="timeline-box">
      <div>
        <div
          className="timeline-track-label"
          style={{ display: "flex", justifyContent: "space-between" }}
        >
          <span>Video &amp; Photo Slots ({slots.length})</span>
          <span style={{ color: "#fcd34d" }}>
            {meta.bpm > 0 ? `${Math.round(meta.bpm)} BPM Beat Markers` : "Timeline"}
          </span>
        </div>

        <div className="timeline-strip">
          {slots.map((slot) => {
            const widthPct = Math.max(4, (slot.duration / totalDur) * 100);
            const thumbSrc =
              slot.replacement?.mediaType === "image"
                ? apiUrl(slot.replacement.url)
                : apiUrl(slot.thumbnailUrl);
            const isSelected = slot.id === selectedSlotId;
            return (
              <div
                key={slot.id}
                className={`timeline-seg ${slot.replacement ? "replaced" : ""} ${
                  isSelected ? "selected" : ""
                }`}
                style={{ width: `${widthPct}%` }}
                title={`Slot #${slot.index + 1} • ${slot.duration.toFixed(2)}s • ${slot.animation.type}`}
                onClick={() => {
                  onSelectSlot(slot.id);
                  onSeek(slot.startTime);
                }}
              >
                <img src={thumbSrc} alt={`Slot ${slot.index + 1}`} />
                <span className="timeline-seg-label">#{slot.index + 1}</span>
                {slot.animation.type !== "static" && (
                  <span className="timeline-seg-anim">
                    {slot.animation.type.replace("_", " ")}
                  </span>
                )}
              </div>
            );
          })}

          {meta.beats.map((b, i) => {
            const leftPct = (b / totalDur) * 100;
            if (leftPct < 0 || leftPct > 100) return null;
            return <div key={`${b}-${i}`} className="beat-tick" style={{ left: `${leftPct}%` }} />;
          })}

          <div className="playhead-line" style={{ left: `${playheadPct}%` }} />
        </div>
      </div>

      <div>
        <div className="timeline-track-label">
          Overlays Track ({overlays?.length || 0})
        </div>
        <div className="overlay-track">
          {(overlays || []).map((ov) => {
            const left = Math.max(0, (ov.startTime / totalDur) * 100);
            const width = Math.max(4, ((ov.endTime - ov.startTime) / totalDur) * 100);
            const label =
              ov.kind === "text"
                ? `T: ${ov.text || "Text"}`
                : ov.kind === "image"
                ? `Sticker: ${ov.filename || "Image"}`
                : `FX: ${ov.filterPreset.replace("_", " ")}`;
            return (
              <div
                key={ov.id}
                className={`overlay-bar ${ov.id === selectedOverlayId ? "selected" : ""}`}
                style={{ left: `${left}%`, width: `${Math.min(100 - left, width)}%` }}
                onClick={() => {
                  onSelectOverlay(ov.id);
                  onSeek(ov.startTime);
                }}
                title={label}
              >
                {label}
              </div>
            );
          })}
          <div className="playhead-line" style={{ left: `${playheadPct}%` }} />
        </div>
      </div>
    </div>
  );
}
