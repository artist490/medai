"""Роутер чата с ИИ-ассистентом (DeepSeek через PlusVibe, function calling).

Диалоги: у каждого пользователя несколько диалогов; ответ модели получает историю
только своего диалога. Подтверждаемые действия (запись в дневник, замер) сохраняются
как предложения и выполняются только по кнопке пациента.
"""
import json
import sqlite3
import time
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from .. import auth, config
from ..database import get_db
from ..schemas import MeasurementIn, SymptomNoteIn
from ..services import chat_agent
from ..services.audit import record
from . import measurements, symptom_notes

router = APIRouter(prefix="/api/chat", tags=["chat"])

# Каждый вызов чата — платный LLM-запрос (до 6 раундов инструментов).
# Лимит на пользователя: как брутфорс-гвард в routers/auth.py (in-memory,
# для локального деплоя клиники достаточно).
CHAT_MAX_SENDS = 20
CHAT_WINDOW = 3600
_CHAT_SENDS: dict[int, list[float]] = {}

DEFAULT_TITLE = "Новый диалог"
TITLE_MAX = 60


def _chat_blocked(user_id: int) -> bool:
    now = time.time()
    fresh = [t for t in _CHAT_SENDS.get(user_id, []) if now - t < CHAT_WINDOW]
    _CHAT_SENDS[user_id] = fresh
    return len(fresh) >= CHAT_MAX_SENDS


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    conversation_id: Optional[int] = None
    mode: str = Field(default="default", max_length=20)
    # id документов из POST /api/documents, которые пациент прикрепил к сообщению
    attachment_ids: list[int] = Field(default_factory=list, max_length=5)


class ConversationIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)


def _title_from(text: str) -> str:
    flat = " ".join(text.split())
    return flat if len(flat) <= TITLE_MAX else flat[:TITLE_MAX - 1].rstrip() + "…"


def _like(query: str) -> str:
    escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _own_conversation(db: sqlite3.Connection, user_id: int, conversation_id: int) -> sqlite3.Row:
    row = db.execute(
        "SELECT * FROM chat_conversations WHERE id = ? AND user_id = ?",
        (conversation_id, user_id),
    ).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Диалог не найден")
    return row


