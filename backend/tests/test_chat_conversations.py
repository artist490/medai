"""Диалоги чата, графики, подтверждаемые действия ассистента."""
import json
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest
from fastapi.testclient import TestClient

from app import config, database
from app.main import app
from app.routers import chat as chat_router
from app.services import chat_agent
from app.services import llm as llm_service


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATABASE_PATH", tmp_path / "test.db")
    monkeypatch.setattr(chat_router, "_CHAT_SENDS", {})
    database.init_db()
    with TestClient(app, headers={"X-Client-Type": "api"}) as c:
        yield c


def _patient(client: TestClient, email: str) -> tuple[dict, int]:
    resp = client.post("/api/auth/register", json={
        "email": email, "password": "test-password-2026", "name": "Тест", "branch_id": 1,
    })
    assert resp.status_code == 201, resp.text
    session = resp.json()
    return {"Authorization": f"Bearer {session['token']}"}, _user_id(email)


def _user_id(email: str) -> int:
    db = sqlite3.connect(config.DATABASE_PATH)
    try:
        return db.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()[0]
    finally:
        db.close()


def _sql(query: str, params: tuple = ()) -> list:
    db = sqlite3.connect(config.DATABASE_PATH)
    try:
        rows = db.execute(query, params).fetchall()
        db.commit()
        return rows
    finally:
        db.close()


class _MockLLM:
    def __init__(self, script: list[dict]):
        self.script = list(script)
        self.calls: list[dict] = []

    def __call__(self, payload: dict):
        self.calls.append(payload)
        return self.script.pop(0) if self.script else {"content": "ок"}


def _tool(name: str, args: dict | None = None, call_id: str = "c1") -> dict:
    return {"role": "assistant", "content": None, "tool_calls": [{
        "id": call_id, "type": "function",
        "function": {"name": name, "arguments": json.dumps(args or {})},
    }]}


def _text(content: str) -> dict:
    return {"role": "assistant", "content": content}


def _script(monkeypatch, *messages: dict) -> _MockLLM:
    mock = _MockLLM(list(messages))
    monkeypatch.setattr(llm_service, "chat_completion", mock)
    monkeypatch.setattr(config, "LLM_API_KEY", "test-key", raising=False)
    return mock


def _send(client, headers, text: str, conversation_id: int | None = None):
    body = {"message": text}
    if conversation_id is not None:
        body["conversation_id"] = conversation_id
    resp = client.post("/api/chat/send", json=body, headers=headers)
    assert resp.status_code == 200, resp.text
    return resp.json()


