import { useRef } from "react";
import { Download, Film, Loader2, Music, X } from "lucide-react";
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
  onCancelExport,
  renderJob,
  exportedUrl,
  exportedQuality,
  onCloseExported,
}) {
  const audioInputRef = useRef(null);
  const rendering = renderJob && (renderJob.status === "queued" || renderJob.status === "running");

  return (
    <>
      <div className="cc-header-export">
        <div className="quality-group" title="Export video quality">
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
        <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
          {qualityDimensionsLabel(template.meta, quality)}
        </span>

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

        {template.meta.hasAudio && (
          <a
            className="btn btn-sm"
            href={getSongDownloadUrl(template.projectId, "mp3")}
            download
            title="Download extracted audio song as MP3"
          >
            <Music size={13} /> Song MP3
          </a>
        )}

        {rendering ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 230 }}>
            <Loader2
              size={15}
              style={{ animation: "spin 1s linear infinite", color: "var(--accent)", flexShrink: 0 }}
            />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: "0.72rem", marginBottom: 2 }}>
                {renderJob.progress}% • {renderJob.message || quality}
              </div>
              <div className="progress-wrap" style={{ height: 4 }}>
                <div className="progress-fill" style={{ width: `${renderJob.progress}%` }} />
              </div>
            </div>
            {onCancelExport && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={onCancelExport}
                title="Cancel video export"
                style={{ padding: "4px 8px" }}
              >
                <X size={13} /> Cancel
              </button>
            )}
          </div>
        ) : (
          <button className="btn btn-primary btn-sm" onClick={onExportMp4}>
            <Film size={13} /> Export {quality}
          </button>
        )}

        {exportedUrl && !rendering && (
          <a className="btn btn-success btn-sm" href={apiUrl(exportedUrl)} download>
            <Download size={13} /> Download {exportedQuality || quality}
          </a>
        )}
      </div>

      {exportedUrl && !rendering && (
        <div className="modal-backdrop" onClick={onCloseExported}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                marginBottom: 12,
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: "1.05rem" }}>
                  Exported {exportedQuality || quality} MP4 Ready
                </h3>
                <div style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>
                  {qualityDimensionsLabel(template.meta, exportedQuality || quality)} • All animations,
                  overlays &amp; audio baked in
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {template.meta.hasAudio && (
                  <a
                    className="btn btn-sm"
                    href={getSongDownloadUrl(template.projectId, "mp3")}
                    download
                  >
                    <Music size={13} /> Song MP3
                  </a>
                )}
                <a className="btn btn-success btn-sm" href={apiUrl(exportedUrl)} download>
                  <Download size={14} /> Download MP4
                </a>
                <button className="btn btn-sm" onClick={onCloseExported}>
                  Close
                </button>
              </div>
            </div>
            <div className="ref-video-box" style={{ maxHeight: 420 }}>
              <video src={apiUrl(exportedUrl)} controls playsInline autoPlay />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
