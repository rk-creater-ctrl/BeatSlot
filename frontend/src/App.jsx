import { useEffect, useRef, useState } from "react";
import { Images, X } from "lucide-react";
import {
  addSlot,
  analyzeVideo,
  clearSlotMedia,
  createDemoProject,
  deleteProject,
  deleteSlot,
  duplicateSlot,
  getProject,
  listProjects,
  patchSlot,
  reorderSlots,
  saveEffectClips,
  saveOverlays,
  splitSlot,
  splitSlotAtTime,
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
  const insertClipInputRef = useRef(null);
  const stickerShortcutRef = useRef(null);
  const overlaySaveTimerRef = useRef(null);
  const effectSaveTimerRef = useRef(null);

  const [recentProjects, setRecentProjects] = useState([]);
  const [template, setTemplate] = useState(null);
  const [analysisJob, setAnalysisJob] = useState(null);
  const [renderJob, setRenderJob] = useState(null);
  const [exportedUrl, setExportedUrl] = useState(null);
  const [exportedQuality, setExportedQuality] = useState("1080p");

  const [currentTime, setCurrentTime] = useState(0);
  const [selectedSlotId, setSelectedSlotId] = useState(null);
  const [selectedEffectId, setSelectedEffectId] = useState(null);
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
    setSelectedEffectId(tpl.effectClips?.[0]?.id || null);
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
    }, 280);
  };

  const persistEffectsDebounced = (projectId, nextEffects) => {
    if (effectSaveTimerRef.current) clearTimeout(effectSaveTimerRef.current);
    effectSaveTimerRef.current = setTimeout(async () => {
      try {
        await saveEffectClips(projectId, nextEffects);
      } catch (err) {
        setError(err.message);
      }
    }, 280);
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

  const handleSplitSlot = async (slotId) => {
    setError(null);
    try {
      applyTemplateUpdate(await splitSlot(template.projectId, slotId));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSplitAtPlayhead = async () => {
    if (!template) return;
    setError(null);
    try {
      const updated = await splitSlotAtTime(template.projectId, currentTime);
      applyTemplateUpdate(updated);
      const hit = updated.slots.find((s) => currentTime >= s.startTime && currentTime <= s.endTime);
      if (hit) setSelectedSlotId(hit.id);
      setInspectorTab("media");
    } catch (err) {
      setError(err.message);
    }
  };

  const handleInsertNewSceneWithFile = async (file) => {
    if (!template || !file) return;
    setError(null);
    try {
      const activeAtPlayhead =
        template.slots.find((s) => currentTime >= s.startTime && currentTime < s.endTime) ||
        selectedSlot;
      const added = await addSlot(template.projectId, activeAtPlayhead?.id || null, 2.0);
      const afterIdx = activeAtPlayhead
        ? added.slots.findIndex((s) => s.id === activeAtPlayhead.id) + 1
        : added.slots.length - 1;
      const targetSlot = added.slots[Math.min(added.slots.length - 1, Math.max(0, afterIdx))];
      const withMedia = await uploadSlotMedia(template.projectId, targetSlot.id, file);
      applyTemplateUpdate(withMedia);
      setSelectedSlotId(targetSlot.id);
      setCurrentTime(targetSlot.startTime);
      setInspectorTab("media");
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

  // Independent Track 2 Animation & Effect handlers
  const handleAddEffectClip = async (mode) => {
    if (!template) return;
    const dur = template.meta.duration;
    const st = Number(Math.max(0, Math.min(Math.max(0, dur - 1.2), currentTime)).toFixed(2));
    const et = Number(Math.min(dur, st + Math.min(2.0, dur)).toFixed(2));
    const id = `fx_${Date.now().toString(36)}`;
    const isEffectOnly = mode === "effect";
    const newFx = {
      id,
      label: isEffectOnly ? "Warm Glow + Pulse" : "Zoom In",
      startTime: st,
      endTime: Math.max(st + 0.3, et),
      animation: isEffectOnly
        ? {
            type: "static",
            startScale: 1.0,
            endScale: 1.0,
            startX: 0,
            endX: 0,
            startY: 0,
            endY: 0,
            startRotation: 0,
            endRotation: 0,
            shakeIntensity: 0,
            shakeFrequency: 12,
            easing: "ease_in_out",
          }
        : {
            type: "zoom_in",
            startScale: 1.0,
            endScale: 1.2,
            startX: 0,
            endX: 0,
            startY: 0,
            endY: 0,
            startRotation: 0,
            endRotation: 0,
            shakeIntensity: 0,
            shakeFrequency: 12,
            easing: "ease_in_out",
          },
      effects: {
        colorGrade: {
          brightness: 0,
          contrast: isEffectOnly ? 1.1 : 1.0,
          saturation: isEffectOnly ? 1.15 : 1.0,
          warmth: isEffectOnly ? 0.18 : 0.0,
          vignette: isEffectOnly ? 0.25 : 0.0,
        },
        beatPulse: isEffectOnly ? 0.35 : 0.0,
        glitchIntensity: 0.0,
        motionBlur: 0.0,
        letterboxRatio: 0.0,
      },
    };
    const next = [...(template.effectClips || []), newFx];
    setTemplate({ ...template, effectClips: next });
    setSelectedEffectId(id);
    setInspectorTab(isEffectOnly ? "color" : "animation");
    setExportedUrl(null);
    await saveEffectClips(template.projectId, next);
  };

  const handleUpdateEffectClip = (fxId, patch) => {
    if (!template) return;
    const next = (template.effectClips || []).map((f) =>
      f.id === fxId ? { ...f, ...patch } : f
    );
    setTemplate({ ...template, effectClips: next });
    setExportedUrl(null);
    persistEffectsDebounced(template.projectId, next);
  };

  const handleDeleteEffectClip = async (fxId) => {
    if (!template) return;
    const next = (template.effectClips || []).filter((f) => f.id !== fxId);
    setTemplate({ ...template, effectClips: next });
    if (selectedEffectId === fxId) setSelectedEffectId(next[0]?.id || null);
    setExportedUrl(null);
    await saveEffectClips(template.projectId, next);
  };

  const handleApplyEffectToAll = async (fxId) => {
    if (!template) return;
    const src = (template.effectClips || []).find((f) => f.id === fxId);
    if (!src) return;
    const next = (template.effectClips || []).map((f) => ({
      ...f,
      label: src.label,
      animation: { ...src.animation },
      effects: {
        ...src.effects,
        colorGrade: { ...src.effects.colorGrade },
      },
    }));
    setTemplate({ ...template, effectClips: next });
    setExportedUrl(null);
    await saveEffectClips(template.projectId, next);
  };

  // Track 3 Text & Overlays handlers
  const handleAddTextOverlay = async () => {
    if (!template) return;
    const dur = template.meta.duration;
    const st = Number(Math.max(0, Math.min(Math.max(0, dur - 1.5), currentTime)).toFixed(2));
    const et = Number(Math.min(dur, st + Math.min(2.5, dur)).toFixed(2));
    const id = `ov_${Date.now().toString(36)}`;
    const newOv = {
      id,
      kind: "text",
      startTime: st,
      endTime: Math.max(st + 0.4, et),
      x: 0.5,
      y: 0.78,
      opacity: 1.0,
      rotation: 0.0,
      animation: "pop",
      text: "Your Caption",
      fontSize: 0.056,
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
    if (currentTime < newOv.startTime || currentTime > newOv.endTime) {
      setCurrentTime(newOv.startTime);
    }
    await saveOverlays(template.projectId, next);
  };

  const handleAddImageOverlay = async (file) => {
    if (!template || !file) return;
    const uploaded = await uploadOverlayImage(template.projectId, file);
    const dur = template.meta.duration;
    const st = Number(Math.max(0, Math.min(Math.max(0, dur - 1.5), currentTime)).toFixed(2));
    const et = Number(Math.min(dur, st + Math.min(2.5, dur)).toFixed(2));
    const id = `ov_${Date.now().toString(36)}`;
    const newOv = {
      id,
      kind: "image",
      startTime: st,
      endTime: Math.max(st + 0.4, et),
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
      if (overlaySaveTimerRef.current) {
        clearTimeout(overlaySaveTimerRef.current);
        overlaySaveTimerRef.current = null;
        await saveOverlays(template.projectId, template.overlays || []);
      }
      if (effectSaveTimerRef.current) {
        clearTimeout(effectSaveTimerRef.current);
        effectSaveTimerRef.current = null;
        await saveEffectClips(template.projectId, template.effectClips || []);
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
          <input
            ref={insertClipInputRef}
            type="file"
            accept="image/*,video/*,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleInsertNewSceneWithFile(f);
              e.target.value = "";
            }}
          />
          <input
            ref={stickerShortcutRef}
            type="file"
            accept="image/*,.png,.webp,.jpg,.jpeg"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleAddImageOverlay(f);
              e.target.value = "";
            }}
          />

          {/* Top Studio Export Bar (keeps bottom timeline 100% unobstructed!) */}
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

          {/* Upper Row: Video Monitor + Context Inspector */}
          <div className="editor-layout">
            <div className="card">
              <EditorCanvasPlayer
                template={template}
                audioMode={audioMode}
                currentTime={currentTime}
                onTimeChange={setCurrentTime}
                selectedOverlayId={selectedOverlayId}
                onSelectOverlay={(ovId) => {
                  setSelectedOverlayId(ovId);
                  setInspectorTab("overlays");
                }}
                onUpdateOverlayPosition={(ovId, x, y) =>
                  handleUpdateOverlay(ovId, { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) })
                }
                onUpdateOverlayText={(ovId, text) =>
                  handleUpdateOverlay(ovId, { text })
                }
              />
            </div>

            <InspectorPanel
              template={template}
              selectedSlot={selectedSlot}
              selectedEffectId={selectedEffectId}
              selectedOverlayId={selectedOverlayId}
              activeTab={inspectorTab}
              onChangeTab={setInspectorTab}
              onUploadSlotMedia={handleUploadSlotMedia}
              onClearSlotMedia={handleClearSlot}
              onPatchSlot={handlePatchSlot}
              onSplitSlot={handleSplitSlot}
              onDuplicateSlot={handleDuplicateSlot}
              onDeleteSlot={handleDeleteSlot}
              onMoveSlot={handleMoveSlot}
              onSelectEffect={(fxId) => {
                setSelectedEffectId(fxId);
                setInspectorTab("animation");
              }}
              onAddEffectClip={handleAddEffectClip}
              onUpdateEffectClip={handleUpdateEffectClip}
              onDeleteEffectClip={handleDeleteEffectClip}
              onApplyEffectToAll={handleApplyEffectToAll}
              onSelectOverlay={setSelectedOverlayId}
              onAddTextOverlay={handleAddTextOverlay}
              onAddImageOverlay={handleAddImageOverlay}
              onAddFilterOverlay={handleAddFilterOverlay}
              onUpdateOverlay={handleUpdateOverlay}
              onDeleteOverlay={handleDeleteOverlay}
            />
          </div>

          {/* Lower Full-Width CapCut 4-Track Timeline */}
          <EditorTimeline
            template={template}
            currentTime={currentTime}
            selectedSlotId={selectedSlot?.id}
            selectedEffectId={selectedEffectId}
            selectedOverlayId={selectedOverlayId}
            onSelectSlot={(id) => {
              setSelectedSlotId(id);
              setInspectorTab("media");
            }}
            onSelectEffect={(fxId) => {
              setSelectedEffectId(fxId);
              setInspectorTab("animation");
            }}
            onSelectOverlay={(ovId) => {
              setSelectedOverlayId(ovId);
              setInspectorTab("overlays");
            }}
            onSeek={(t) => setCurrentTime(t)}
            onDropMediaOnSlot={handleUploadSlotMedia}
            onSplitAtPlayhead={handleSplitAtPlayhead}
            onInsertClipClick={() => insertClipInputRef.current?.click()}
            onAddEffectClip={handleAddEffectClip}
            onAddTextOverlay={handleAddTextOverlay}
            onAddStickerClick={() => stickerShortcutRef.current?.click()}
          />

          {/* Quick Slot Replacer Strip */}
          <div className="slots-header">
            <div>
              <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
                Quick Media Slot Replacer ({template.slots.length} Clips)
              </h2>
              <div style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>
                Replace any photo or video here — Track 2 animations and effects stay intact!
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
              <button className="btn btn-sm" onClick={() => bulkInputRef.current?.click()}>
                <Images size={15} /> Bulk Fill All Slots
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
                  if (openMotionTab) {
                    const matchingFx = (template.effectClips || []).find(
                      (f) => f.startTime <= slot.startTime + 0.05 && f.endTime >= slot.startTime
                    );
                    if (matchingFx) setSelectedEffectId(matchingFx.id);
                    setInspectorTab("animation");
                  } else {
                    setInspectorTab("media");
                  }
                }}
                onUploadMedia={handleUploadSlotMedia}
                onClearMedia={handleClearSlot}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
