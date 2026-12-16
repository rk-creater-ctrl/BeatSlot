import { useEffect, useRef, useState } from "react";
import { Images, X } from "lucide-react";
import {
  analyzeVideo,
  clearSlotMedia,
  createDemoProject,
  deleteProject,
  getProject,
  listProjects,
  patchSlot,
  startRender,
  uploadBulkSlotMedia,
  uploadCustomAudio,
  uploadSlotMedia,
} from "./api";
import AnalysisProgress from "./components/AnalysisProgress";
import ExportPanel from "./components/ExportPanel";
import Header from "./components/Header";
import LivePreviewModal from "./components/LivePreviewModal";
import SlotCard from "./components/SlotCard";
import TemplateOverview from "./components/TemplateOverview";
import UploadZone from "./components/UploadZone";

export default function App() {
  const bulkInputRef = useRef(null);

  const [recentProjects, setRecentProjects] = useState([]);
  const [template, setTemplate] = useState(null);
  const [analysisJob, setAnalysisJob] = useState(null);
  const [renderJob, setRenderJob] = useState(null);
  const [exportedUrl, setExportedUrl] = useState(null);
  const [highlightedSlot, setHighlightedSlot] = useState(null);
  const [showPreview, setShowPreview] = useState(false);

  const [audioMode, setAudioMode] = useState("reference");
  const [customAudio, setCustomAudio] = useState(null);
  const [resolutionWidth, setResolutionWidth] = useState(1080);
  const [error, setError] = useState(null);

  const refreshRecent = async () => {
    try {
      const items = await listProjects();
      setRecentProjects(items);
    } catch {
      // ignore initial offline error
    }
  };

  useEffect(() => {
    refreshRecent();
  }, []);

  const openTemplate = (tpl) => {
    setTemplate(tpl);
    setAudioMode(tpl.meta.hasAudio ? "reference" : "mute");
    setCustomAudio(null);
    setExportedUrl(null);
    setRenderJob(null);
    setError(null);
  };

  const handleAnalyzeUpload = async (file, name) => {
    setError(null);
    setAnalysisJob({ status: "running", progress: 2, message: "Starting upload..." });
    try {
      const done = await analyzeVideo(file, name, (evt) => setAnalysisJob(evt));
      setAnalysisJob(null);
      if (done.template) {
        openTemplate(done.template);
        refreshRecent();
      }
    } catch (err) {
      setAnalysisJob(null);
      setError(err.message || "Failed to analyze video");
    }
  };

  const handleTryDemo = async () => {
    setError(null);
    setAnalysisJob({ status: "running", progress: 2, message: "Preparing sample Reel..." });
    try {
      const done = await createDemoProject((evt) => setAnalysisJob(evt));
      setAnalysisJob(null);
      if (done.template) {
        openTemplate(done.template);
        refreshRecent();
      }
    } catch (err) {
      setAnalysisJob(null);
      setError(err.message || "Failed to create sample demo");
    }
  };

  const handleOpenRecent = async (projectId) => {
    setError(null);
    try {
      const tpl = await getProject(projectId);
      openTemplate(tpl);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteRecent = async (projectId) => {
    try {
      await deleteProject(projectId);
      refreshRecent();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUploadSlotMedia = async (slotId, file) => {
    setError(null);
    try {
      const updated = await uploadSlotMedia(template.projectId, slotId, file);
      setTemplate(updated);
      setExportedUrl(null);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleBulkUpload = async (files) => {
    if (!files?.length || !template) return;
    setError(null);
    try {
      const updated = await uploadBulkSlotMedia(template.projectId, Array.from(files));
      setTemplate(updated);
      setExportedUrl(null);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleClearSlot = async (slotId) => {
    setError(null);
    try {
      const updated = await clearSlotMedia(template.projectId, slotId);
      setTemplate(updated);
      setExportedUrl(null);
    } catch (err) {
      setError(err.message);
    }
  };

  const handlePatchSlot = async (slotId, patch) => {
    setError(null);
    try {
      const updated = await patchSlot(template.projectId, slotId, patch);
      setTemplate(updated);
      setExportedUrl(null);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCustomAudio = async (file) => {
    setError(null);
    try {
      const res = await uploadCustomAudio(template.projectId, file);
      setCustomAudio({ filename: res.filename, label: file.name });
      setAudioMode("custom");
      setExportedUrl(null);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleExportMp4 = async () => {
    if (!template) return;
    setError(null);
    setExportedUrl(null);
    setRenderJob({ status: "running", progress: 2, message: "Starting MP4 export..." });
    try {
      const done = await startRender(
        template.projectId,
        {
          audioMode,
          customAudioFilename: customAudio?.filename || null,
          maxWidth: resolutionWidth,
        },
        (evt) => setRenderJob(evt)
      );
      setRenderJob(null);
      setExportedUrl(`${done.downloadUrl}?t=${Date.now()}`);
    } catch (err) {
      setRenderJob(null);
      setError(err.message || "Export failed");
    }
  };

  const handleSelectSlotFromTimeline = (slotId) => {
    setHighlightedSlot(slotId);
    const el = document.getElementById(`slot-card-${slotId}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => setHighlightedSlot(null), 1600);
  };

  return (
    <div className="app-shell">
      <Header
        hasProject={Boolean(template)}
        onReset={() => {
          setTemplate(null);
          setAnalysisJob(null);
          setRenderJob(null);
          setExportedUrl(null);
          setError(null);
          refreshRecent();
        }}
      />

      {error && (
        <div className="error-banner">
          <span>{error}</span>
          <button className="btn btn-sm btn-ghost" onClick={() => setError(null)}>
            <X size={16} />
          </button>
        </div>
      )}

      {analysisJob && <AnalysisProgress job={analysisJob} />}

      {!analysisJob && !template && (
        <UploadZone
          onUploadFile={handleAnalyzeUpload}
          onTryDemo={handleTryDemo}
          recentProjects={recentProjects}
          onOpenProject={handleOpenRecent}
          onDeleteProject={handleDeleteRecent}
          busy={Boolean(analysisJob)}
        />
      )}

      {!analysisJob && template && (
        <>
          <TemplateOverview
            template={template}
            onSelectSlot={handleSelectSlotFromTimeline}
          />

          <div className="slots-header">
            <div>
              <h2 style={{ margin: 0, fontSize: "1.15rem" }}>
                Media Slots ({template.slots.length})
              </h2>
              <div style={{ color: "var(--text-muted)", fontSize: "0.84rem" }}>
                Drop your own photos or videos into any slot — animations, effects &amp;
                transitions are preserved automatically.
              </div>
            </div>

            <div>
              <input
                ref={bulkInputRef}
                type="file"
                multiple
                accept="image/*,video/*,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm"
                style={{ display: "none" }}
                onChange={(e) => {
                  handleBulkUpload(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                className="btn"
                onClick={() => bulkInputRef.current?.click()}
              >
                <Images size={16} /> Bulk Fill All Slots
              </button>
            </div>
          </div>

          <div className="slots-grid">
            {template.slots.map((slot) => (
              <SlotCard
                key={slot.id}
                slot={slot}
                highlighted={highlightedSlot === slot.id}
                onUploadMedia={handleUploadSlotMedia}
                onClearMedia={handleClearSlot}
                onPatchSlot={handlePatchSlot}
              />
            ))}
          </div>

          <ExportPanel
            template={template}
            audioMode={audioMode}
            onChangeAudioMode={setAudioMode}
            customAudioName={customAudio?.label}
            onUploadCustomAudio={handleCustomAudio}
            resolutionWidth={resolutionWidth}
            onChangeResolutionWidth={setResolutionWidth}
            onOpenPreview={() => setShowPreview(true)}
            onExportMp4={handleExportMp4}
            renderJob={renderJob}
            exportedUrl={exportedUrl}
          />

          {showPreview && (
            <LivePreviewModal
              template={template}
              audioMode={audioMode}
              onClose={() => setShowPreview(false)}
            />
          )}
        </>
      )}
    </div>
  );
}
