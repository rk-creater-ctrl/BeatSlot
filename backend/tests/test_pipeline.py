"""End-to-end verification tests for BeatSlot CV tracing, video editor, overlays, song export, and quality presets."""

from __future__ import annotations

import io
import json
import shutil
import tempfile
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.analyzer import analyze_video_to_template
from app.analyzer.video_probe import probe_video
from app.demo_generator import generate_sample_reel
from app.main import app
from app.models import OverlaySpec, RenderRequest, SlotReplacement
from app.renderer import render_template_to_mp4
from app.renderer.exporter import compute_export_dimensions


@pytest.fixture()
def temp_project_dir():
    d = Path(tempfile.mkdtemp(prefix="vtm_test_"))
    try:
        yield d
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _write_test_photo(path: Path, color_bgr: tuple[int, int, int]) -> None:
    img = np.full((640, 360, 3), color_bgr, dtype=np.uint8)
    cv2.circle(img, (180, 320), 90, (255, 255, 255), 6)
    cv2.rectangle(img, (60, 120), (300, 520), (40, 220, 180), 4)
    cv2.imwrite(str(path), img)


def _write_sticker_png(path: Path) -> None:
    rgba = np.zeros((120, 120, 4), dtype=np.uint8)
    cv2.circle(rgba, (60, 60), 48, (50, 220, 255, 230), -1)
    cv2.imwrite(str(path), rgba)


def _parse_ndjson_final(text: str) -> dict:
    events = [json.loads(line) for line in text.splitlines() if line.strip()]
    done_events = [e for e in events if e.get("status") == "done"]
    assert done_events, f"No done event in NDJSON stream: {events}"
    return done_events[-1]


def test_quality_dimensions():
    assert compute_export_dimensions(540, 960, "360p") == (360, 640)
    assert compute_export_dimensions(540, 960, "480p") == (480, 854)
    assert compute_export_dimensions(540, 960, "1080p") == (1080, 1920)
    assert compute_export_dimensions(1920, 1080, "360p") == (640, 360)
    assert compute_export_dimensions(1920, 1080, "480p") == (854, 480)
    assert compute_export_dimensions(1920, 1080, "1080p") == (1920, 1080)


def test_analyze_and_render_with_overlays_and_fit_modes(temp_project_dir: Path):
    source_mp4 = temp_project_dir / "source.mp4"
    generate_sample_reel(source_mp4)
    assert source_mp4.exists() and source_mp4.stat().st_size > 10_000

    template = analyze_video_to_template(
        project_id="test_proj",
        project_dir=temp_project_dir,
        video_path=source_mp4,
        template_name="Sample Reel",
    )

    assert template.meta.width == 540
    assert template.meta.height == 960
    assert template.meta.hasAudio is True
    assert template.meta.bpm > 0
    assert len(template.meta.beats) >= 6
    assert len(template.slots) >= 3

    uploads_dir = temp_project_dir / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)
    p1 = uploads_dir / "photo1.jpg"
    p2 = uploads_dir / "photo2.jpg"
    sticker = uploads_dir / "sticker.png"
    _write_test_photo(p1, (30, 80, 200))
    _write_test_photo(p2, (200, 120, 30))
    _write_sticker_png(sticker)

    template.slots[0].replacement = SlotReplacement(
        filename="photo1.jpg",
        mediaType="image",
        url="/api/projects/test_proj/files/uploads/photo1.jpg",
    )
    template.slots[0].fitMode = "contain_blur"
    template.slots[0].animation.type = "bounce_zoom"
    template.slots[1].replacement = SlotReplacement(
        filename="photo2.jpg",
        mediaType="image",
        url="/api/projects/test_proj/files/uploads/photo2.jpg",
    )
    template.overlays = [
        OverlaySpec(
            id="ov_txt",
            kind="text",
            startTime=0.0,
            endTime=2.5,
            text="BeatSlot Test",
            animation="pop",
        ),
        OverlaySpec(
            id="ov_img",
            kind="image",
            startTime=0.5,
            endTime=3.0,
            filename="sticker.png",
            scale=0.25,
            animation="fade",
        ),
        OverlaySpec(
            id="ov_fx",
            kind="filter",
            startTime=0.0,
            endTime=6.0,
            filterPreset="warm_glow",
            intensity=0.4,
        ),
    ]

    out_mp4 = temp_project_dir / "rendered_360p.mp4"
    render_template_to_mp4(
        template=template,
        project_dir=temp_project_dir,
        source_video_path=source_mp4,
        output_mp4_path=out_mp4,
        req=RenderRequest(audioMode="reference", quality="360p"),
    )

    assert out_mp4.exists() and out_mp4.stat().st_size > 10_000
    out_meta = probe_video(out_mp4)
    assert out_meta["width"] == 360
    assert out_meta["height"] == 640
    assert out_meta["hasAudio"] is True
    assert abs(out_meta["duration"] - template.meta.duration) < 0.35


def test_api_health():
    client = TestClient(app)
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["ffmpeg"] is True


