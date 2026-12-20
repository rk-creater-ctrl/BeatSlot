import { Film, Plus, Sparkles } from "lucide-react";

export default function Header({ hasProject, onReset, children }) {
  return (
    <header className="header">
      <div className="brand" onClick={onReset} title="Back to upload screen">
        <div className="brand-icon">
          <Film size={18} />
        </div>
        <div>
          <div className="brand-title">BeatSlot Pro</div>
          <div className="brand-sub">AI-Free CV Template Studio</div>
        </div>
      </div>

      {children}

      <div className="header-actions">
        {!hasProject && (
          <span className="pill pill-accent">
            <Sparkles size={11} /> 100% Offline CV
          </span>
        )}
        {hasProject && (
          <button className="btn btn-sm" onClick={onReset}>
            <Plus size={14} /> New Video
          </button>
        )}
      </div>
    </header>
  );
}
