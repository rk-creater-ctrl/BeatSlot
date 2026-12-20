import { Loader2, X } from "lucide-react";

export default function AnalysisProgress({ job, onCancel }) {
  const pct = Math.max(3, Math.min(100, job?.progress || 5));

  return (
    <div className="card" style={{ maxWidth: 680, margin: "42px auto", padding: 30 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 14,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Loader2
            size={24}
            style={{ color: "var(--accent)", animation: "spin 1s linear infinite", flexShrink: 0 }}
          />
          <div>
            <h2 style={{ margin: 0, fontSize: "1.18rem" }}>
              Tracing Animations, Effects &amp; Transitions...
            </h2>
            <div style={{ color: "var(--text-muted)", fontSize: "0.86rem", marginTop: 3 }}>
              {job?.message || "Analyzing video frames"}
            </div>
          </div>
        </div>
        {onCancel && (
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={onCancel}
            title="Cancel upload & analysis"
          >
            <X size={14} /> Cancel
          </button>
        )}
      </div>

      <div className="progress-wrap" style={{ marginBottom: 10 }}>
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: "0.8rem",
          color: "var(--text-muted)",
        }}
      >
        <span>Offline Computer Vision + Audio Beat Engine</span>
        <span>{pct}%</span>
      </div>

      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
