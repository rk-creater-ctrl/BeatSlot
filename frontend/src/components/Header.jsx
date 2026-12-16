import { Film, Plus, Sparkles } from "lucide-react";

export default function Header({ hasProject, onReset }) {
  return (
    <header className="header">
      <div className="brand" onClick={onReset} title="Back to upload screen">
        <div className="brand-icon">
          <Film size={20} />
        </div>
        <div>
          <div className="brand-title">BeatSlot Studio</div>
          <div className="brand-sub">
            100% Offline CV Video Template Extractor &amp; Slot Replacer
          </div>
        </div>
      </div>

      <div className="header-actions">
        <span className="pill pill-accent">
          <Sparkles size={12} /> No API Key Required
        </span>
        {hasProject && (
          <button className="btn btn-sm" onClick={onReset}>
            <Plus size={15} /> New Video
          </button>
        )}
      </div>
    </header>
  );
}
