import { useRef } from "react";
import { Download, Film, Loader2, Music } from "lucide-react";
import { apiUrl, getSongDownloadUrl } from "../api";

const QUALITIES = ["360p", "480p", "720p", "1080p"];

function qualityDimensionsLabel(meta, q) {
  const shortTarget = parseInt(q, 10);
  if (meta.width <= meta.height) {
    const h = Math.round((meta.height * shortTarget) / Math.max(1, meta.width) / 2) * 2;
    return `${shortTarget}×${h}`;
  }
  const w = Math.round((meta.width * shortTarget) / Math.max(1, meta.height) / 2) * 2;
  return `${w}×${shortTarget}`;
}

export default function ExportPanel({
  template,
  audioMode,
  onChangeAudioMode,
  customAudioName,
  onUploadCustomAudio,
  quality,
  onChangeQuality,
  onExportMp4,
  renderJob,
  exportedUrl,
  exportedQuality,
}) {
  const audioInputRef = useRef(null);
  const rendering = renderJob && (renderJob.status === "queued" || renderJob.status === "running");

  return (
    <>
      <div className="export-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div className="quality-group" title="Select export video quality">
            {QUALITIES.map((q) => (
              <button
                key={q}
                className={`quality-btn ${quality === q ? "active" : ""}`}
                onClick={() => onChangeQuality(q)}
              >
                {q}
              </button>
            ))}
          </div>
          <span style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
            {qualityDimensionsLabel(template.meta, quality)}
          </span>

          <div style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <Music size={14} style={{ color: "var(--text-muted)" }} />
            <select
              className="input"
              style={{ width: "auto", padding: "5px 9px", fontSize: "0.78rem" }}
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
                {template.meta.hasAudio ? "Keep Original Song" : "No Original Song"}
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

          {template.meta.hasAudio && (
            <a
              className="btn btn-sm"
              href={getSongDownloadUrl(template.projectId, "mp3")}
              download
              title="Download extracted audio song as MP3"
            >
              <Music size={13} /> Download Song (MP3)
            </a>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {rendering ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 210 }}>
              <Loader2
                size={16}
                style={{ animation: "spin 1s linear infinite", color: "var(--accent)" }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: "0.74rem", marginBottom: 3 }}>
                  {renderJob.message || `Rendering ${quality}...`} ({renderJob.progress}%)
                </div>
                <div className="progress-wrap" style={{ height: 5 }}>
                  <div className="progress-fill" style={{ width: `${renderJob.progress}%` }} />
                </div>
              </div>
            </div>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={onExportMp4}>
              <Film size={14} /> Export {quality} MP4
            </button>
          )}

          {exportedUrl && !rendering && (
            <a className="btn btn-success btn-sm" href={apiUrl(exportedUrl)} download>
              <Download size={14} /> Download {exportedQuality || quality} MP4
            </a>
          )}
        </div>
      </div>

      {exportedUrl && !rendering && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              marginBottom: 10,
              flexWrap: "wrap",
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: "1rem" }}>
                Exported {exportedQuality || quality} Video Ready
              </h3>
              <div style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>
                Rendered with independent animations, overlays, transitions &amp; synced audio
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <a className="btn btn-success btn-sm" href={apiUrl(exportedUrl)} download>
                <Download size={14} /> Download {exportedQuality || quality} MP4
              </a>
            </div>
          </div>
          <div className="ref-video-box" style={{ maxHeight: 340 }}>
            <video src={apiUrl(exportedUrl)} controls playsInline />
          </div>
        </div>
      )}
    </>
  );
}
