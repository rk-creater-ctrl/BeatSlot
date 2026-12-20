import { useRef, useState } from "react";
import {
  Film,
  ImagePlus,
  Images,
  Layers,
  Music,
  Palette,
  Plus,
  Sparkles,
  Sticker,
  Type,
  Wand2,
  Zap,
} from "lucide-react";
import { apiUrl, getSongDownloadUrl } from "../api";

const TABS = [
  { id: "media", label: "Media", icon: Film },
  { id: "audio", label: "Audio", icon: Music },
  { id: "text", label: "Text", icon: Type },
  { id: "animations", label: "Motion", icon: Wand2 },
  { id: "effects", label: "Effects", icon: Palette },
  { id: "transitions", label: "Trans.", icon: Zap },
  { id: "filters", label: "Filters", icon: Layers },
];

const TEXT_TEMPLATES = [
  {
    id: "bold_headline",
    name: "Bold Headline",
    preview: "HEADLINE",
    patch: { text: "HEADLINE", fontSize: 0.072, color: "#ffffff", bgColor: "#000000", bgOpacity: 0.0, bold: true, animation: "pop", y: 0.22 },
  },
  {
    id: "subtitle_pill",
    name: "Caption Pill",
    preview: "Your Caption",
    patch: { text: "Your Caption", fontSize: 0.05, color: "#ffffff", bgColor: "#000000", bgOpacity: 0.72, bold: true, animation: "fade", y: 0.8 },
  },
  {
    id: "neon_pop",
    name: "Accent Pop",
    preview: "TRENDING",
    patch: { text: "TRENDING", fontSize: 0.064, color: "#fef08a", bgColor: "#4f46e5", bgOpacity: 0.85, bold: true, animation: "pop", y: 0.5 },
  },
  {
    id: "clean_lower",
    name: "Lower Third",
    preview: "Scene Title",
    patch: { text: "Scene Title", fontSize: 0.042, color: "#e2e8f0", bgColor: "#0f172a", bgOpacity: 0.8, bold: false, animation: "slide_up", y: 0.86 },
  },
];

const ANIMATION_CARDS = [
  { id: "zoom_in", label: "Zoom In", desc: "1.0x → 1.2x" },
  { id: "zoom_out", label: "Zoom Out", desc: "1.2x → 1.0x" },
  { id: "bounce_zoom", label: "Bounce", desc: "Snap zoom" },
  { id: "ken_burns", label: "Ken Burns", desc: "Zoom + Pan" },
  { id: "pan_left", label: "Pan Left", desc: "Smooth pan" },
  { id: "pan_right", label: "Pan Right", desc: "Smooth pan" },
  { id: "pan_up", label: "Pan Up", desc: "Vertical pan" },
  { id: "pan_down", label: "Pan Down", desc: "Vertical pan" },
  { id: "rotate_cw", label: "Tilt CW", desc: "Clockwise" },
  { id: "rotate_ccw", label: "Tilt CCW", desc: "Counter-CW" },
  { id: "shake", label: "Shake", desc: "Beat energy" },
  { id: "static", label: "Static", desc: "No motion" },
];

const EFFECT_CARDS = [
  {
    id: "warm_sunset",
    label: "Warm Glow",
    effects: { colorGrade: { brightness: 0.04, contrast: 1.12, saturation: 1.22, warmth: 0.28, vignette: 0.2 }, beatPulse: 0.0, glitchIntensity: 0, motionBlur: 0, letterboxRatio: 0 },
  },
  {
    id: "cool_cyber",
    label: "Cool Cyber",
    effects: { colorGrade: { brightness: 0.0, contrast: 1.18, saturation: 1.1, warmth: -0.32, vignette: 0.25 }, beatPulse: 0.0, glitchIntensity: 0, motionBlur: 0, letterboxRatio: 0 },
  },
  {
    id: "beat_pulse",
    label: "Beat Pulse",
    effects: { colorGrade: { brightness: 0.0, contrast: 1.06, saturation: 1.08, warmth: 0.0, vignette: 0.0 }, beatPulse: 0.55, glitchIntensity: 0, motionBlur: 0, letterboxRatio: 0 },
  },
  {
    id: "glitch_rgb",
    label: "Glitch RGB",
    effects: { colorGrade: { brightness: 0.0, contrast: 1.1, saturation: 1.1, warmth: 0.0, vignette: 0.0 }, beatPulse: 0.0, glitchIntensity: 0.65, motionBlur: 0, letterboxRatio: 0 },
  },
  {
    id: "cinema_bars",
    label: "Cinema Look",
    effects: { colorGrade: { brightness: -0.04, contrast: 1.2, saturation: 0.9, warmth: 0.08, vignette: 0.42 }, beatPulse: 0.0, glitchIntensity: 0, motionBlur: 0, letterboxRatio: 0.14 },
  },
  {
    id: "bw_noir",
    label: "B&W Noir",
    effects: { colorGrade: { brightness: 0.0, contrast: 1.32, saturation: 0.0, warmth: 0.0, vignette: 0.45 }, beatPulse: 0.0, glitchIntensity: 0, motionBlur: 0, letterboxRatio: 0 },
  },
];

