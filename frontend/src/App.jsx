import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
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
  syncTemplateState,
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
import ResourceBin from "./components/ResourceBin";
import UploadZone from "./components/UploadZone";

function snapshotOf(tpl) {
  return JSON.stringify({
    slots: tpl.slots || [],
    effectClips: tpl.effectClips || [],
    overlays: tpl.overlays || [],
  });
}

function buildAnimationPreset(type) {
  const base = {
    type,
    startScale: 1.0,
    endScale: 1.0,
    startX: 0.0,
    endX: 0.0,
    startY: 0.0,
    endY: 0.0,
    startRotation: 0.0,
    endRotation: 0.0,
    shakeIntensity: 0.0,
    shakeFrequency: 12.0,
    easing: "ease_in_out",
  };
  if (type === "zoom_in") return { ...base, startScale: 1.0, endScale: 1.2 };
  if (type === "zoom_out") return { ...base, startScale: 1.2, endScale: 1.0 };
  if (type === "bounce_zoom") return { ...base, startScale: 1.24, endScale: 1.05, easing: "ease_out" };
  if (type === "pan_right") return { ...base, startScale: 1.15, endScale: 1.15, startX: 0.07, endX: -0.07 };
  if (type === "pan_left") return { ...base, startScale: 1.15, endScale: 1.15, startX: -0.07, endX: 0.07 };
  if (type === "pan_down") return { ...base, startScale: 1.15, endScale: 1.15, startY: 0.07, endY: -0.07 };
  if (type === "pan_up") return { ...base, startScale: 1.15, endScale: 1.15, startY: -0.07, endY: 0.07 };
  if (type === "ken_burns") return { ...base, startScale: 1.04, endScale: 1.22, startX: -0.04, endX: 0.04 };
  if (type === "rotate_cw") return { ...base, startScale: 1.14, endScale: 1.14, startRotation: -3.5, endRotation: 3.5 };
  if (type === "rotate_ccw") return { ...base, startScale: 1.14, endScale: 1.14, startRotation: 3.5, endRotation: -3.5 };
  if (type === "shake") return { ...base, startScale: 1.12, endScale: 1.12, shakeIntensity: 0.45 };
  return base;
}

