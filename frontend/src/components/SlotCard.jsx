import { useRef, useState } from "react";
import { ImagePlus, RotateCcw, SlidersHorizontal, Sparkles } from "lucide-react";
import { apiUrl } from "../api";

export default function SlotCard({
  slot,
  selected,
  onSelect,
  onUploadMedia,
  onClearMedia,
}) {
  const inputRef = useRef(null);
  const [dragOver, setDragOver] = useState(false);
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
        selected ? "selected-slot" : ""
      } ${slot.replacement ? "has-replacement" : ""}`}
      onClick={() => onSelect?.(slot.id)}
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
                  onClick={(e) => {
                    e.stopPropagation();
                    inputRef.current?.click();
                  }}
                  title="Click to change photo/video"
                />
              ) : (
                <video
                  src={apiUrl(slot.replacement.url)}
                  muted
                  loop
                  autoPlay
                  playsInline
                  onClick={(e) => {
                    e.stopPropagation();
                    inputRef.current?.click();
                  }}
                  title="Click to change photo/video"
                />
              )}
              <span className="pane-tag new-tag">Replaced</span>
            </>
          ) : (
            <div
              className="slot-empty-replace"
              onClick={(e) => {
                e.stopPropagation();
                inputRef.current?.click();
              }}
            >
              <ImagePlus size={20} />
              <div style={{ fontSize: "0.76rem", fontWeight: 600 }}>
                {uploading ? "Uploading..." : "Drop or Click"}
              </div>
              <div style={{ fontSize: "0.68rem" }}>Photo or Video</div>
            </div>
          )}
        </div>
      </div>

      <div className="slot-body">
        <div className="slot-title-row">
          <div>
            <div style={{ fontWeight: 700, fontSize: "0.92rem" }}>
              Slot #{slot.index + 1}
            </div>
            <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
              {slot.startTime.toFixed(2)}s – {slot.endTime.toFixed(2)}s ({slot.duration.toFixed(2)}s)
            </div>
          </div>

          <div style={{ display: "flex", gap: 4 }}>
            <button
              className="btn btn-sm btn-ghost"
              title="Edit animation & effects in inspector"
              onClick={(e) => {
                e.stopPropagation();
                onSelect?.(slot.id, true);
              }}
            >
              <SlidersHorizontal size={14} />
            </button>
            {slot.replacement && (
              <button
                className="btn btn-sm btn-ghost"
                title="Revert to original clip"
                onClick={(e) => {
                  e.stopPropagation();
                  onClearMedia(slot.id);
                }}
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

        <button
          className="btn btn-sm"
          style={{ marginTop: "auto", width: "100%" }}
          onClick={(e) => {
            e.stopPropagation();
            inputRef.current?.click();
          }}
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
