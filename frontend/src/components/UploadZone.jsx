import { useRef, useState } from "react";
import { Clock, Play, Trash2, UploadCloud, Wand2 } from "lucide-react";
import { apiUrl } from "../api";

export default function UploadZone({
  onUploadFile,
  onTryDemo,
  recentProjects,
  onOpenProject,
  onDeleteProject,
  busy,
}) {
  const inputRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);
  const [templateName, setTemplateName] = useState("");

  const handleFiles = (files) => {
    const file = files?.[0];
    if (!file) return;
    onUploadFile(file, templateName.trim());
  };

  return (
    <div className="hero-grid">
      <div className="card">
        <h1 className="hero-title">Extract a Reusable Template from Any Video</h1>
        <p className="hero-desc">
          Upload an edit, Reel, or montage. Our offline Computer Vision &amp; audio-beat
          engine traces scene cuts, camera zoom/pan/shake, flash/glitch/wipe transitions,
          and color grading into drop-in media slots.
        </p>

        <div style={{ marginBottom: 14 }}>
          <input
            type="text"
            className="input"
            placeholder="Optional template name (e.g. Travel Beat Reel)"
            value={templateName}
            onChange={(e) => setTemplateName(e.target.value)}
            disabled={busy}
          />
        </div>

        <div
          className={`dropzone ${dragActive ? "active" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            if (!busy) handleFiles(e.dataTransfer.files);
          }}
          onClick={() => !busy && inputRef.current?.click()}
        >
          <input
            ref={inputRef}
            type="file"
            accept="video/*,.mp4,.mov,.webm,.mkv"
            style={{ display: "none" }}
            onChange={(e) => handleFiles(e.target.files)}
          />
          <div className="dropzone-icon">
            <UploadCloud size={28} />
          </div>
          <div style={{ fontWeight: 600, fontSize: "1.02rem", marginBottom: 6 }}>
            Drop your reference video here, or click to browse
          </div>
          <div style={{ color: "var(--text-muted)", fontSize: "0.84rem" }}>
            Supports MP4, MOV, WebM • Vertical 9:16, 16:9, or Square
          </div>

          <div className="feature-pills">
            <span className="pill">Scene &amp; Beat Cut Sync</span>
            <span className="pill">Zoom / Pan / Shake Trace</span>
            <span className="pill">Flash / Glitch / Fade / Slide</span>
            <span className="pill">Color &amp; Vignette Match</span>
          </div>
        </div>

        <div
          style={{
            marginTop: 18,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <span style={{ color: "var(--text-muted)", fontSize: "0.84rem" }}>
            Want to test right away without a video file?
          </span>
          <button className="btn btn-primary" onClick={onTryDemo} disabled={busy}>
            <Wand2 size={16} /> Try Sample Beat-Synced Reel
          </button>
        </div>
      </div>

      <div className="card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 14,
          }}
        >
          <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Recent Extracted Templates</h2>
          <span className="pill">{recentProjects.length}</span>
        </div>

        {recentProjects.length === 0 ? (
          <div
            style={{
              padding: "36px 14px",
              textAlign: "center",
              color: "var(--text-muted)",
              fontSize: "0.88rem",
              border: "1px dashed var(--border)",
              borderRadius: "var(--radius-sm)",
            }}
          >
            No templates extracted yet. Upload a video or launch the sample Reel!
          </div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {recentProjects.map((proj) => (
              <div
                key={proj.projectId}
                className="recent-item"
                onClick={() => onOpenProject(proj.projectId)}
              >
                {proj.thumbnailUrl ? (
                  <img
                    className="recent-thumb"
                    src={apiUrl(proj.thumbnailUrl)}
                    alt={proj.name}
                  />
                ) : (
                  <div className="recent-thumb" />
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontWeight: 600,
                      fontSize: "0.9rem",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {proj.name}
                  </div>
                  <div
                    style={{
                      color: "var(--text-muted)",
                      fontSize: "0.76rem",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      marginTop: 3,
                    }}
                  >
                    <span>{proj.slotCount} slots</span>
                    <span>•</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                      <Clock size={11} /> {Number(proj.duration).toFixed(1)}s
                    </span>
                    <span>•</span>
                    <span>{proj.aspectRatio}</span>
                  </div>
                </div>
                <button
                  className="btn btn-sm btn-ghost"
                  title="Open template"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenProject(proj.projectId);
                  }}
                >
                  <Play size={14} />
                </button>
                <button
                  className="btn btn-sm btn-ghost"
                  title="Delete template"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteProject(proj.projectId);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