class TestConversations:
    def test_send_creates_titled_conversation(self, client, monkeypatch):
        headers, _ = _patient(client, "conv1@example.com")
        _script(monkeypatch, _text("Привет!"))
        data = _send(client, headers, "Как мне снизить давление при стрессе  и тревоге?")
        conv = data["conversation"]
        assert conv["title"] == "Как мне снизить давление при стрессе и тревоге?"
        listing = client.get("/api/chat/conversations", headers=headers).json()["items"]
        assert [c["id"] for c in listing] == [conv["id"]]
        assert listing[0]["preview"] == "Привет!"

    def test_history_is_scoped_to_conversation(self, client, monkeypatch):
        headers, _ = _patient(client, "conv2@example.com")
        _script(monkeypatch, _text("ответ первому"))
        first = _send(client, headers, "Первый диалог про сон")["conversation"]["id"]
        mock = _script(monkeypatch, _text("ответ второму"))
        _send(client, headers, "Второй диалог про шаги", conversation_id=None)
        # Во второй диалог LLM не должен получить реплики из первого
        contents = [m["content"] for m in mock.calls[0]["messages"] if m["role"] == "user"]
        assert contents == ["Второй диалог про шаги"]
        detail = client.get(f"/api/chat/conversations/{first}", headers=headers).json()
        assert [m["content"] for m in detail["items"]] == ["Первый диалог про сон", "ответ первому"]

    def test_other_user_cannot_read_or_change_conversation(self, client, monkeypatch):
        owner, _ = _patient(client, "owner@example.com")
        intruder, _ = _patient(client, "intruder@example.com")
        _script(monkeypatch, _text("ок"))
        conv_id = _send(client, owner, "Личное")["conversation"]["id"]
        assert client.get(f"/api/chat/conversations/{conv_id}", headers=intruder).status_code == 404
        assert client.patch(f"/api/chat/conversations/{conv_id}", json={"title": "x"},
                            headers=intruder).status_code == 404
        assert client.delete(f"/api/chat/conversations/{conv_id}", headers=intruder).status_code == 404
        # Ответ на чужой диалог тоже запрещён
        resp = client.post("/api/chat/send", json={"message": "hi", "conversation_id": conv_id},
                           headers=intruder)
        assert resp.status_code == 404

    def test_rename_search_and_delete(self, client, monkeypatch):
        headers, _ = _patient(client, "conv3@example.com")
        _script(monkeypatch, _text("про давление"))
        conv_id = _send(client, headers, "Давление утром")["conversation"]["id"]
        renamed = client.patch(f"/api/chat/conversations/{conv_id}", json={"title": "Утренние замеры"},
                               headers=headers)
        assert renamed.json()["title"] == "Утренние замеры"
        found = client.get("/api/chat/conversations", params={"q": "давлен"}, headers=headers).json()
        assert [c["id"] for c in found["items"]] == [conv_id]
        assert client.get("/api/chat/conversations", params={"q": "100%"},
                          headers=headers).json()["items"] == []
        assert client.delete(f"/api/chat/conversations/{conv_id}", headers=headers).status_code == 204
        assert client.get("/api/chat/conversations", headers=headers).json()["items"] == []


class TestCharts:
    def test_show_chart_returns_points_and_summary(self, client, monkeypatch):
        headers, user_id = _patient(client, "chart1@example.com")
        _sql("INSERT INTO measurements (user_id, systolic) VALUES (?, ?)", (user_id, 120))
        _sql("INSERT INTO measurements (user_id, systolic) VALUES (?, ?)", (user_id, 140))
        mock = _script(monkeypatch, _tool("show_chart", {"metric": "systolic", "days": 30}),
                       _text("Давление выросло."))
        data = _send(client, headers, "Покажи давление за месяц")
        assert len(data["charts"]) == 1
        chart = data["charts"][0]
        assert chart["metric"] == "systolic" and len(chart["points"]) == 2
        tool_result = json.loads(mock.calls[1]["messages"][-1]["content"])
        assert tool_result["min"] == 120 and tool_result["max"] == 140
        assert data["tools_used"] == ["show_chart"]

    def test_unknown_metric_is_rejected(self, client, monkeypatch):
        headers, _ = _patient(client, "chart2@example.com")
        mock = _script(monkeypatch, _tool("show_chart", {"metric": "systolic; DROP TABLE users"}),
                       _text("Не могу."))
        data = _send(client, headers, "Нарисуй что-нибудь")
        assert data["charts"] == []
        assert "неизвестный показатель" in mock.calls[1]["messages"][-1]["content"]
        assert _sql("SELECT COUNT(*) FROM users")[0][0] >= 1