def test_api_editor_overlays_song_and_quality_export(temp_project_dir: Path):
    client = TestClient(app)
    demo_res = client.post("/api/projects/demo")
    assert demo_res.status_code == 200
    done = _parse_ndjson_final(demo_res.text)
    project_id = done["projectId"]
    template = done["template"]
    orig_slots = len(template["slots"])
    orig_fx = len(template["effectClips"])
    assert orig_slots >= 3
    assert orig_fx == orig_slots

    try:
        # 1. Replace slots in bulk -> Track 2 effectClips must remain intact!
        p1 = temp_project_dir / "r1.png"
        p2 = temp_project_dir / "r2.png"
        _write_test_photo(p1, (20, 150, 240))
        _write_test_photo(p2, (240, 80, 120))
        bulk_res = client.post(
            f"/api/projects/{project_id}/slots/bulk-media",
            files=[
                ("files", ("r1.png", io.BytesIO(p1.read_bytes()), "image/png")),
                ("files", ("r2.png", io.BytesIO(p2.read_bytes()), "image/png")),
            ],
        )
        assert bulk_res.status_code == 200
        assert len(bulk_res.json()["effectClips"]) == orig_fx

        # 2. Update Track 2 effectClips independently
        fx_list = bulk_res.json()["effectClips"]
        fx_list[0]["animation"]["type"] = "bounce_zoom"
        fx_res = client.put(
            f"/api/projects/{project_id}/effect-clips",
            json={"effectClips": fx_list},
        )
        assert fx_res.status_code == 200
        assert fx_res.json()["effectClips"][0]["animation"]["type"] == "bounce_zoom"

        # 2b. Atomic state sync (Undo/Redo snapshot)
        current_tpl = fx_res.json()
        sync_res = client.put(
            f"/api/projects/{project_id}/state",
            json={
                "slots": current_tpl["slots"],
                "effectClips": fx_list,
                "overlays": current_tpl.get("overlays", []),
            },
        )
        assert sync_res.status_code == 200
        assert sync_res.json()["effectClips"][0]["animation"]["type"] == "bounce_zoom"

        # Clearing a slot does NOT clear Track 2 effectClips
        slot0_id = bulk_res.json()["slots"][0]["id"]
        clr_res = client.delete(f"/api/projects/{project_id}/slots/{slot0_id}/media")
        assert clr_res.status_code == 200
        assert clr_res.json()["effectClips"][0]["animation"]["type"] == "bounce_zoom"

        # Re-upload r1 and edit clip properties
        patch_res = client.patch(
            f"/api/projects/{project_id}/slots/{slot0_id}",
            json={"fitMode": "contain_blur", "flipX": True, "speed": 1.25},
        )
        assert patch_res.status_code == 200
        assert patch_res.json()["slots"][0]["fitMode"] == "contain_blur"

        split_res = client.post(
            f"/api/projects/{project_id}/slots/split-at",
            json={"time": 0.55},
        )
        assert split_res.status_code == 200
        assert len(split_res.json()["slots"]) == orig_slots + 1

        add_res = client.post(
            f"/api/projects/{project_id}/slots/add",
            json={"afterSlotId": slot0_id, "duration": 1.2},
        )
        assert add_res.status_code == 200
        assert len(add_res.json()["slots"]) == orig_slots + 2

        # 3. Upload sticker & save overlays
        sticker = temp_project_dir / "logo.png"
        _write_sticker_png(sticker)
        stk_res = client.post(
            f"/api/projects/{project_id}/overlays/upload-image",
            files={"file": ("logo.png", io.BytesIO(sticker.read_bytes()), "image/png")},
        )
        assert stk_res.status_code == 200
        stk_data = stk_res.json()

        ov_res = client.put(
            f"/api/projects/{project_id}/overlays",
            json={
                "overlays": [
                    {
                        "id": "ov_1",
                        "kind": "text",
                        "startTime": 0.0,
                        "endTime": 2.0,
                        "text": "Hello BeatSlot",
                        "animation": "pop",
                    },
                    {
                        "id": "ov_2",
                        "kind": "image",
                        "startTime": 0.2,
                        "endTime": 2.5,
                        "imageUrl": stk_data["url"],
                        "filename": stk_data["filename"],
                        "scale": 0.25,
                    },
                ]
            },
        )
        assert ov_res.status_code == 200
        assert len(ov_res.json()["overlays"]) == 2

        # 4. Download extracted video song (MP3)
        song_res = client.get(f"/api/projects/{project_id}/download-audio?format=mp3")
        assert song_res.status_code == 200
        assert song_res.headers["content-type"].startswith("audio/mpeg")
        assert len(song_res.content) > 5_000

        # 5. Export in 480p quality
        render_res = client.post(
            f"/api/projects/{project_id}/render",
            json={"audioMode": "reference", "quality": "480p"},
        )
        assert render_res.status_code == 200
        render_done = _parse_ndjson_final(render_res.text)
        assert "quality=480p" in render_done["downloadUrl"]

        dl = client.get(render_done["downloadUrl"])
        assert dl.status_code == 200
        assert dl.headers["content-type"].startswith("video/mp4")
        assert len(dl.content) > 10_000
    finally:
        client.delete(f"/api/projects/{project_id}")