def _conversation_payload(row: sqlite3.Row) -> dict:
    preview = row["preview"] if "preview" in row.keys() else None
    return {
        "id": row["id"],
        "title": row["title"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "preview": (preview or "")[:120] if preview else None,
    }


def _action_views(db: sqlite3.Connection, user_id: int, ids: list[int]) -> dict[int, dict]:
    """Актуальный статус действий: истёкшие ожидающие показываются как expired."""
    if not ids:
        return {}
    marks = ", ".join("?" for _ in ids)
    rows = db.execute(
        f"""SELECT id, kind, payload, expires_at,
                   CASE WHEN status = 'pending' AND expires_at <= datetime('now', 'localtime')
                        THEN 'expired' ELSE status END AS status
            FROM chat_actions WHERE user_id = ? AND id IN ({marks})""",
        (user_id, *ids),
    ).fetchall()
    return {r["id"]: chat_agent.action_view(r) for r in rows}


def _attachments(db: sqlite3.Connection, user: sqlite3.Row, ids: list[int]) -> list[dict]:
    """Документы, прикреплённые к сообщению: только свои и только для пациента."""
    if not ids:
        return []
    if user["role"] == "doctor":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Вложения доступны пациентам")
    unique = list(dict.fromkeys(ids))
    marks = ",".join("?" * len(unique))
    rows = db.execute(
        f"SELECT id, title, mime FROM documents WHERE user_id = ? AND id IN ({marks})",
        (user["id"], *unique),
    ).fetchall()
    found = {r["id"]: {"id": r["id"], "title": r["title"], "mime": r["mime"]} for r in rows}
    if len(found) != len(unique):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Файл не найден — загрузите его заново")
    return [found[i] for i in unique]


def _model_text(content: str, meta_raw: Optional[str]) -> str:
    """Текст сообщения для модели: к сообщению с файлами добавляем пометку с их id."""
    docs = json.loads(meta_raw).get("attachments") if meta_raw else None
    return f"{content}\n\n{chat_agent.attachments_note(docs)}" if docs else content


def _messages_payload(db: sqlite3.Connection, user_id: int, rows: list[sqlite3.Row]) -> list[dict]:
    all_ids: list[int] = []
    metas: dict[int, dict] = {}
    for r in rows:
        if r["meta"]:
            meta = json.loads(r["meta"])
            metas[r["id"]] = meta
            all_ids.extend(meta.get("action_ids", []))
    views = _action_views(db, user_id, all_ids)
    items = []
    for r in rows:
        meta = metas.get(r["id"], {})
        items.append({
            "id": r["id"],
            "role": r["role"],
            "content": r["content"],
            "created_at": r["created_at"],
            "tools_used": meta.get("tools_used", []),
            "charts": meta.get("charts", []),
            "suggestions": meta.get("suggestions", []),
            "attachments": meta.get("attachments", []),
            "actions": [views[i] for i in meta.get("action_ids", []) if i in views],
        })
    return items


def _conversation_messages(db: sqlite3.Connection, user_id: int, conversation_id: int) -> list[dict]:
    rows = db.execute(
        """SELECT id, role, content, created_at, meta FROM chat_messages
           WHERE user_id = ? AND conversation_id = ? ORDER BY id DESC LIMIT 200""",
        (user_id, conversation_id),
    ).fetchall()
    return _messages_payload(db, user_id, list(reversed(rows)))


@router.get("/conversations")
def list_conversations(
    q: str = Query(default="", max_length=100),
    user: sqlite3.Row = Depends(auth.get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Диалоги пользователя, свежие сверху. q — поиск по заголовку и тексту сообщений."""
    query = q.strip()
    sql = """SELECT c.id, c.title, c.created_at, c.updated_at,
                    (SELECT content FROM chat_messages m WHERE m.conversation_id = c.id
                     ORDER BY m.id DESC LIMIT 1) AS preview
             FROM chat_conversations c WHERE c.user_id = ?"""
    params: list[object] = [user["id"]]
    if query:
        sql += (" AND (c.title LIKE ? ESCAPE '\\' OR c.id IN (SELECT conversation_id FROM chat_messages "
                "WHERE user_id = ? AND content LIKE ? ESCAPE '\\'))")
        params += [_like(query), user["id"], _like(query)]
    sql += " ORDER BY c.updated_at DESC, c.id DESC LIMIT 100"
    rows = db.execute(sql, params).fetchall()
    return {"items": [_conversation_payload(r) for r in rows]}


@router.post("/conversations", status_code=201)
def create_conversation(
    user: sqlite3.Row = Depends(auth.get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    cursor = db.execute("INSERT INTO chat_conversations (user_id) VALUES (?)", (user["id"],))
    db.commit()  # см. комментарий в routers/auth.py register
    row = db.execute("SELECT *, NULL AS preview FROM chat_conversations WHERE id = ?",
                     (cursor.lastrowid,)).fetchone()
    return _conversation_payload(row)


@router.get("/conversations/{conversation_id}")
def get_conversation(
    conversation_id: int,
    user: sqlite3.Row = Depends(auth.get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    row = _own_conversation(db, user["id"], conversation_id)
    return {"conversation": _conversation_payload(row),
            "items": _conversation_messages(db, user["id"], conversation_id)}


@router.patch("/conversations/{conversation_id}")
def rename_conversation(
    conversation_id: int,
    data: ConversationIn,
    user: sqlite3.Row = Depends(auth.get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    _own_conversation(db, user["id"], conversation_id)
    title = " ".join(data.title.split())
    if not title:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Укажите название диалога")
    db.execute("UPDATE chat_conversations SET title = ? WHERE id = ? AND user_id = ?",
               (title, conversation_id, user["id"]))
    db.commit()  # см. комментарий в routers/auth.py register
    row = db.execute("SELECT *, NULL AS preview FROM chat_conversations WHERE id = ?",
                     (conversation_id,)).fetchone()
    return _conversation_payload(row)


@router.delete("/conversations/{conversation_id}", status_code=204)
def delete_conversation(
    conversation_id: int,
    user: sqlite3.Row = Depends(auth.get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    _own_conversation(db, user["id"], conversation_id)
    db.execute("DELETE FROM chat_actions WHERE conversation_id = ? AND user_id = ?",
               (conversation_id, user["id"]))
    db.execute("DELETE FROM chat_conversations WHERE id = ? AND user_id = ?",
               (conversation_id, user["id"]))
    db.commit()  # см. комментарий в routers/auth.py register
    return None


@router.post("/send")
def send(
    data: ChatIn,
    user: sqlite3.Row = Depends(auth.get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    message = data.message.strip()
    if not message:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Напишите вопрос")
    role = "doctor" if user["role"] == "doctor" else "patient"
    mode = chat_agent.CHAT_MODES.get(data.mode)
    if mode is None or role not in mode["roles"]:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Режим недоступен для вашего кабинета")
    attachments = _attachments(db, user, data.attachment_ids)
    if _chat_blocked(user["id"]):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS,
                            "Слишком много сообщений ассистенту — подождите час")
    _CHAT_SENDS.setdefault(user["id"], []).append(time.time())

    if data.conversation_id is None:
        cursor = db.execute("INSERT INTO chat_conversations (user_id, title) VALUES (?, ?)",
                            (user["id"], DEFAULT_TITLE))
        conversation = _own_conversation(db, user["id"], int(cursor.lastrowid or 0))
    else:
        conversation = _own_conversation(db, user["id"], data.conversation_id)
    conversation_id = conversation["id"]

    user_meta = {"attachments": attachments} if attachments else None
    db.execute(
        "INSERT INTO chat_messages (user_id, conversation_id, role, content, meta) VALUES (?, ?, 'user', ?, ?)",
        (user["id"], conversation_id, message,
         json.dumps(user_meta, ensure_ascii=False) if user_meta else None),
    )
    history_rows = db.execute(
        """SELECT role, content, meta FROM chat_messages
           WHERE user_id = ? AND conversation_id = ? ORDER BY id DESC LIMIT ?""",
        (user["id"], conversation_id, chat_agent.HISTORY_LIMIT),
    ).fetchall()
    history = [{"role": r["role"], "content": _model_text(r["content"], r["meta"])}
               for r in reversed(history_rows)]

    result = chat_agent.run(db, user, history, conversation_id, mode=data.mode)
    if result is None:
        # Разные причины — разные подсказки пациенту/врачу
        if not config.llm_enabled():
            reply = ("ИИ-чат недоступен: ключ нейросети не настроен "
                     "(backend/.env → LLM_API_KEY). Замеры делайте в одно "
                     "и то же время и следите за самочувствием.")
        else:
            reply = ("ИИ-чат временно недоступен — проверьте подключение "
                     "к нейросети и баланс. Пока ответить могу только общими "
                     "советами: замеры делайте в одно и то же время и следите "
                     "за самочувствием.")
        result = {"reply": reply, "tools_used": [], "charts": [], "actions": [],
                  "suggestions": chat_agent._suggestions(
                      "doctor" if user["role"] == "doctor" else "patient", [], [])}

    meta = {
        "tools_used": result["tools_used"],
        "charts": result["charts"],
        "suggestions": result["suggestions"],
        "action_ids": [a["id"] for a in result["actions"]],
    }
    cursor = db.execute(
        "INSERT INTO chat_messages (user_id, conversation_id, role, content, meta) "
        "VALUES (?, ?, 'assistant', ?, ?)",
        (user["id"], conversation_id, result["reply"], json.dumps(meta, ensure_ascii=False)),
    )
    title = conversation["title"]
    if title == DEFAULT_TITLE:
        title = _title_from(message)
    db.execute("UPDATE chat_conversations SET title = ?, updated_at = datetime('now', 'localtime') "
               "WHERE id = ?", (title, conversation_id))
    db.commit()  # см. комментарий в routers/auth.py register

    return {
        "conversation": {"id": conversation_id, "title": title},
        "message_id": cursor.lastrowid,
        "reply": result["reply"],
        "tools_used": result["tools_used"],
        "charts": result["charts"],
        "suggestions": result["suggestions"],
        "actions": result["actions"],
        "model": config.CHAT_MODEL,
    }


@router.get("/history")
def history(
    user: sqlite3.Row = Depends(auth.get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Переписка последнего диалога (совместимость со старым клиентом)."""
    row = db.execute(
        "SELECT id FROM chat_conversations WHERE user_id = ? "
        "ORDER BY updated_at DESC, id DESC LIMIT 1",
        (user["id"],),
    ).fetchone()
    if row is None:
        return {"items": [], "conversation_id": None}
    return {"items": _conversation_messages(db, user["id"], row["id"]),
            "conversation_id": row["id"]}


def _pending_action(db: sqlite3.Connection, user_id: int, action_id: int) -> sqlite3.Row:
    row = db.execute("SELECT * FROM chat_actions WHERE id = ? AND user_id = ?",
                     (action_id, user_id)).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Действие не найдено")
    return row


@router.post("/actions/{action_id}/confirm")
def confirm_action(
    action_id: int,
    user: sqlite3.Row = Depends(auth.get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Пациент подтвердил предложенную ассистентом запись. Одноразово, в срок."""
    if user["role"] != "patient":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Действия доступны пациентам")
    row = _pending_action(db, user["id"], action_id)
    if row["status"] != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, "Действие уже обработано")
    claimed = db.execute(
        "UPDATE chat_actions SET status = 'confirmed' WHERE id = ? AND user_id = ? "
        "AND status = 'pending' AND expires_at > datetime('now', 'localtime')",
        (action_id, user["id"]),
    )
    if claimed.rowcount != 1:
        db.execute("UPDATE chat_actions SET status = 'expired' WHERE id = ? AND status = 'pending'",
                   (action_id,))
        db.commit()
        raise HTTPException(status.HTTP_410_GONE, "Срок подтверждения истёк — попросите ассистента снова")

    payload = json.loads(row["payload"])
    try:
        # Обработчики сами коммитят: статус и запись сохраняются вместе.
        if row["kind"] == "symptom_note":
            saved = symptom_notes.add_note(SymptomNoteIn(**payload), user=user, db=db)
            result_id = saved["id"]
        else:
            saved = measurements.create_measurement(MeasurementIn(**payload), user=user, db=db)
            result_id = saved.get("id") if isinstance(saved, dict) else None
    except Exception:
        db.rollback()  # статус вернётся в pending, пациент сможет повторить
        raise
    db.execute("UPDATE chat_actions SET result_id = ? WHERE id = ?", (result_id, action_id))
    record(db, "chat.action_confirm", user_id=user["id"], entity="chat_action",
           entity_id=action_id, details={"kind": row["kind"]})
    db.commit()  # см. комментарий в routers/auth.py register
    return {"id": action_id, "status": "confirmed", "result_id": result_id}


@router.post("/actions/{action_id}/cancel")
def cancel_action(
    action_id: int,
    user: sqlite3.Row = Depends(auth.get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    _pending_action(db, user["id"], action_id)
    cancelled = db.execute(
        "UPDATE chat_actions SET status = 'cancelled' WHERE id = ? AND user_id = ? AND status = 'pending'",
        (action_id, user["id"]),
    )
    if cancelled.rowcount != 1:
        raise HTTPException(status.HTTP_409_CONFLICT, "Действие уже обработано")
    db.commit()  # см. комментарий в routers/auth.py register
    return {"id": action_id, "status": "cancelled"}


@router.delete("", status_code=204)
def clear(
    user: sqlite3.Row = Depends(auth.get_current_user),
    db: sqlite3.Connection = Depends(get_db),
):
    """Очистить все диалоги пользователя (сообщения и предложения действий)."""
    db.execute("DELETE FROM chat_actions WHERE user_id = ?", (user["id"],))
    db.execute("DELETE FROM chat_conversations WHERE user_id = ?", (user["id"],))
    db.commit()  # см. комментарий в routers/auth.py register
    return None