class TestConfirmedActions:
    def test_measurement_saved_only_after_confirmation(self, client, monkeypatch):
        headers, user_id = _patient(client, "act1@example.com")
        _script(monkeypatch,
                _tool("propose_measurement", {"systolic": 130, "diastolic": 85}),
                _text("Подтвердите запись."))
        data = _send(client, headers, "Давление 130 на 85")
        assert len(data["actions"]) == 1
        action = data["actions"][0]
        assert action["status"] == "pending" and action["kind"] == "measurement"
        assert "130" in action["label"]
        # До подтверждения замер не записан
        assert _sql("SELECT COUNT(*) FROM measurements WHERE user_id = ?", (user_id,))[0][0] == 0

        resp = client.post(f"/api/chat/actions/{action['id']}/confirm", headers=headers)
        assert resp.status_code == 200, resp.text
        assert resp.json()["status"] == "confirmed"
        assert _sql("SELECT systolic, diastolic FROM measurements WHERE user_id = ?",
                    (user_id,))[0] == (130, 85)

        again = client.post(f"/api/chat/actions/{action['id']}/confirm", headers=headers)
        assert again.status_code == 409
        assert _sql("SELECT COUNT(*) FROM measurements WHERE user_id = ?", (user_id,))[0][0] == 1

    def test_symptom_note_confirm_and_cancel(self, client, monkeypatch):
        headers, user_id = _patient(client, "act2@example.com")
        _script(monkeypatch,
                _tool("propose_symptom_note", {"wellbeing": 2, "text": "Болела голова"}, "a"),
                _text("Записать?"))
        first = _send(client, headers, "Голова болит, самочувствие 2")["actions"][0]
        cancel = client.post(f"/api/chat/actions/{first['id']}/cancel", headers=headers)
        assert cancel.json()["status"] == "cancelled"
        assert _sql("SELECT COUNT(*) FROM symptom_notes WHERE user_id = ?", (user_id,))[0][0] == 0

        _script(monkeypatch,
                _tool("propose_symptom_note", {"wellbeing": 3, "text": "Лучше"}, "b"),
                _text("Записать?"))
        second = _send(client, headers, "Самочувствие 3, лучше")["actions"][0]
        ok = client.post(f"/api/chat/actions/{second['id']}/confirm", headers=headers)
        assert ok.status_code == 200, ok.text
        assert _sql("SELECT wellbeing, text FROM symptom_notes WHERE user_id = ?",
                    (user_id,))[0] == (3, "Лучше")

    def test_expired_action_cannot_be_confirmed(self, client, monkeypatch):
        headers, user_id = _patient(client, "act3@example.com")
        _script(monkeypatch, _tool("propose_measurement", {"pulse": 70}), _text("Записать?"))
        action = _send(client, headers, "Пульс 70")["actions"][0]
        _sql("UPDATE chat_actions SET expires_at = datetime('now', 'localtime', '-1 minute') WHERE id = ?",
             (action["id"],))
        resp = client.post(f"/api/chat/actions/{action['id']}/confirm", headers=headers)
        assert resp.status_code == 410
        assert _sql("SELECT COUNT(*) FROM measurements WHERE user_id = ?", (user_id,))[0][0] == 0

    def test_confirmation_is_owner_only(self, client, monkeypatch):
        owner, _ = _patient(client, "act4@example.com")
        intruder, _ = _patient(client, "act5@example.com")
        _script(monkeypatch, _tool("propose_measurement", {"pulse": 80}), _text("Записать?"))
        action = _send(client, owner, "Пульс 80")["actions"][0]
        resp = client.post(f"/api/chat/actions/{action['id']}/confirm", headers=intruder)
        assert resp.status_code == 404

    def test_invalid_measurement_is_not_proposed(self, client, monkeypatch):
        headers, _ = _patient(client, "act6@example.com")
        _script(monkeypatch, _tool("propose_measurement", {"pulse": 900}), _text("Уточните."))
        data = _send(client, headers, "Пульс 900")
        assert data["actions"] == []
        assert _sql("SELECT COUNT(*) FROM chat_actions")[0][0] == 0


class TestSuggestions:
    def test_chips_follow_used_tools(self):
        chips = chat_agent._suggestions("patient", ["show_chart"], [{"metric": "pulse"}])
        assert chips[0]["label"] == "Сравни с прошлым месяцем"
        assert all(c["send"] or c["href"] for c in chips)
        assert len(chat_agent._suggestions("patient", [], [])) == 2
        assert chat_agent._suggestions("doctor", [], [])[0]["send"]

    def test_doctor_has_no_patient_only_tools(self):
        names = {t["function"]["name"] for t in chat_agent.DOCTOR_TOOLS}
        assert not names & chat_agent.PATIENT_ONLY_TOOLS