const TRANSITION_CARDS = [
  { id: "cut", label: "Hard Cut", dur: 0.0 },
  { id: "crossfade", label: "Crossfade", dur: 0.35 },
  { id: "flash_white", label: "Flash White", dur: 0.28 },
  { id: "fade_black", label: "Fade Black", dur: 0.4 },
  { id: "whip_pan", label: "Whip Pan", dur: 0.28 },
  { id: "slide_left", label: "Slide Left", dur: 0.3 },
  { id: "slide_right", label: "Slide Right", dur: 0.3 },
  { id: "zoom_in", label: "Zoom In", dur: 0.3 },
  { id: "glitch", label: "Glitch Cut", dur: 0.28 },
];

const FILTER_CARDS = [
  { preset: "warm_glow", label: "Warm Glow" },
  { preset: "cool_tint", label: "Cool Tint" },
  { preset: "grain", label: "Film Grain" },
  { preset: "vignette_frame", label: "Vignette Frame" },
  { preset: "cinematic_bars", label: "Cinematic Bars" },
];

export default function ResourceBin({
  activeTab,
  onChangeTab,
  template,
  selectedSlot,
  audioMode,
  customAudioName,
  onChangeAudioMode,
  onUploadCustomAudio,
  onUploadSlotMedia,
  onBulkUpload,
  onInsertClipClick,
  onSelectSlot,
  onAddTextPreset,
  onAddImageOverlay,
  onAddFilterPreset,
  onApplyAnimationPreset,
  onApplyEffectPreset,
  onApplyTransitionPreset,
}) {
  const bulkRef = useRef(null);
  const slotReplaceRef = useRef(null);
  const stickerRef = useRef(null);
  const audioRef = useRef(null);
  const [targetSlotForUpload, setTargetSlotForUpload] = useState(null);

  return (
    <aside className="cc-left-bin">
      <div className="cc-rail">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              className={`cc-rail-btn ${activeTab === t.id ? "active" : ""}`}
              onClick={() => onChangeTab(t.id)}
            >
              <Icon size={16} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="cc-bin-drawer">
        <input
          ref={bulkRef}
          type="file"
          multiple
          accept="image/*,video/*,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm"
          style={{ display: "none" }}
          onChange={(e) => {
            if (e.target.files?.length) onBulkUpload(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={slotReplaceRef}
          type="file"
          accept="image/*,video/*,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f && targetSlotForUpload) onUploadSlotMedia(targetSlotForUpload, f);
            e.target.value = "";
          }}
        />
        <input
          ref={stickerRef}
          type="file"
          accept="image/*,.png,.webp,.jpg,.jpeg"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onAddImageOverlay(f);
            e.target.value = "";
          }}
        />
        <input
          ref={audioRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.aac"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onUploadCustomAudio(f);
            e.target.value = "";
          }}
        />

        {activeTab === "media" && (
          <div className="cc-bin-content">
            <div className="cc-bin-head">Project Media ({template.slots.length} Clips)</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
              <button className="btn btn-primary btn-sm" onClick={() => bulkRef.current?.click()}>
                <Images size={13} /> Bulk Fill
              </button>
              <button className="btn btn-sm" onClick={onInsertClipClick}>
                <Plus size={13} /> Add Clip
              </button>
            </div>

            <div className="cc-media-grid">
              {template.slots.map((slot) => {
                const thumb =
                  slot.replacement?.mediaType === "image"
                    ? apiUrl(slot.replacement.url)
                    : apiUrl(slot.thumbnailUrl);
                return (
                  <div
                    key={slot.id}
                    className={`cc-media-tile ${
                      selectedSlot?.id === slot.id ? "selected" : ""
                    } ${slot.replacement ? "replaced" : ""}`}
                    onClick={() => onSelectSlot(slot.id)}
                    title={`Clip #${slot.index + 1} (${slot.duration.toFixed(2)}s)`}
                  >
                    {thumb ? <img src={thumb} alt={`Clip ${slot.index + 1}`} /> : <div />}
                    <span className="cc-tile-badge">#{slot.index + 1}</span>
                    <button
                      type="button"
                      className="cc-tile-replace"
                      title="Replace this clip's photo or video"
                      onClick={(e) => {
                        e.stopPropagation();
                        setTargetSlotForUpload(slot.id);
                        slotReplaceRef.current?.click();
                      }}
                    >
                      <ImagePlus size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === "audio" && (
          <div className="cc-bin-content">
            <div className="cc-bin-head">Audio &amp; Beat Sync</div>
            <div className="cc-card-box">
              <div style={{ fontSize: "0.8rem", fontWeight: 600 }}>
                {template.meta.hasAudio ? "Extracted Video Song" : "No Original Audio"}
              </div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 2 }}>
                {template.meta.bpm > 0
                  ? `${Math.round(template.meta.bpm)} BPM • ${template.meta.beats.length} beats detected`
                  : `${template.meta.duration.toFixed(1)}s track`}
              </div>
              {template.meta.hasAudio && (
                <a
                  className="btn btn-primary btn-sm"
                  style={{ width: "100%", marginTop: 8 }}
                  href={getSongDownloadUrl(template.projectId, "mp3")}
                  download
                >
                  <Music size={13} /> Download Song (MP3)
                </a>
              )}
            </div>

            <div className="field-row">
              <div className="field-label">
                <span>Export Audio Source</span>
              </div>
              <select
                className="input"
                value={audioMode}
                onChange={(e) => onChangeAudioMode(e.target.value)}
              >
                <option value="reference" disabled={!template.meta.hasAudio}>
                  Keep Original Song
                </option>
                <option value="custom" disabled={!customAudioName}>
                  {customAudioName ? `Custom: ${customAudioName}` : "Custom (Upload below)"}
                </option>
                <option value="mute">Mute Audio</option>
              </select>
            </div>

            <button className="btn btn-sm" onClick={() => audioRef.current?.click()}>
              <Plus size={13} /> Upload Custom Song / Audio
            </button>
          </div>
        )}

        {activeTab === "text" && (
          <div className="cc-bin-content">
            <div className="cc-bin-head">Text Styles &amp; Stickers</div>
            <div style={{ display: "grid", gap: 6 }}>
              {TEXT_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  className="cc-text-preset"
                  onClick={() => onAddTextPreset(tpl.patch)}
                >
                  <span style={{ fontWeight: tpl.patch.bold ? 700 : 500, color: tpl.patch.color }}>
                    {tpl.preview}
                  </span>
                  <span className="cc-plus-pill">+ Add</span>
                </button>
              ))}
            </div>
            <button className="btn btn-sm" onClick={() => stickerRef.current?.click()}>
              <Sticker size={13} /> Upload Sticker / Logo PNG
            </button>
          </div>
        )}

        {activeTab === "animations" && (
          <div className="cc-bin-content">
            <div className="cc-bin-head">Animations (Track 2)</div>
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
              Click to apply to selected Track 2 block or insert at playhead:
            </div>
            <div className="cc-fx-grid">
              {ANIMATION_CARDS.map((card) => (
                <button
                  key={card.id}
                  className="cc-fx-card"
                  onClick={() => onApplyAnimationPreset(card.id)}
                >
                  <Wand2 size={15} style={{ color: "#a5b4fc" }} />
                  <strong>{card.label}</strong>
                  <span>{card.desc}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTab === "effects" && (
          <div className="cc-bin-content">
            <div className="cc-bin-head">Video Effects (Track 2)</div>
            <div className="cc-fx-grid">
              {EFFECT_CARDS.map((card) => (
                <button
                  key={card.id}
                  className="cc-fx-card"
                  onClick={() => onApplyEffectPreset(card.label, card.effects)}
                >
                  <Sparkles size={15} style={{ color: "#c084fc" }} />
                  <strong>{card.label}</strong>
                  <span>Apply FX</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTab === "transitions" && (
          <div className="cc-bin-content">
            <div className="cc-bin-head">
              Cut Transition {selectedSlot ? `(Before #${selectedSlot.index + 1})` : ""}
            </div>
            {selectedSlot && selectedSlot.index === 0 ? (
              <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                Select Clip #2 or later (or click a ◇ diamond between clips) to set an incoming transition.
              </div>
            ) : (
              <div className="cc-fx-grid">
                {TRANSITION_CARDS.map((card) => (
                  <button
                    key={card.id}
                    className={`cc-fx-card ${
                      selectedSlot?.transitionIn?.type === card.id ? "active" : ""
                    }`}
                    onClick={() => onApplyTransitionPreset(card.id, card.dur)}
                  >
                    <Zap size={15} style={{ color: "#fcd34d" }} />
                    <strong>{card.label}</strong>
                    <span>{card.dur > 0 ? `${card.dur}s` : "Instant"}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "filters" && (
          <div className="cc-bin-content">
            <div className="cc-bin-head">Global Filter Layers</div>
            <div className="cc-fx-grid">
              {FILTER_CARDS.map((card) => (
                <button
                  key={card.preset}
                  className="cc-fx-card"
                  onClick={() => onAddFilterPreset(card.preset)}
                >
                  <Layers size={15} style={{ color: "#67e8f9" }} />
                  <strong>{card.label}</strong>
                  <span>+ Add Layer</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
