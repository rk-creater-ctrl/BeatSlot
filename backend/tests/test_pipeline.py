"""End-to-end verification tests for offline CV tracing, slot replacement, and MP4 rendering."""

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
from app.models import RenderRequest, SlotReplacement
from app.renderer import render_template_to_mp4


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


def _parse_ndjson_final(text: str) -> dict:
    events = [json.loads(line) for line in text.splitlines() if line.strip()]
    done_events = [e for e in events if e.get("status") == "done"]
    assert done_events, f"No done event in NDJSON stream: {events}"
    return done_events[-1]


def test_analyze_and_render_roundtrip(temp_project_dir: Path):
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

    for slot in template.slots:
        thumb_file = temp_project_dir / "thumbnails" / f"slot_{slot.index + 1}.jpg"
        assert thumb_file.exists()

    uploads_dir = temp_project_dir / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)
    p1 = uploads_dir / "photo1.jpg"
    p2 = uploads_dir / "photo2.jpg"
    _write_test_photo(p1, (30, 80, 200))
    _write_test_photo(p2, (200, 120, 30))

    template.slots[0].replacement = SlotReplacement(
        filename="photo1.jpg",
        mediaType="image",
        url="/api/projects/test_proj/files/uploads/photo1.jpg",
    )
    template.slots[1].replacement = SlotReplacement(
        filename="photo2.jpg",
        mediaType="image",
        url="/api/projects/test_proj/files/uploads/photo2.jpg",
    )

    out_mp4 = temp_project_dir / "rendered_output.mp4"
    render_template_to_mp4(
        template=template,
        project_dir=temp_project_dir,
        source_video_path=source_mp4,
        output_mp4_path=out_mp4,
        req=RenderRequest(audioMode="reference", maxWidth=540),
    )

    assert out_mp4.exists() and out_mp4.stat().st_size > 10_000
    out_meta = probe_video(out_mp4)
    assert out_meta["width"] == 540
    assert out_meta["height"] == 960
    assert out_meta["hasAudio"] is True
    assert abs(out_meta["duration"] - template.meta.duration) < 0.35


def test_api_health_and_spa():
    client = TestClient(app)
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["ffmpeg"] is True
    assert "blobEnabled" in body


def test_api_demo_bulk_replace_and_streaming_export(temp_project_dir: Path):
    client = TestClient(app)
    demo_res = client.post("/api/projects/demo")
    assert demo_res.status_code == 200
    done = _parse_ndjson_final(demo_res.text)
    project_id = done["projectId"]
    template = done["template"]
    assert len(template["slots"]) >= 3

    try:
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
        updated = bulk_res.json()
        assert updated["slots"][0]["replacement"]["mediaType"] == "image"
        assert updated["slots"][1]["replacement"]["mediaType"] == "image"

        render_res = client.post(
            f"/api/projects/{project_id}/render",
            json={"audioMode": "reference", "maxWidth": 540},
        )
        assert render_res.status_code == 200
        render_done = _parse_ndjson_final(render_res.text)
        assert render_done["downloadUrl"] == f"/api/projects/{project_id}/download"

        dl = client.get(render_done["downloadUrl"])
        assert dl.status_code == 200
        assert dl.headers["content-type"].startswith("video/mp4")
        assert len(dl.content) > 10_000
    finally:
        client.delete(f"/api/projects/{project_id}")