def test_clear_removes_conversations_and_actions(client, monkeypatch):
    headers, _ = _patient(client, "clear1@example.com")
    _script(monkeypatch, _tool("propose_measurement", {"pulse": 75}), _text("ок"))
    _send(client, headers, "Пульс 75")
    assert client.delete("/api/chat", headers=headers).status_code == 204
    assert client.get("/api/chat/conversations", headers=headers).json()["items"] == []
    assert _sql("SELECT COUNT(*) FROM chat_actions")[0][0] == 0
    assert client.get("/api/chat/history", headers=headers).json() == {
        "items": [], "conversation_id": None}


def _document(email: str, title: str) -> int:
    user_id = _user_id(email)
    db = sqlite3.connect(config.DATABASE_PATH)
    try:
        cur = db.execute(
            "INSERT INTO documents (user_id, title, filename, mime, size, data) "
            "VALUES (?, ?, 'scan.png', 'image/png', 8, ?)", (user_id, title, b"\x89PNG\r\n\x1a\n"))
        db.commit()
        return int(cur.lastrowid or 0)
    finally:
        db.close()


class TestModesAndAttachments:
    def test_mode_hint_is_added_to_system_prompt(self, client, monkeypatch):
        headers, _ = _patient(client, "mode1@example.com")
        mock = _script(monkeypatch, _text("коротко"))
        resp = client.post("/api/chat/send", json={"message": "Как сон?", "mode": "brief"}, headers=headers)
        assert resp.status_code == 200, resp.text
        assert "не больше трёх предложений" in mock.calls[0]["messages"][0]["content"]

    def test_unknown_mode_is_rejected(self, client, monkeypatch):
        headers, _ = _patient(client, "mode2@example.com")
        resp = client.post("/api/chat/send", json={"message": "привет", "mode": "root"}, headers=headers)
        assert resp.status_code == 422
        assert client.get("/api/chat/conversations", headers=headers).json()["items"] == []

    def test_attachment_is_stored_and_passed_to_model(self, client, monkeypatch):
        headers, _ = _patient(client, "att1@example.com")
        doc_id = _document("att1@example.com", "Анализ крови")
        mock = _script(monkeypatch, _text("вижу бланк"), _text("по бланку всё в норме"))
        first = client.post("/api/chat/send", json={
            "message": "Посмотри анализ", "attachment_ids": [doc_id], "mode": "documents",
        }, headers=headers)
        assert first.status_code == 200, first.text
        conv_id = first.json()["conversation"]["id"]
        # Модель видит id документа в сообщении пользователя
        user_text = [m["content"] for m in mock.calls[0]["messages"] if m["role"] == "user"][-1]
        assert f"id={doc_id}" in user_text and "read_my_document" in user_text
        # В ленте сообщение хранит вложение для отображения
        detail = client.get(f"/api/chat/conversations/{conv_id}", headers=headers).json()
        assert detail["items"][0]["attachments"] == [{"id": doc_id, "title": "Анализ крови", "mime": "image/png"}]
        # В следующей реплике пометка о файле сохраняется для модели
        client.post("/api/chat/send", json={"message": "А что с гемоглобином?", "conversation_id": conv_id},
                    headers=headers)
        history = [m["content"] for m in mock.calls[1]["messages"] if m["role"] == "user"]
        assert f"id={doc_id}" in history[0]

    def test_foreign_or_missing_attachment_is_rejected(self, client, monkeypatch):
        owner, _ = _patient(client, "att2@example.com")
        intruder, _ = _patient(client, "att3@example.com")
        foreign_id = _document("att2@example.com", "Чужой бланк")
        _script(monkeypatch, _text("ок"))
        resp = client.post("/api/chat/send", json={"message": "смотри", "attachment_ids": [foreign_id]},
                           headers=intruder)
        assert resp.status_code == 422
        assert client.post("/api/chat/send", json={"message": "смотри", "attachment_ids": [999999]},
                           headers=owner).status_code == 422
        assert client.get("/api/chat/conversations", headers=intruder).json()["items"] == []

    def test_too_many_attachments_are_rejected(self, client, monkeypatch):
        headers, _ = _patient(client, "att4@example.com")
        resp = client.post("/api/chat/send", json={"message": "все", "attachment_ids": list(range(1, 7))},
                           headers=headers)
        assert resp.status_code == 422
