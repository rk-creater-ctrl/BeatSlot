import { useEffect, useRef, useState } from "react";
import { Images, X } from "lucide-react";
import {
  analyzeVideo,
  applySlotToAll,
  clearSlotMedia,
  createDemoProject,
  deleteProject,
  deleteSlot,
  duplicateSlot,
  getProject,
  listProjects,
  patchSlot,
  reorderSlots,
  saveOverlays,
  splitSlot,
  startRender,
  uploadBulkSlotMedia,
  uploadCustomAudio,
  uploadOverlayImage,
  uploadSlotMedia,
} from "./api";
import AnalysisProgress from "./components/AnalysisProgress";
import EditorCanvasPlayer from "./components/EditorCanvasPlayer";
import EditorTimeline from "./components/EditorTimeline";
import ExportPanel from "./components/ExportPanel";
import Header from "./components/Header";
import InspectorPanel from "./components/InspectorPanel";
import SlotCard from "./components/SlotCard";
import UploadZone from "./components/UploadZone";

export default function App() {
  const bulkInputRef = useRef(null);
  const overlaySaveTimerRef = useRef(null);

  const [recentProjects, setRecentProjects] = useState([]);
  const [template, setTemplate] = useState(null);
  const [analysisJob, setAnalysisJob] = useState(null);
  const [renderJob, setRenderJob] = useState(null);
  const [exportedUrl, setExportedUrl] = useState(null);
  const [exportedQuality, setExportedQuality] = useState("1080p");

  const [currentTime, setCurrentTime] = useState(0);
  const [selectedSlotId, setSelectedSlotId] = useState(null);
  const [selectedOverlayId, setSelectedOverlayId] = useState(null);
  const [inspectorTab, setInspectorTab] = useState("media");

  const [audioMode, setAudioMode] = useState("reference");
  const [customAudio, setCustomAudio] = useState(null);
  const [quality, setQuality] = useState("1080p");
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
    setSelectedSlotId(tpl.slots?.[0]?.id || null);
    setSelectedOverlayId(tpl.overlays?.[0]?.id || null);
    setInspectorTab("media");
    setCurrentTime(0);
    setAudioMode(tpl.meta.hasAudio ? "reference" : "mute");
    setCustomAudio(null);
    setExportedUrl(null);
    setRenderJob(null);
    setError(null);
  };

  const persistOverlaysDebounced = (projectId, nextOverlays) => {
    if (overlaySaveTimerRef.current) clearTimeout(overlaySaveTimerRef.current);
    overlaySaveTimerRef.current = setTimeout(async () => {
      try {
        await saveOverlays(projectId, nextOverlays);
      } catch (err) {
        setError(err.message);
      }
    }, 300);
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

  const applyTemplateUpdate = (updated) => {
    setTemplate(updated);
    setExportedUrl(null);
    if (selectedSlotId && !updated.slots.some((s) => s.id === selectedSlotId)) {
      setSelectedSlotId(updated.slots[0]?.id || null);
    }
  };

  const handleUploadSlotMedia = async (slotId, file) => {
    setError(null);
    try {
      const updated = await uploadSlotMedia(template.projectId, slotId, file);
      applyTemplateUpdate(updated);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleBulkUpload = async (files) => {
    if (!files?.length || !template) return;
    setError(null);
    try {
      const updated = await uploadBulkSlotMedia(template.projectId, Array.from(files));
      applyTemplateUpdate(updated);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleClearSlot = async (slotId) => {
    setError(null);
    try {
      applyTemplateUpdate(await clearSlotMedia(template.projectId, slotId));
    } catch (err) {
      setError(err.message);
    }
  };

  const handlePatchSlot = async (slotId, patch) => {
    setError(null);
    try {
      applyTemplateUpdate(await patchSlot(template.projectId, slotId, patch));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleApplyToAll = async (slotId) => {
    setError(null);
    try {
      applyTemplateUpdate(await applySlotToAll(template.projectId, slotId));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSplitSlot = async (slotId) => {
    setError(null);
    try {
      applyTemplateUpdate(await splitSlot(template.projectId, slotId));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDuplicateSlot = async (slotId) => {
    setError(null);
    try {
      applyTemplateUpdate(await duplicateSlot(template.projectId, slotId));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteSlot = async (slotId) => {
    setError(null);
    try {
      applyTemplateUpdate(await deleteSlot(template.projectId, slotId));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleMoveSlot = async (slotId, delta) => {
    if (!template) return;
    const ids = template.slots.map((s) => s.id);
    const idx = ids.indexOf(slotId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= ids.length) return;
    [ids[idx], ids[target]] = [ids[target], ids[idx]];
    setError(null);
    try {
      applyTemplateUpdate(await reorderSlots(template.projectId, ids));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddTextOverlay = async () => {
    if (!template) return;
    const id = `ov_${Date.now().toString(36)}`;
    const st = Math.max(0, Math.min(template.meta.duration - 0.4, currentTime));
    const et = Math.min(template.meta.duration, st + 2.0);
    const newOv = {
      id,
      kind: "text",
      startTime: Number(st.toFixed(2)),
      endTime: Number(et.toFixed(2)),
      x: 0.5,
      y: 0.78,
      opacity: 1.0,
      rotation: 0.0,
      animation: "pop",
      text: "Your Caption",
      fontSize: 0.052,
      color: "#ffffff",
      bgColor: "#000000",
      bgOpacity: 0.6,
      bold: true,
      scale: 0.28,
      filterPreset: "none",
      intensity: 0.5,
    };
    const next = [...(template.overlays || []), newOv];
    setTemplate({ ...template, overlays: next });
    setSelectedOverlayId(id);
    setInspectorTab("overlays");
    setExportedUrl(null);
    await saveOverlays(template.projectId, next);
  };

  const handleAddImageOverlay = async (file) => {
    if (!template) return;
    const uploaded = await uploadOverlayImage(template.projectId, file);
    const id = `ov_${Date.now().toString(36)}`;
    const st = Math.max(0, Math.min(template.meta.duration - 0.4, currentTime));
    const et = Math.min(template.meta.duration, st + 2.5);
    const newOv = {
      id,
      kind: "image",
      startTime: Number(st.toFixed(2)),
      endTime: Number(et.toFixed(2)),
      x: 0.5,
      y: 0.25,
      opacity: 1.0,
      rotation: 0.0,
      animation: "fade",
      text: "",
      fontSize: 0.05,
      color: "#ffffff",
      bgColor: "#000000",
      bgOpacity: 0.0,
      bold: true,
      imageUrl: uploaded.url,
      imageBlobUrl: uploaded.blobUrl || null,
      filename: uploaded.filename,
      scale: 0.3,
      filterPreset: "none",
      intensity: 0.5,
    };
    const next = [...(template.overlays || []), newOv];
    setTemplate({ ...template, overlays: next });
    setSelectedOverlayId(id);
    setInspectorTab("overlays");
    setExportedUrl(null);
    await saveOverlays(template.projectId, next);
  };

  const handleAddFilterOverlay = async () => {
    if (!template) return;
    const id = `ov_${Date.now().toString(36)}`;
    const newOv = {
      id,
      kind: "filter",
      startTime: 0.0,
      endTime: template.meta.duration,
      x: 0.5,
      y: 0.5,
      opacity: 1.0,
      rotation: 0.0,
      animation: "none",
      text: "",
      fontSize: 0.05,
      color: "#ffffff",
      bgColor: "#000000",
      bgOpacity: 0.0,
      bold: true,
      scale: 0.28,
      filterPreset: "warm_glow",
      intensity: 0.5,
    };
    const next = [...(template.overlays || []), newOv];
    setTemplate({ ...template, overlays: next });
    setSelectedOverlayId(id);
    setInspectorTab("overlays");
    setExportedUrl(null);
    await saveOverlays(template.projectId, next);
  };

  const handleUpdateOverlay = (ovId, patch) => {
    if (!template) return;
    const next = (template.overlays || []).map((o) =>
      o.id === ovId ? { ...o, ...patch } : o
    );
    setTemplate({ ...template, overlays: next });
    setExportedUrl(null);
    persistOverlaysDebounced(template.projectId, next);
  };

  const handleDeleteOverlay = async (ovId) => {
    if (!template) return;
    const next = (template.overlays || []).filter((o) => o.id !== ovId);
    setTemplate({ ...template, overlays: next });
    if (selectedOverlayId === ovId) setSelectedOverlayId(next[0]?.id || null);
    setExportedUrl(null);
    await saveOverlays(template.projectId, next);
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
    setRenderJob({ status: "running", progress: 2, message: `Starting ${quality} export...` });
    try {
      // Flush any pending overlay edits immediately before render.
      if (overlaySaveTimerRef.current) {
        clearTimeout(overlaySaveTimerRef.current);
        overlaySaveTimerRef.current = null;
        await saveOverlays(template.projectId, template.overlays || []);
      }

      const done = await startRender(
        template.projectId,
        {
          audioMode,
          customAudioFilename: customAudio?.filename || null,
          quality,
        },
        (evt) => setRenderJob(evt)
      );
      setRenderJob(null);
      setExportedQuality(done.quality || quality);
      setExportedUrl(`${done.downloadUrl}&t=${Date.now()}`);
    } catch (err) {
      setRenderJob(null);
      setError(err.message || "Export failed");
    }
  };

  const selectedSlot =
    template?.slots?.find((s) => s.id === selectedSlotId) || template?.slots?.[0] || null;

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
          <div className="editor-layout">
            <div className="card">
              <EditorCanvasPlayer
                template={template}
                audioMode={audioMode}
                currentTime={currentTime}
                onTimeChange={setCurrentTime}
                selectedOverlayId={inspectorTab === "overlays" ? selectedOverlayId : null}
                onUpdateOverlayPosition={(ovId, x, y) =>
                  handleUpdateOverlay(ovId, { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) })
                }
              />

              <EditorTimeline
                template={template}
                currentTime={currentTime}
                selectedSlotId={selectedSlot?.id}
                selectedOverlayId={selectedOverlayId}
                onSelectSlot={(id) => {
                  setSelectedSlotId(id);
                  if (inspectorTab === "overlays") setInspectorTab("media");
                }}
                onSelectOverlay={(id) => {
                  setSelectedOverlayId(id);
                  setInspectorTab("overlays");
                }}
                onSeek={(t) => setCurrentTime(t)}
              />
            </div>

            <InspectorPanel
              template={template}
              selectedSlot={selectedSlot}
              selectedOverlayId={selectedOverlayId}
              activeTab={inspectorTab}
              onChangeTab={setInspectorTab}
              onUploadSlotMedia={handleUploadSlotMedia}
              onClearSlotMedia={handleClearSlot}
              onPatchSlot={handlePatchSlot}
              onApplySlotToAll={handleApplyToAll}
              onSplitSlot={handleSplitSlot}
              onDuplicateSlot={handleDuplicateSlot}
              onDeleteSlot={handleDeleteSlot}
              onMoveSlot={handleMoveSlot}
              onSelectOverlay={setSelectedOverlayId}
              onAddTextOverlay={handleAddTextOverlay}
              onAddImageOverlay={handleAddImageOverlay}
              onAddFilterOverlay={handleAddFilterOverlay}
              onUpdateOverlay={handleUpdateOverlay}
              onDeleteOverlay={handleDeleteOverlay}
            />
          </div>

          <div className="slots-header">
            <div>
              <h2 style={{ margin: 0, fontSize: "1.12rem" }}>
                Quick Media Slot Replacer ({template.slots.length} Slots)
              </h2>
              <div style={{ color: "var(--text-muted)", fontSize: "0.82rem" }}>
                Drop photos/videos into individual slots or click any slot to edit animations,
                transitions, color, and speed above.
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
              <button className="btn" onClick={() => bulkInputRef.current?.click()}>
                <Images size={16} /> Bulk Fill All Slots
              </button>
            </div>
          </div>

          <div className="slots-grid">
            {template.slots.map((slot) => (
              <SlotCard
                key={slot.id}
                slot={slot}
                selected={selectedSlot?.id === slot.id}
                onSelect={(id, openMotionTab) => {
                  setSelectedSlotId(id);
                  setCurrentTime(slot.startTime);
                  if (openMotionTab) setInspectorTab("animation");
                }}
                onUploadMedia={handleUploadSlotMedia}
                onClearMedia={handleClearSlot}
              />
            ))}
          </div>

          <ExportPanel
            template={template}
            audioMode={audioMode}
            onChangeAudioMode={setAudioMode}
            customAudioName={customAudio?.label}
            onUploadCustomAudio={handleCustomAudio}
            quality={quality}
            onChangeQuality={setQuality}
            onExportMp4={handleExportMp4}
            renderJob={renderJob}
            exportedUrl={exportedUrl}
            exportedQuality={exportedQuality}
          />
        </>
      )}
    </div>
  );
}
