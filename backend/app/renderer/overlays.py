"""Text, sticker/image, and filter overlay compositor for rendered video frames."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Optional

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from ..models import OverlaySpec
from .transforms import _vignette_mask, ease_progress

_FONT_CANDIDATES_BOLD = [
    "C:/Windows/Fonts/segoeuib.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]
_FONT_CANDIDATES_REG = [
    "C:/Windows/Fonts/segoeui.ttf",
    "C:/Windows/Fonts/arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
]


def _load_font(size_px: int, bold: bool) -> ImageFont.ImageFont | ImageFont.FreeTypeFont:
    candidates = _FONT_CANDIDATES_BOLD if bold else _FONT_CANDIDATES_REG
    for fp in candidates:
        if Path(fp).exists():
            try:
                return ImageFont.truetype(fp, size=size_px)
            except Exception:
                continue
    try:
        return ImageFont.load_default(size=size_px)
    except TypeError:
        return ImageFont.load_default()


def _hex_to_rgb(hex_str: str, fallback: tuple[int, int, int]) -> tuple[int, int, int]:
    s = (hex_str or "").strip().lstrip("#")
    if len(s) == 6:
        try:
            return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
        except ValueError:
            pass
    return fallback


def _build_text_sprite(ov: OverlaySpec, target_w: int, target_h: int) -> np.ndarray:
    """Render an anti-aliased BGRA text pill sprite using Pillow."""
    text = (ov.text or "").strip() or "Text"
    font_px = max(16, int(round(target_h * max(0.02, min(0.16, ov.fontSize)))))
    font = _load_font(font_px, ov.bold)

    dummy = Image.new("RGBA", (10, 10))
    draw = ImageDraw.Draw(dummy)
    bbox = draw.multiline_textbbox((0, 0), text, font=font, align="center", spacing=6)
    tw = max(4, bbox[2] - bbox[0])
    th = max(4, bbox[3] - bbox[1])

    pad_x = max(12, int(round(font_px * 0.55)))
    pad_y = max(8, int(round(font_px * 0.35)))
    w_box = min(target_w, tw + pad_x * 2)
    h_box = min(target_h, th + pad_y * 2)

    img = Image.new("RGBA", (w_box, h_box), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    if ov.bgOpacity > 0.02:
        br, bg, bb = _hex_to_rgb(ov.bgColor, (0, 0, 0))
        ba = int(round(max(0.0, min(1.0, ov.bgOpacity)) * 255))
        radius = max(6, int(round(font_px * 0.35)))
        d.rounded_rectangle([(0, 0), (w_box - 1, h_box - 1)], radius=radius, fill=(br, bg, bb, ba))

    tr, tg, tb = _hex_to_rgb(ov.color, (255, 255, 255))
    tx = (w_box - tw) * 0.5 - bbox[0]
    ty = (h_box - th) * 0.5 - bbox[1]
    # Subtle drop shadow for readability when bgOpacity is 0
    d.multiline_text((tx + 2, ty + 2), text, font=font, fill=(0, 0, 0, 150), align="center", spacing=6)
    d.multiline_text((tx, ty), text, font=font, fill=(tr, tg, tb, 255), align="center", spacing=6)

    rgba = np.asarray(img, dtype=np.uint8)
    return cv2.cvtColor(rgba, cv2.COLOR_RGBA2BGRA)


def _load_image_sprite(img_path: Path, ov: OverlaySpec, target_w: int) -> Optional[np.ndarray]:
    if not img_path.exists():
        return None
    raw = cv2.imread(str(img_path), cv2.IMREAD_UNCHANGED)
    if raw is None:
        return None
    if raw.ndim == 2:
        raw = cv2.cvtColor(raw, cv2.COLOR_GRAY2BGRA)
    elif raw.shape[2] == 3:
        alpha = np.full((raw.shape[0], raw.shape[1], 1), 255, dtype=np.uint8)
        raw = np.concatenate([raw, alpha], axis=2)

    desired_w = max(16, int(round(target_w * max(0.05, min(1.0, ov.scale)))))
    sh, sw = raw.shape[:2]
    desired_h = max(16, int(round(sh * (desired_w / float(max(1, sw))))))
    interp = cv2.INTER_AREA if desired_w < sw else cv2.INTER_LINEAR
    return cv2.resize(raw, (desired_w, desired_h), interpolation=interp)


def _composite_bgra(
    canvas_bgr: np.ndarray,
    sprite_bgra: np.ndarray,
    center_x_norm: float,
    center_y_norm: float,
    scale: float,
    rotation_deg: float,
    opacity: float,
) -> None:
    """Alpha-composite BGRA sprite onto canvas_bgr in-place."""
    if opacity <= 0.01 or scale <= 0.01:
        return
    ch, cw = canvas_bgr.shape[:2]
    spr = sprite_bgra

    if abs(scale - 1.0) > 0.01 or abs(rotation_deg) > 0.2:
        sh, sw = spr.shape[:2]
        M = cv2.getRotationMatrix2D((sw * 0.5, sh * 0.5), -rotation_deg, scale)
        cos = abs(M[0, 0])
        sin = abs(M[0, 1])
        nw = max(2, int(math.ceil(sh * sin + sw * cos)))
        nh = max(2, int(math.ceil(sh * cos + sw * sin)))
        M[0, 2] += (nw * 0.5) - (sw * 0.5)
        M[1, 2] += (nh * 0.5) - (sh * 0.5)
        spr = cv2.warpAffine(
            spr,
            M,
            (nw, nh),
            flags=cv2.INTER_LINEAR,
            borderMode=cv2.BORDER_CONSTANT,
            borderValue=(0, 0, 0, 0),
        )

    sh, sw = spr.shape[:2]
    cx = int(round(center_x_norm * cw))
    cy = int(round(center_y_norm * ch))
    x0 = cx - sw // 2
    y0 = cy - sh // 2
    x1 = x0 + sw
    y1 = y0 + sh

    sx0 = max(0, -x0)
    sy0 = max(0, -y0)
    dx0 = max(0, x0)
    dy0 = max(0, y0)
    dx1 = min(cw, x1)
    dy1 = min(ch, y1)
    if dx1 <= dx0 or dy1 <= dy0:
        return

    sx1 = sx0 + (dx1 - dx0)
    sy1 = sy0 + (dy1 - dy0)

    patch = spr[sy0:sy1, sx0:sx1]
    alpha = (patch[..., 3:4].astype(np.float32) / 255.0) * max(0.0, min(1.0, opacity))
    roi = canvas_bgr[dy0:dy1, dx0:dx1].astype(np.float32)
    fg = patch[..., :3].astype(np.float32)
    blended = fg * alpha + roi * (1.0 - alpha)
    canvas_bgr[dy0:dy1, dx0:dx1] = np.clip(blended, 0, 255).astype(np.uint8)


def _apply_filter_overlay(frame_bgr: np.ndarray, ov: OverlaySpec, time_sec: float) -> np.ndarray:
    preset = ov.filterPreset
    if preset == "none" or ov.intensity <= 0.01:
        return frame_bgr
    k = max(0.0, min(1.0, ov.intensity * ov.opacity))
    h, w = frame_bgr.shape[:2]

    if preset == "cinematic_bars":
        bar = max(2, int(round(h * 0.12 * k)))
        out = frame_bgr.copy()
        out[:bar, :] = 0
        out[-bar:, :] = 0
        return out

    if preset == "vignette_frame":
        mask = _vignette_mask(w, h)
        img = frame_bgr.astype(np.float32) * (1.0 - mask * (0.75 * k))
        return np.clip(img, 0, 255).astype(np.uint8)

    if preset == "warm_glow":
        img = frame_bgr.astype(np.float32)
        img[..., 2] += 28.0 * k
        img[..., 1] += 10.0 * k
        img[..., 0] -= 14.0 * k
        return np.clip(img, 0, 255).astype(np.uint8)

    if preset == "cool_tint":
        img = frame_bgr.astype(np.float32)
        img[..., 0] += 26.0 * k
        img[..., 1] += 8.0 * k
        img[..., 2] -= 14.0 * k
        return np.clip(img, 0, 255).astype(np.uint8)

    if preset == "grain":
        seed = int(time_sec * 30.0) & 0xFFFF
        rng = np.random.default_rng(seed)
        noise = rng.normal(0.0, 14.0 * k, (h, w, 1)).astype(np.float32)
        img = frame_bgr.astype(np.float32) + noise
        return np.clip(img, 0, 255).astype(np.uint8)

    return frame_bgr


class OverlayCompositor:
    """Caches overlay sprites for a render pass and composites active overlays per frame."""

    def __init__(self, overlays: list[OverlaySpec], project_dir: Path, target_w: int, target_h: int) -> None:
        self.overlays = overlays
        self.target_w = target_w
        self.target_h = target_h
        self._sprites: dict[str, np.ndarray] = {}

        for ov in overlays:
            if ov.kind == "text":
                self._sprites[ov.id] = _build_text_sprite(ov, target_w, target_h)
            elif ov.kind == "image" and ov.filename:
                img_path = project_dir / "uploads" / ov.filename
                spr = _load_image_sprite(img_path, ov, target_w)
                if spr is not None:
                    self._sprites[ov.id] = spr

    def apply(self, frame_bgr: np.ndarray, time_sec: float) -> np.ndarray:
        if not self.overlays:
            return frame_bgr
        out = frame_bgr
        for ov in self.overlays:
            if not (ov.startTime <= time_sec <= ov.endTime):
                continue

            if ov.kind == "filter":
                out = _apply_filter_overlay(out, ov, time_sec)
                continue

            spr = self._sprites.get(ov.id)
            if spr is None:
                continue

            local_t = time_sec - ov.startTime
            dur = max(0.1, ov.endTime - ov.startTime)
            fade_dur = min(0.25, dur * 0.3)

            alpha_mul = ov.opacity
            scale_mul = 1.0
            dy_off = 0.0

            if ov.animation == "fade" and fade_dur > 0.01:
                if local_t < fade_dur:
                    alpha_mul *= local_t / fade_dur
                elif (ov.endTime - time_sec) < fade_dur:
                    alpha_mul *= max(0.0, (ov.endTime - time_sec) / fade_dur)
            elif ov.animation == "pop" and fade_dur > 0.01:
                if local_t < fade_dur:
                    e = ease_progress(local_t / fade_dur, "ease_out")
                    scale_mul = 0.65 + 0.38 * e
                    alpha_mul *= min(1.0, (local_t / fade_dur) * 1.4)
            elif ov.animation == "slide_up" and fade_dur > 0.01:
                if local_t < fade_dur:
                    e = ease_progress(local_t / fade_dur, "ease_out")
                    dy_off = (1.0 - e) * 0.06
                    alpha_mul *= local_t / fade_dur

            if out is frame_bgr:
                out = out.copy()
            _composite_bgra(
                out,
                spr,
                ov.x,
                ov.y + dy_off,
                scale_mul,
                ov.rotation,
                alpha_mul,
            )
        return out
