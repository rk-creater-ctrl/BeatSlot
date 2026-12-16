import { useRef } from "react";
import { Download, Eye, Film, Loader2, Music } from "lucide-react";
import { apiUrl } from "../api";

export default function ExportPanel({
  template,
  audioMode,
  onChangeAudioMode,
  customAudioName,
  onUploadCustomAudio,
  resolutionWidth,
  onChangeResolutionWidth,
  onOpenPreview,
  onExportMp4,
  renderJob,
  exportedUrl,
}) {
  const audioInputRef = useRef(null);
  const rendering = renderJob && (renderJob.status === "queued" || renderJob.status === "running");

  return (
    <>
      <div className="export-dock">
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <button className="btn" onClick={onOpenPreview}>
            <Eye size={16} /> Live Preview
          </button>

          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Music size={15} style={{ color: "var(--text-muted)" }} />
            <select
              className="input"
              style={{ width: "auto", padding: "7px 10px", fontSize: "0.82rem" }}
              value={audioMode}
              onChange={(e) => {
                const val = e.target.value;
                if (val === "custom" && !customAudioName) {
                  audioInputRef.current?.click();
                } else {
                  onChangeAudioMode(val);
                }
              }}
            >
              <option value="reference" disabled={!template.meta.hasAudio}>
                {template.meta.hasAudio ? "Keep Original Audio" : "No Original Audio"}
              </option>
              <option value="custom">
                {customAudioName ? `Custom: ${customAudioName}` : "Upload Custom Audio..."}
              </option>
              <option value="mute">Mute Audio</option>
            </select>
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.aac"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onUploadCustomAudio(f);
                e.target.value = "";
              }}
            />
          </div>

          <select
            className="input"
            style={{ width: "auto", padding: "7px 10px", fontSize: "0.82rem" }}
            value={resolutionWidth}
            onChange={(e) => onChangeResolutionWidth(Number(e.target.value))}
          >
            <option value={720}>720p (Fast)</option>
            <option value={1080}>1080p (HD)</option>
          </select>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {rendering ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 230 }}>
              <Loader2 size={18} style={{ animation: "spin 1s linear infinite", color: "var(--accent)" }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: "0.78rem", marginBottom: 4 }}>
                  {renderJob.message || "Rendering MP4..."} ({renderJob.progress}%)
                </div>
                <div className="progress-wrap" style={{ height: 6 }}>
                  <div className="progress-fill" style={{ width: `${renderJob.progress}%` }} />
                </div>
              </div>
            </div>
          ) : (
            <button className="btn btn-primary" onClick={onExportMp4}>
              <Film size={16} /> Export Final MP4
            </button>
          )}

          {exportedUrl && !rendering && (
            <a className="btn btn-success" href={apiUrl(exportedUrl)} download>
              <Download size={16} /> Download MP4
            </a>
          )}
        </div>
      </div>

      {exportedUrl && !rendering && (
        <div className="card" style={{ marginTop: 22 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              marginBottom: 12,
              flexWrap: "wrap",
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: "1.08rem" }}>Exported Remake Ready</h3>
              <div style={{ color: "var(--text-muted)", fontSize: "0.83rem" }}>
                Rendered with all traced animations, transitions, color grading &amp; synced audio
              </div>
            </div>
            <a className="btn btn-success" href={apiUrl(exportedUrl)} download>
              <Download size={16} /> Download MP4
            </a>
          </div>
          <div className="ref-video-box" style={{ maxHeight: 420 }}>
            <video src={apiUrl(exportedUrl)} controls playsInline />
          </div>
        </div>
      )}
    </>
  );
}