export default function App() {
  const insertClipInputRef = useRef(null);
  const overlaySaveTimerRef = useRef(null);
  const effectSaveTimerRef = useRef(null);

  const [recentProjects, setRecentProjects] = useState([]);
  const [template, setTemplate] = useState(null);
  const [historyPast, setHistoryPast] = useState([]);
  const [historyFuture, setHistoryFuture] = useState([]);

  const [analysisJob, setAnalysisJob] = useState(null);
  const [renderJob, setRenderJob] = useState(null);
  const [exportedUrl, setExportedUrl] = useState(null);
  const [exportedQuality, setExportedQuality] = useState("1080p");

  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [beatSnap, setBeatSnap] = useState(true);

  const [binTab, setBinTab] = useState("media");
  const [inspectorTab, setInspectorTab] = useState("media");
  const [selectedSlotId, setSelectedSlotId] = useState(null);
  const [selectedEffectId, setSelectedEffectId] = useState(null);
  const [selectedOverlayId, setSelectedOverlayId] = useState(null);

  const [audioMode, setAudioMode] = useState("reference");
  const [customAudio, setCustomAudio] = useState(null);
  const [quality, setQuality] = useState("1080p");
  const [error, setError] = useState(null);

  const refreshRecent = async () => {
    try {
      setRecentProjects(await listProjects());
    } catch {
      // ignore initial offline error
    }
  };

  useEffect(() => {
    refreshRecent();
  }, []);

  const openTemplate = (tpl) => {
    setTemplate(tpl);
    setHistoryPast([]);
    setHistoryFuture([]);
    setSelectedSlotId(tpl.slots?.[0]?.id || null);
    setSelectedEffectId(tpl.effectClips?.[0]?.id || null);
    setSelectedOverlayId(tpl.overlays?.[0]?.id || null);
    setBinTab("media");
    setInspectorTab("media");
    setCurrentTime(0);
    setPlaying(false);
    setAudioMode(tpl.meta.hasAudio ? "reference" : "mute");
    setCustomAudio(null);
    setExportedUrl(null);
    setRenderJob(null);
    setError(null);
  };

  const pushHistorySnapshot = useCallback((prevTpl) => {
    if (!prevTpl) return;
    setHistoryPast((past) => [...past.slice(-24), snapshotOf(prevTpl)]);
    setHistoryFuture([]);
  }, []);

  const applyTemplateUpdate = useCallback(
    (updated, recordHistory = true) => {
      setTemplate((prev) => {
        if (recordHistory && prev) pushHistorySnapshot(prev);
        return updated;
      });
      setExportedUrl(null);
      if (selectedSlotId && !updated.slots.some((s) => s.id === selectedSlotId)) {
        setSelectedSlotId(updated.slots[0]?.id || null);
      }
    },
    [pushHistorySnapshot, selectedSlotId]
  );

  const handleUndo = useCallback(async () => {
    if (!template || historyPast.length === 0) return;
    const prevJson = historyPast[historyPast.length - 1];
    const currJson = snapshotOf(template);
    const parsed = JSON.parse(prevJson);
    setHistoryPast((p) => p.slice(0, -1));
    setHistoryFuture((f) => [...f, currJson]);
    setTemplate((t) => (t ? { ...t, ...parsed } : t));
    try {
      const synced = await syncTemplateState(template.projectId, parsed);
      setTemplate(synced);
    } catch (err) {
      setError(err.message);
    }
  }, [template, historyPast]);

  const handleRedo = useCallback(async () => {
    if (!template || historyFuture.length === 0) return;
    const nextJson = historyFuture[historyFuture.length - 1];
    const currJson = snapshotOf(template);
    const parsed = JSON.parse(nextJson);
    setHistoryFuture((f) => f.slice(0, -1));
    setHistoryPast((p) => [...p, currJson]);
    setTemplate((t) => (t ? { ...t, ...parsed } : t));
    try {
      const synced = await syncTemplateState(template.projectId, parsed);
      setTemplate(synced);
    } catch (err) {
      setError(err.message);
    }
  }, [template, historyFuture]);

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
      openTemplate(await getProject(projectId));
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
      applyTemplateUpdate(await uploadSlotMedia(template.projectId, slotId, file));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleBulkUpload = async (files) => {
    if (!files?.length || !template) return;
    setError(null);
    try {
      applyTemplateUpdate(await uploadBulkSlotMedia(template.projectId, Array.from(files)));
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

  const handleSplitAtPlayhead = useCallback(async () => {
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
  }, [template, currentTime, applyTemplateUpdate]);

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
    if (!slotId || !template) return;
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

  // Track 2 Effect/Animation handlers
  const handleAddEffectClip = async (mode, customEffects = null, customLabel = null) => {
    if (!template) return;
    const dur = template.meta.duration;
    const st = Number(Math.max(0, Math.min(Math.max(0, dur - 1.2), currentTime)).toFixed(2));
    const et = Number(Math.min(dur, st + Math.min(2.0, dur)).toFixed(2));
    const id = `fx_${Date.now().toString(36)}`;
    const isEffectOnly = mode === "effect";
    const animType = isEffectOnly ? "static" : mode || "zoom_in";
    const newFx = {
      id,
      label: customLabel || (isEffectOnly ? "Warm Glow + Pulse" : animType.replace("_", " ")),
      startTime: st,
      endTime: Math.max(st + 0.3, et),
      animation: buildAnimationPreset(animType),
      effects: customEffects || {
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
    pushHistorySnapshot(template);
    const next = [...(template.effectClips || []), newFx];
    setTemplate({ ...template, effectClips: next });
    setSelectedEffectId(id);
    setInspectorTab(isEffectOnly ? "color" : "animation");
    setExportedUrl(null);
    await saveEffectClips(template.projectId, next);
  };

  const handleApplyAnimationFromBin = async (animType) => {
    if (!template) return;
    const activeFx = (template.effectClips || []).find(
      (f) => f.id === selectedEffectId || (currentTime >= f.startTime && currentTime <= f.endTime)
    );
    if (activeFx) {
      pushHistorySnapshot(template);
      const next = (template.effectClips || []).map((f) =>
        f.id === activeFx.id
          ? { ...f, label: animType.replace("_", " "), animation: buildAnimationPreset(animType) }
          : f
      );
      setTemplate({ ...template, effectClips: next });
      setSelectedEffectId(activeFx.id);
      setInspectorTab("animation");
      setExportedUrl(null);
      await saveEffectClips(template.projectId, next);
    } else {
      await handleAddEffectClip(animType);
    }
  };

  const handleApplyEffectFromBin = async (label, effectsObj) => {
    if (!template) return;
    const activeFx = (template.effectClips || []).find(
      (f) => f.id === selectedEffectId || (currentTime >= f.startTime && currentTime <= f.endTime)
    );
    if (activeFx) {
      pushHistorySnapshot(template);
      const next = (template.effectClips || []).map((f) =>
        f.id === activeFx.id ? { ...f, label, effects: effectsObj } : f
      );
      setTemplate({ ...template, effectClips: next });
      setSelectedEffectId(activeFx.id);
      setInspectorTab("color");
      setExportedUrl(null);
      await saveEffectClips(template.projectId, next);
    } else {
      await handleAddEffectClip("effect", effectsObj, label);
    }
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
    pushHistorySnapshot(template);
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
    pushHistorySnapshot(template);
    const next = (template.effectClips || []).map((f) => ({
      ...f,
      label: src.label,
      animation: { ...src.animation },
      effects: { ...src.effects, colorGrade: { ...src.effects.colorGrade } },
    }));
    setTemplate({ ...template, effectClips: next });
    setExportedUrl(null);
    await saveEffectClips(template.projectId, next);
  };

  // Track 3 Overlays handlers
  const handleAddTextOverlay = async (presetPatch = null) => {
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
      ...(presetPatch || {}),
    };
    pushHistorySnapshot(template);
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
    pushHistorySnapshot(template);
    const next = [...(template.overlays || []), newOv];
    setTemplate({ ...template, overlays: next });
    setSelectedOverlayId(id);
    setInspectorTab("overlays");
    setExportedUrl(null);
    await saveOverlays(template.projectId, next);
  };

  const handleAddFilterOverlay = async (presetName = "warm_glow") => {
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
      filterPreset: typeof presetName === "string" ? presetName : "warm_glow",
      intensity: 0.5,
    };
    pushHistorySnapshot(template);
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
    pushHistorySnapshot(template);
    const next = (template.overlays || []).filter((o) => o.id !== ovId);
    setTemplate({ ...template, overlays: next });
    if (selectedOverlayId === ovId) setSelectedOverlayId(next[0]?.id || null);
    setExportedUrl(null);
    await saveOverlays(template.projectId, next);
  };

  const handleDeleteSelected = useCallback(async () => {
    if (!template) return;
    if (inspectorTab === "overlays" && selectedOverlayId) {
      await handleDeleteOverlay(selectedOverlayId);
    } else if ((inspectorTab === "animation" || inspectorTab === "color") && selectedEffectId) {
      await handleDeleteEffectClip(selectedEffectId);
    } else if (selectedSlotId && template.slots.length > 1) {
      await handleDeleteSlot(selectedSlotId);
    }
  }, [template, inspectorTab, selectedOverlayId, selectedEffectId, selectedSlotId]);

  // Global keyboard shortcuts (Space, Left/Right, Ctrl+Z, Ctrl+Y, Ctrl+B, Delete)
  useEffect(() => {
    if (!template) return;
    const onKeyDown = (e) => {
      const tag = e.target?.tagName?.toLowerCase();
      const isTyping = tag === "input" || tag === "textarea" || tag === "select";

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !isTyping) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y" && !isTyping) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b" && !isTyping) {
        e.preventDefault();
        handleSplitAtPlayhead();
        return;
      }
      if (isTyping) return;

      if (e.code === "Space") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setCurrentTime((t) => Math.max(0, t - (e.shiftKey ? 0.5 : 0.1)));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setCurrentTime((t) => Math.min(template.meta.duration, t + (e.shiftKey ? 0.5 : 0.1)));
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        handleDeleteSelected();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [template, handleUndo, handleRedo, handleSplitAtPlayhead, handleDeleteSelected]);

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
    <div className={`app-shell ${template && !analysisJob ? "in-editor" : ""}`}>
      <Header
        hasProject={Boolean(template)}
        onReset={() => {
          setTemplate(null);
          setAnalysisJob(null);
          setRenderJob(null);
          setExportedUrl(null);
          setPlaying(false);
          setError(null);
          refreshRecent();
        }}
      >
        {template && !analysisJob && (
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
            onCloseExported={() => setExportedUrl(null)}
          />
        )}
      </Header>

      {error && (
        <div className="error-banner">
          <span>{error}</span>
          <button className="btn btn-sm btn-ghost" onClick={() => setError(null)}>
            <X size={16} />
          </button>
        </div>
      )}

      {analysisJob && (
        <div className="app-upload-wrap">
          <AnalysisProgress job={analysisJob} />
        </div>
      )}

      {!analysisJob && !template && (
        <div className="app-upload-wrap">
          <UploadZone
            onUploadFile={handleAnalyzeUpload}
            onTryDemo={handleTryDemo}
            recentProjects={recentProjects}
            onOpenProject={handleOpenRecent}
            onDeleteProject={handleDeleteRecent}
            busy={Boolean(analysisJob)}
          />
        </div>
      )}

      {!analysisJob && template && (
        <div className="cc-workspace">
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

          {/* Upper 3-Column CapCut Studio: Left Resource Bin + Center Monitor + Right Inspector */}
          <div className="cc-upper-row">
            <ResourceBin
              activeTab={binTab}
              onChangeTab={setBinTab}
              template={template}
              selectedSlot={selectedSlot}
              audioMode={audioMode}
              customAudioName={customAudio?.label}
              onChangeAudioMode={setAudioMode}
              onUploadCustomAudio={handleCustomAudio}
              onUploadSlotMedia={handleUploadSlotMedia}
              onBulkUpload={handleBulkUpload}
              onInsertClipClick={() => insertClipInputRef.current?.click()}
              onSelectSlot={(id) => {
                const sl = template.slots.find((s) => s.id === id);
                setSelectedSlotId(id);
                if (sl) setCurrentTime(sl.startTime);
                setInspectorTab("media");
              }}
              onAddTextPreset={(patch) => handleAddTextOverlay(patch)}
              onAddImageOverlay={handleAddImageOverlay}
              onAddFilterPreset={(preset) => handleAddFilterOverlay(preset)}
              onApplyAnimationPreset={handleApplyAnimationFromBin}
              onApplyEffectPreset={handleApplyEffectFromBin}
              onApplyTransitionPreset={(type, dur) => {
                if (selectedSlot && selectedSlot.index > 0) {
                  handlePatchSlot(selectedSlot.id, { transitionIn: { type, duration: dur } });
                }
              }}
            />

            <EditorCanvasPlayer
              template={template}
              audioMode={audioMode}
              currentTime={currentTime}
              playing={playing}
              onSetPlaying={setPlaying}
              onTimeChange={setCurrentTime}
              selectedOverlayId={selectedOverlayId}
              onSelectOverlay={(ovId) => {
                setSelectedOverlayId(ovId);
                setInspectorTab("overlays");
              }}
              onUpdateOverlayPosition={(ovId, x, y) =>
                handleUpdateOverlay(ovId, { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) })
              }
              onUpdateOverlayText={(ovId, text) => handleUpdateOverlay(ovId, { text })}
            />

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
              onAddEffectClip={(mode) => handleAddEffectClip(mode)}
              onUpdateEffectClip={handleUpdateEffectClip}
              onDeleteEffectClip={handleDeleteEffectClip}
              onApplyEffectToAll={handleApplyEffectToAll}
              onSelectOverlay={setSelectedOverlayId}
              onAddTextOverlay={() => handleAddTextOverlay()}
              onAddImageOverlay={handleAddImageOverlay}
              onAddFilterOverlay={() => handleAddFilterOverlay()}
              onUpdateOverlay={handleUpdateOverlay}
              onDeleteOverlay={handleDeleteOverlay}
            />
          </div>

          {/* Lower Full-Width CapCut Multi-Track Timeline */}
          <EditorTimeline
            template={template}
            currentTime={currentTime}
            selectedSlotId={selectedSlot?.id}
            selectedEffectId={selectedEffectId}
            selectedOverlayId={selectedOverlayId}
            canUndo={historyPast.length > 0}
            canRedo={historyFuture.length > 0}
            beatSnap={beatSnap}
            onToggleBeatSnap={() => setBeatSnap((v) => !v)}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onSelectSlot={(id) => {
              setSelectedSlotId(id);
              setInspectorTab("media");
            }}
            onSelectTransition={(slotId) => {
              setSelectedSlotId(slotId);
              setBinTab("transitions");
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
            onDuplicateSelected={() => handleDuplicateSlot(selectedSlot?.id)}
            onDeleteSelected={handleDeleteSelected}
            onInsertClipClick={() => insertClipInputRef.current?.click()}
            onResizeOrMoveEffect={handleUpdateEffectClip}
            onResizeOrMoveOverlay={handleUpdateOverlay}
          />
        </div>
      )}
    </div>
  );
}
