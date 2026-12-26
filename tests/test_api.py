"""Automated API test suite for ChelvaSmart FastAPI server."""

from __future__ import annotations

import io
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import config, db
from app.main import app


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    data_dir = tmp_path / "data"
    upload_dir = data_dir / "uploads"
    data_dir.mkdir(parents=True, exist_ok=True)
    upload_dir.mkdir(parents=True, exist_ok=True)

    monkeypatch.setattr(config, "DATA_DIR", data_dir)
    monkeypatch.setattr(config, "UPLOAD_DIR", upload_dir)
    monkeypatch.setattr(config, "DB_PATH", data_dir / "test.db")
    monkeypatch.setattr(db, "DB_PATH", data_dir / "test.db")
    import app.documents as docs_mod
    monkeypatch.setattr(docs_mod, "UPLOAD_DIR", upload_dir)

    db.init_db()
    with TestClient(app) as tc:
        yield tc


def test_health_and_modes(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["server"] == "chelvasmart"
    assert body["languages"] == ["en", "ta", "si"]
    assert body["features"]["pdf_docx_rag"] is True

    modes_res = client.get("/api/modes")
    assert modes_res.status_code == 200
    mode_ids = [m["id"] for m in modes_res.json()["modes"]]
    assert mode_ids == ["funding", "ads", "budget", "content", "pitch"]


def test_static_frontend_served(client: TestClient):
    res = client.get("/")
    assert res.status_code == 200
    assert "ChelvaSmart" in res.text
    for asset in ("/styles.css", "/i18n.js", "/engine.js", "/app.js"):
        assert client.get(asset).status_code == 200


def test_calculator_endpoint(client: TestClient):
    res = client.post(
        "/api/calculator",
        json={
            "budget": 150000,
            "currency": "LKR",
            "goal": "sales",
            "cpc": 45,
            "avg_order_value": 4500,
            "meta_pct": 40,
            "google_pct": 25,
            "tiktok_pct": 20,
            "content_pct": 15,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["total_pct"] == 100
    assert data["allocations"]["meta"]["amount"] == 60000
    assert data["metrics"]["clicks"] == 3333
    assert data["metrics"]["roas"] > 0


def test_trilingual_chat_and_persistence(client: TestClient):
    # Tamil auto-detection
    r_ta = client.post(
        "/api/chat",
        json={"message": "எனது வணிகத்திற்கு LKR 500000 நிதி வழிகளை கூறுங்கள்", "mode": "funding"},
    )
    assert r_ta.status_code == 200
    ta_data = r_ta.json()
    assert ta_data["detected_lang"] == "ta"
    assert "நிதி" in ta_data["assistant_message"]["content"]

    cid = ta_data["conversation_id"]

    # Sinhala follow-up in same conversation
    r_si = client.post(
        "/api/chat",
        json={
            "conversation_id": cid,
            "message": "50000 වියදම් කර 185000 ආදායම ලැබුවොත් ROAS ගණනය කරන්න",
            "mode": "budget",
        },
    )
    assert r_si.status_code == 200
    assert r_si.json()["detected_lang"] == "si"
    assert "3.70x" in r_si.json()["assistant_message"]["content"]

    # Verify persistence
    conv = client.get(f"/api/conversations/{cid}").json()
    assert len(conv["messages"]) == 4

    # Delete conversation
    assert client.delete(f"/api/conversations/{cid}").status_code == 200
    assert client.get(f"/api/conversations/{cid}").status_code == 404


def test_document_upload_rag_and_delete(client: TestClient):
    sample = "Ceylon Spice Collective seeks LKR 450000 grant for Jaffna packaging and digital ads."
    res = client.post(
        "/api/documents",
        files={"file": ("grant_brief.txt", io.BytesIO(sample.encode("utf-8")), "text/plain")},
    )
    assert res.status_code == 200
    doc = res.json()
    assert doc["filename"] == "grant_brief.txt"
    assert doc["chunk_count"] >= 1

    # Query referencing uploaded doc
    chat_res = client.post(
        "/api/chat",
        json={"message": "How much funding does Ceylon Spice Collective seek?", "mode": "funding"},
    )
    assert chat_res.status_code == 200
    body = chat_res.json()
    assert any(t["tool"] == "documents" for t in body["tools_used"])
    assert "grant_brief.txt" in body["assistant_message"]["content"]

    assert client.delete(f"/api/documents/{doc['id']}").status_code == 200


def test_settings_update_and_test(client: TestClient):
    res = client.put(
        "/api/settings",
        json={"provider": "smart", "currency": "USD", "business_profile": "Test Brand"},
    )
    assert res.status_code == 200
    assert res.json()["currency"] == "USD"
    assert res.json()["business_profile"] == "Test Brand"

    test_res = client.post("/api/settings/test")
    assert test_res.status_code == 200
    assert test_res.json()["ok"] is True


def test_math_tool_in_chat(client: TestClient):
    res = client.post("/api/chat", json={"message": "150000 * 0.4", "mode": "budget"})
    assert res.status_code == 200
    assert "60,000" in res.json()["assistant_message"]["content"]
    assert any(t["tool"] == "calculator" for t in res.json()["tools_used"])
