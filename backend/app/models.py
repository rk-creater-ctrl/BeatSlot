"""Pydantic schemas describing extracted video templates, slot replacements, and editor overlays."""

from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field


AnimationType = Literal[
    "static",
    "zoom_in",
    "zoom_out",
    "bounce_zoom",
    "pan_left",
    "pan_right",
    "pan_up",
    "pan_down",
    "ken_burns",
    "rotate_cw",
    "rotate_ccw",
    "shake",
]

TransitionType = Literal[
    "cut",
    "crossfade",
    "flash_white",
    "fade_black",
    "slide_left",
    "slide_right",
    "slide_up",
    "slide_down",
    "whip_pan",
    "zoom_in",
    "glitch",
]

QualityPreset = Literal["360p", "480p", "720p", "1080p"]


class AnimationSpec(BaseModel):
    type: AnimationType = "static"
    startScale: float = 1.0
    endScale: float = 1.0
    startX: float = 0.0
    endX: float = 0.0
    startY: float = 0.0
    endY: float = 0.0
    startRotation: float = 0.0
    endRotation: float = 0.0
    shakeIntensity: float = 0.0
    shakeFrequency: float = 12.0
    easing: Literal["linear", "ease_in_out", "ease_out"] = "ease_in_out"


class TransitionSpec(BaseModel):
    type: TransitionType = "cut"
    duration: float = 0.0


class ColorGradeSpec(BaseModel):
    brightness: float = 0.0
    contrast: float = 1.0
    saturation: float = 1.0
    warmth: float = 0.0
    vignette: float = 0.0


class EffectsSpec(BaseModel):
    colorGrade: ColorGradeSpec = Field(default_factory=ColorGradeSpec)
    beatPulse: float = 0.0
    glitchIntensity: float = 0.0
    motionBlur: float = 0.0
    letterboxRatio: float = 0.0


class SlotReplacement(BaseModel):
    filename: str
    mediaType: Literal["image", "video"]
    url: str
    blobUrl: Optional[str] = None
    trimStart: float = 0.0


class SlotSpec(BaseModel):
    id: str
    index: int
    startTime: float
    endTime: float
    duration: float
    sourceStartTime: Optional[float] = None
    thumbnailUrl: str
    fitMode: Literal["cover", "contain_blur"] = "cover"
    speed: float = 1.0
    flipX: bool = False
    animation: AnimationSpec = Field(default_factory=AnimationSpec)
    transitionIn: TransitionSpec = Field(default_factory=TransitionSpec)
    transitionOut: TransitionSpec = Field(default_factory=TransitionSpec)
    effects: EffectsSpec = Field(default_factory=EffectsSpec)
    detectedLabels: list[str] = Field(default_factory=list)
    replacement: Optional[SlotReplacement] = None


class OverlaySpec(BaseModel):
    id: str
    kind: Literal["text", "image", "filter"] = "text"
    startTime: float = 0.0
    endTime: float = 3.0
    x: float = 0.5
    y: float = 0.5
    opacity: float = 1.0
    rotation: float = 0.0
    animation: Literal["none", "fade", "pop", "slide_up"] = "fade"
    # Text overlay properties
    text: str = ""
    fontSize: float = 0.05
    color: str = "#ffffff"
    bgColor: str = "#000000"
    bgOpacity: float = 0.55
    bold: bool = True
    # Image/sticker overlay properties
    imageUrl: Optional[str] = None
    imageBlobUrl: Optional[str] = None
    filename: Optional[str] = None
    scale: float = 0.28
    # Filter overlay properties
    filterPreset: Literal[
        "none", "grain", "warm_glow", "cool_tint", "vignette_frame", "cinematic_bars"
    ] = "none"
    intensity: float = 0.5


class EffectClipSpec(BaseModel):
    id: str
    label: str = ""
    startTime: float
    endTime: float
    animation: AnimationSpec = Field(default_factory=AnimationSpec)
    effects: EffectsSpec = Field(default_factory=EffectsSpec)


class VideoMeta(BaseModel):
    width: int
    height: int
    fps: float
    duration: float
    aspectRatio: str
    hasAudio: bool
    audioUrl: Optional[str] = None
    bpm: float = 0.0
    beats: list[float] = Field(default_factory=list)
    beatSynced: bool = False


class VideoTemplate(BaseModel):
    projectId: str
    name: str
    sourceVideoUrl: str
    sourceBlobUrl: Optional[str] = None
    customAudioUrl: Optional[str] = None
    customAudioBlobUrl: Optional[str] = None
    createdAt: str
    meta: VideoMeta
    slots: list[SlotSpec] = Field(default_factory=list)
    effectClips: list[EffectClipSpec] = Field(default_factory=list)
    overlays: list[OverlaySpec] = Field(default_factory=list)
    summaryTags: list[str] = Field(default_factory=list)


class SlotOverridePatch(BaseModel):
    animation: Optional[AnimationSpec] = None
    transitionIn: Optional[TransitionSpec] = None
    effects: Optional[EffectsSpec] = None
    fitMode: Optional[Literal["cover", "contain_blur"]] = None
    speed: Optional[float] = None
    flipX: Optional[bool] = None
    trimStart: Optional[float] = None
    duration: Optional[float] = None


class TemplateOverlaysPatch(BaseModel):
    overlays: list[OverlaySpec]


class TemplateEffectClipsPatch(BaseModel):
    effectClips: list[EffectClipSpec]


class TemplateStatePatch(BaseModel):
    slots: list[SlotSpec]
    effectClips: list[EffectClipSpec]
    overlays: list[OverlaySpec]


class ReorderSlotsRequest(BaseModel):
    slotIds: list[str]


class SplitAtRequest(BaseModel):
    time: float


class AddSlotRequest(BaseModel):
    afterSlotId: Optional[str] = None
    duration: float = 2.0


class AnalyzeBlobRequest(BaseModel):
    blobUrl: str
    filename: str = "reference.mp4"
    name: Optional[str] = None


class RegisterSlotBlobItem(BaseModel):
    slotId: Optional[str] = None
    blobUrl: str
    filename: str
    contentType: Optional[str] = None
    trimStart: float = 0.0


class RegisterBulkSlotBlobsRequest(BaseModel):
    items: list[RegisterSlotBlobItem]


class RegisterAudioBlobRequest(BaseModel):
    blobUrl: str
    filename: str


class RenderRequest(BaseModel):
    audioMode: Literal["reference", "custom", "mute"] = "reference"
    customAudioFilename: Optional[str] = None
    quality: QualityPreset = "1080p"
    maxWidth: Optional[int] = None
    slotOverrides: dict[str, SlotOverridePatch] = Field(default_factory=dict)
