"""Вход на компьютер по QR с телефона (пилот в локальной сети).

Код из QR одноразовый и живёт 2 минуты; в БД хранится только хеш; сессию
компьютер получает один раз; отключённый пользователь сессии не получает.
"""
import secrets
import sqlite3
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest
from fastapi.testclient import TestClient

from app import config, database
from app.main import app
from app.routers import auth as auth_router

CODE = "c" * 40
POLL = "p" * 40
TOKENS: list[str] = []
DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATABASE_PATH", tmp_path / "test.db")
    monkeypatch.setattr(config, "LLM_API_KEY", "")
    database.init_db()
    # Следующие два токена, которые выдаст роутер (код и секрет опроса), задаёт _start();
    # остальные вызовы (csrf при регистрации и пр.) получают настоящие случайные значения.
    real = secrets.token_urlsafe
    monkeypatch.setattr(auth_router, "secrets", SimpleNamespace(
        token_urlsafe=lambda n=32: TOKENS.pop(0) if TOKENS else real(n)))
    with TestClient(app, headers={"X-Client-Type": "api"}) as c:
        yield c


def _register(c: TestClient, email: str) -> dict:
    resp = c.post("/api/auth/register", json={
        "email": email, "password": "test-password-2026", "name": "Тест", "branch_id": 1,
    })
    assert resp.status_code == 201, resp.text
    return resp.json()


def _auth(session: dict) -> dict:
    return {"Authorization": f"Bearer {session['token']}"}


def _db() -> sqlite3.Connection:
    db = sqlite3.connect(config.DATABASE_PATH)
    db.row_factory = sqlite3.Row
    return db


def _start(c: TestClient) -> str:
    TOKENS[:] = [CODE, POLL]
    resp = c.post("/api/auth/qr/start", headers={"User-Agent": DESKTOP_UA})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["poll_token"] == POLL
    assert body["qr_svg"].lstrip().startswith("<svg") or "<svg" in body["qr_svg"]
    return body["poll_token"]


def _poll(c: TestClient, poll_token: str = POLL) -> dict:
    resp = c.post("/api/auth/qr/poll", json={"poll_token": poll_token})
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_full_flow_issues_session_once(client):
    phone = _register(client, "qr-phone@example.com")
    _start(client)
    assert _poll(client)["status"] == "pending"

    info = client.get(f"/api/auth/qr/info?code={CODE}", headers=_auth(phone))
    assert info.status_code == 200, info.text
    assert info.json()["device"] == "Chrome, Windows"

    assert client.post("/api/auth/qr/approve", json={"code": CODE},
                       headers=_auth(phone)).status_code == 200

    done = _poll(client)
    assert done["status"] == "approved"
    assert done["user"]["email"] == "qr-phone@example.com"
    desktop_token = done["token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {desktop_token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "qr-phone@example.com"

    # Повторный опрос и повторный approve сессию не дают
    assert _poll(client)["status"] == "expired"
    assert client.post("/api/auth/qr/approve", json={"code": CODE},
                       headers=_auth(phone)).status_code == 404


def test_code_stored_only_as_hash(client):
    _register(client, "qr-hash@example.com")
    _start(client)
    db = _db()
    rows = [dict(r) for r in db.execute("SELECT * FROM qr_login_requests").fetchall()]
    db.close()
    assert len(rows) == 1
    flat = " ".join(str(v) for v in rows[0].values())
    assert CODE not in flat and POLL not in flat


def test_info_and_approve_require_login(client):
    _start(client)
    assert client.get(f"/api/auth/qr/info?code={CODE}").status_code == 401
    assert client.post("/api/auth/qr/approve", json={"code": CODE}).status_code == 401
    assert _poll(client)["status"] == "pending"


def test_expired_code_cannot_be_approved(client):
    phone = _register(client, "qr-expired@example.com")
    _start(client)
    past = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
    db = _db()
    db.execute("UPDATE qr_login_requests SET expires_at = ?", (past,))
    db.commit()
    db.close()
    assert client.post("/api/auth/qr/approve", json={"code": CODE},
                       headers=_auth(phone)).status_code == 404
    assert _poll(client)["status"] == "expired"


def test_disabled_user_gets_no_session(client):
    phone = _register(client, "qr-disabled@example.com")
    _start(client)
    assert client.post("/api/auth/qr/approve", json={"code": CODE},
                       headers=_auth(phone)).status_code == 200
    db = _db()
    db.execute("UPDATE users SET disabled = 1 WHERE email = ?", ("qr-disabled@example.com",))
    db.commit()
    db.close()
    result = _poll(client)
    assert result["status"] == "expired"
    assert "token" not in result


def test_unknown_poll_token_is_expired(client):
    assert _poll(client, "x" * 40)["status"] == "expired"


def test_start_is_rate_limited_per_ip(client):
    for _ in range(30):
        auth_router._qr_start_limiter.allow("testclient")
    assert client.post("/api/auth/qr/start").status_code == 429
