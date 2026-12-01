"""Агентный чат: DeepSeek (PlusVibe, function calling) над данными пользователя.

Инструменты выполняются локально над SQLite и отдают только данные
текущего пациента (или пациентов филиала у врача). Модель не может
ставить диагнозы — системный промпт + честный fallback без ключа.
"""
import json
import logging
import secrets
import sqlite3
from typing import Callable, Optional

from .. import config
from ..schemas import MeasurementIn, SymptomNoteIn
from ..services.audit import record
from . import llm as llm_service

logger = logging.getLogger("medai.chat")
# Секрет живёт в памяти процесса и не сохраняется в БД/ответах API.
_chat_hmac_key = secrets.token_bytes(32)

MAX_TOOL_ROUNDS = 6
HISTORY_LIMIT = 12  # сколько последних сообщений подаём модели

# Графики (show_chart): белый список показателей, по нему же строится SQL
CHART_METRICS = {
    "systolic": "Систолическое давление, мм рт. ст.",
    "diastolic": "Диастолическое давление, мм рт. ст.",
    "pulse": "Пульс, уд/мин",
    "weight_kg": "Вес, кг",
    "sleep_hours": "Сон, ч",
    "steps": "Шаги",
    "water_ml": "Вода, мл",
    "spo2": "SpO₂, %",
    "temperature": "Температура, °C",
}
CHART_POINTS = 60
MAX_CHARTS_PER_REPLY = 2
# Подтверждаемые действия: предложение живёт 10 минут, одновременно не больше трёх
ACTION_TTL_MINUTES = 10
MAX_PENDING_ACTIONS = 3
MEASUREMENT_FIELDS = [f for f in MeasurementIn.model_fields if f not in ("recorded_at", "period")]

PROMPT_RULES = """
ЖЁСТКИЕ ПРАВИЛА:
1. НЕ ставь диагнозы и НЕ назначай лекарства, процедуры и дозировки.
2. Тревожные значения (alarm) — обязательно советуй обратиться к врачу,
   критические — вызывать 103. Не приуменьшай плохие показатели.
3. Опирайся ТОЛЬКО на данные из инструментов: если данных нет или инструмент
   ничего не вернул — так и скажи. Никогда не выдумывай цифры и даты.
4. Пиши по-русски, тепло и по делу: 2–6 предложений, списки — где уместно.
5. Ссылайся на конкретные значения и даты из замеров.
6. Обсуждай ТОЛЬКО темы здоровья и медицины: показатели, замеры, разборы,
   ЗОЖ, сервис «Спектр-Диагностика». Любой посторонний вопрос (политика,
   программирование, новости, спорт, развлечения и т.п.) — вежливо откажись:
   «Я ассистент здоровья и обсуждаю только вопросы здоровья» — и предложи
   вернуться к показателям или замерам."""

SYSTEM_PROMPT_PATIENT = """Ты — ассистент здоровья федеральной сети клиник «Спектр-Диагностика».
Общаешься с пациентом и можешь смотреть его данные через инструменты (замеры,
разборы, история разборов, документы и текст распознанных анализов).
Помогаешь понять показатели и здоровый образ жизни.
Когда вопрос про результаты анализов (кровь, биохимия, выписки) — посмотри
list_my_documents и прочитай нужный документ через read_my_document, затем
объясни показатели простыми словами и отметь те, что выходят за норму.
Для распознанных показателей удобнее get_my_lab_values (последние значения)
и compare_my_lab_documents («сравни анализы от 12.10 и 27.11»).
Графики: show_chart рисует карточку с графиком показателя — вызывай, когда просят
динамику, график или тренд, и кратко опиши, что на нём видно.
Записи: propose_symptom_note и propose_measurement НЕ сохраняют данные. Они
показывают пациенту карточку с кнопками «Подтвердить» и «Отмена». Пока пациент не
нажал «Подтвердить», никогда не говори, что запись сохранена. Вноси только то,
что пациент сам назвал.
""" + PROMPT_RULES

SYSTEM_PROMPT_DOCTOR = """Ты — ассистент врача сети клиник «Спектр-Диагностика».
Помогаешь врачу быстро смотреть данные пациентов его филиала через инструменты:
замеры, разборы, история разборов, документы и текст распознанных анализов.
""" + PROMPT_RULES

# ---------- Определения инструментов (OpenAI function calling) ----------

PATIENT_TOOLS = [
    {"type": "function", "function": {
        "name": "get_profile",
        "description": "Обезличенный профиль пациента: «Пациент N, X лет», рост, филиал",
        "parameters": {"type": "object", "properties": {}, "required": []},
    }},
    {"type": "function", "function": {
        "name": "get_recent_measurements",
        "description": "Последние замеры пациента: давление, пульс, температура, SpO2, вес, сон, шаги, вода",
        "parameters": {"type": "object", "properties": {
            "limit": {"type": "integer", "description": "Сколько последних замеров, 1–30", "default": 10},
        }, "required": []},
    }},
    {"type": "function", "function": {
        "name": "get_last_analysis",
        "description": "Последний разбор замера: риск (green/yellow/red), статусы показателей, рекомендации правил",
        "parameters": {"type": "object", "properties": {}, "required": []},
    }},
    {"type": "function", "function": {
        "name": "list_my_analyses",
        "description": "История всех разборов: дата, риск, статусы показателей и рекомендации правил "
                       "(в отличие от get_last_analysis, который берёт только последний)",
        "parameters": {"type": "object", "properties": {
            "limit": {"type": "integer", "description": "Сколько последних разборов, 1–50", "default": 10},
        }, "required": []},
    }},
    {"type": "function", "function": {
        "name": "get_stats_summary",
        "description": "Средние показатели пациента за последние N дней",
        "parameters": {"type": "object", "properties": {
            "days": {"type": "integer", "description": "Период в днях, 1–365", "default": 30},
        }, "required": []},
    }},
    {"type": "function", "function": {
        "name": "get_risk_history",
        "description": "История оценок риска по замерам (green/yellow/red) с датами",
        "parameters": {"type": "object", "properties": {
            "limit": {"type": "integer", "description": "Сколько записей, 1–50", "default": 20},
        }, "required": []},
    }},
    {"type": "function", "function": {
        "name": "get_my_medcard",
        "description": "Своя медкарта: группа крови, аллергии, хронические заболевания, "
                       "постоянные лекарства, операции, курение, алкоголь, активность",
        "parameters": {"type": "object", "properties": {}, "required": []},
    }},
    {"type": "function", "function": {
        "name": "get_my_visits",
        "description": "Свои приёмы: дата, цель визита, жалобы, статус, заключение и "
                       "рекомендации врача по завершённым приёмам",
        "parameters": {"type": "object", "properties": {}, "required": []},
    }},
    {"type": "function", "function": {
        "name": "get_doctor_notes",
        "description": "Заметки врача к вашим разборам: когда, текст и уровень риска (без имени врача)",
        "parameters": {"type": "object", "properties": {}, "required": []},
    }},
    {"type": "function", "function": {
        "name": "get_my_goals",
        "description": "Ваши личные цели: шаги в день, часы сна, вода в мл, целевой вес",
        "parameters": {"type": "object", "properties": {}, "required": []},
    }},
    {"type": "function", "function": {
        "name": "list_my_documents",
        "description": "Загруженные документы: название, тип файла, размер, дата загрузки, "
                       "распознан ли текст. Содержимое — через read_my_document",
        "parameters": {"type": "object", "properties": {}, "required": []},
    }},
    {"type": "function", "function": {
        "name": "read_my_document",
        "description": "Текст распознанного анализа (результаты лаборатории, выписки) по id "
                       "из list_my_documents: показатели, значения, единицы, нормы. "
                       "Персональные поля бланка скрыты автоматически",
        "parameters": {"type": "object", "properties": {
            "document_id": {"type": "integer", "description": "id документа из list_my_documents"},
        }, "required": ["document_id"]},
    }},
    {"type": "function", "function": {
        "name": "search_measurements",
        "description": "Замеры за произвольный период по датам (в отличие от "
                       "get_recent_measurements, который берёт последние N)",
        "parameters": {"type": "object", "properties": {
            "date_from": {"type": "string", "description": "Начало периода, YYYY-MM-DD"},
            "date_to": {"type": "string", "description": "Конец периода, YYYY-MM-DD"},
        }, "required": ["date_from"]},
    }},
    {"type": "function", "function": {
        "name": "get_my_lab_values",
        "description": "Распознанные показатели анализов (кровь, биохимия): последнее "
                       "значение, норма и отклонение по каждому показателю; с key — "
                       "история одного показателя по датам",
        "parameters": {"type": "object", "properties": {
            "key": {"type": "string", "description": "Ключ показателя (hemoglobin, glucose, "
                    "esr…); без него — последние значения всех показателей"},
        }, "required": []},
    }},
    {"type": "function", "function": {
        "name": "compare_my_lab_documents",
        "description": "Сравнение показателей двух распознанных анализов по id из "
                       "list_my_documents: значения и изменение между документами",
        "parameters": {"type": "object", "properties": {
            "document_id_1": {"type": "integer", "description": "id первого документа (более ранний)"},
            "document_id_2": {"type": "integer", "description": "id второго документа (более поздний)"},
        }, "required": ["document_id_1", "document_id_2"]},
    }},
    {"type": "function", "function": {
        "name": "show_chart",
        "description": "График одного показателя пациента за период. В чате рисуется карточка "
                       "с графиком; модели возвращается сводка (минимум, максимум, среднее, первое и последнее значение).",
        "parameters": {"type": "object", "properties": {
            "metric": {"type": "string", "enum": list(CHART_METRICS), "description": "Показатель"},
            "days": {"type": "integer", "description": "Период в днях, 1–365", "default": 30},
        }, "required": ["metric"]},
    }},
    {"type": "function", "function": {
        "name": "propose_symptom_note",
        "description": "Предложить запись в дневник самочувствия. Запись НЕ сохраняется сама — "
                       "пациент подтверждает её кнопкой в чате.",
        "parameters": {"type": "object", "properties": {
            "wellbeing": {"type": "integer", "description": "Самочувствие 1 (очень плохо) – 5 (отлично)"},
            "text": {"type": "string", "description": "Запись со слов пациента, до 2000 символов"},
        }, "required": ["wellbeing", "text"]},
    }},
    {"type": "function", "function": {
        "name": "propose_measurement",
        "description": "Предложить внести замер. Замер НЕ сохраняется сам — пациент подтверждает кнопкой. "
                       "Указывай только значения, которые назвал пациент.",
        "parameters": {"type": "object", "properties": {
            "systolic": {"type": "number", "description": "Систолическое давление, 50–280"},
            "diastolic": {"type": "number", "description": "Диастолическое давление, 30–200"},
            "pulse": {"type": "number", "description": "Пульс, 30–250"},
            "temperature": {"type": "number", "description": "Температура, 33–43"},
            "spo2": {"type": "number", "description": "SpO₂, 50–100"},
            "sleep_hours": {"type": "number", "description": "Сон, часы"},
            "steps": {"type": "integer", "description": "Шаги"},
            "water_ml": {"type": "integer", "description": "Вода, мл"},
            "weight_kg": {"type": "number", "description": "Вес, кг"},
        }, "required": []},
    }},
]

DOCTOR_TOOLS = [
    {"type": "function", "function": {
        "name": "get_patients_overview",
        "description": "Пациенты филиала врача (обезличены: «Пациент N, X лет»): "
                       "последний замер, последний риск, требует ли внимания",
        "parameters": {"type": "object", "properties": {}, "required": []},
    }},
    {"type": "function", "function": {
        "name": "get_patient_measurements",
        "description": "Замеры конкретного пациента филиала",
        "parameters": {"type": "object", "properties": {
            "patient_id": {"type": "integer", "description": "ID пациента из get_patients_overview"},
            "limit": {"type": "integer", "description": "Сколько последних замеров, 1–30", "default": 10},
        }, "required": ["patient_id"]},
    }},
    {"type": "function", "function": {
        "name": "get_patient_last_analysis",
        "description": "Последний разбор замера пациента: риск, статусы показателей, рекомендации правил",
        "parameters": {"type": "object", "properties": {
            "patient_id": {"type": "integer", "description": "ID пациента из get_patients_overview"},
        }, "required": ["patient_id"]},
    }},
    {"type": "function", "function": {
        "name": "get_patient_analyses",
        "description": "История разборов пациента: дата, риск, статусы показателей, рекомендации правил",
        "parameters": {"type": "object", "properties": {
            "patient_id": {"type": "integer", "description": "ID пациента из get_patients_overview"},
            "limit": {"type": "integer", "description": "Сколько последних разборов, 1–50", "default": 10},
        }, "required": ["patient_id"]},
    }},
    {"type": "function", "function": {
        "name": "get_patient_medcard",
        "description": "Медкарта пациента (анкета-анамнез): группа крови, аллергии, хронические заболевания, лекарства, операции, привычки",
        "parameters": {"type": "object", "properties": {
            "patient_id": {"type": "integer", "description": "ID пациента из get_patients_overview"},
        }, "required": ["patient_id"]},
    }},
    {"type": "function", "function": {
        "name": "get_patient_visits",
        "description": "Приёмы пациента: жалобы, заключения и рекомендации врача",
        "parameters": {"type": "object", "properties": {
            "patient_id": {"type": "integer", "description": "ID пациента из get_patients_overview"},
        }, "required": ["patient_id"]},
    }},
    {"type": "function", "function": {
        "name": "get_patient_documents",
        "description": "Документы пациента: название, тип, размер, дата загрузки, "
                       "распознан ли текст. Содержимое — через get_patient_document",
        "parameters": {"type": "object", "properties": {
            "patient_id": {"type": "integer", "description": "ID пациента из get_patients_overview"},
        }, "required": ["patient_id"]},
    }},
    {"type": "function", "function": {
        "name": "get_patient_document",
        "description": "Текст распознанного анализа пациента (лаборатория, выписка) по id "
                       "из get_patient_documents: показатели, значения, единицы, нормы. "
                       "Персональные поля бланка скрыты автоматически",
        "parameters": {"type": "object", "properties": {
            "patient_id": {"type": "integer", "description": "ID пациента из get_patients_overview"},
            "document_id": {"type": "integer", "description": "id документа из get_patient_documents"},
        }, "required": ["patient_id", "document_id"]},
    }},
    {"type": "function", "function": {
        "name": "get_patients_needing_attention",
        "description": "Пациенты филиала с тревожным (red) или пограничным (yellow) разбором "
                       "за период; помечает непрочитанные красные флаги",
        "parameters": {"type": "object", "properties": {
            "days": {"type": "integer", "description": "Период в днях, 1–365", "default": 30},
        }, "required": []},
    }},
]

# ---------- Исполнение инструментов (только данные текущего пользователя) ----------

def _rows_to_json(rows: list[sqlite3.Row]) -> str:
    return json.dumps([dict(r) for r in rows], ensure_ascii=False, default=str)


def _get_profile(db: sqlite3.Connection, user: sqlite3.Row, _: dict) -> str:
    # F034: имя и пол во внешний LLM не уходят — вместо них «Пациент N, X лет»
    row = db.execute(
        """SELECT u.age, u.height_cm, b.city AS branch_city
           FROM users u LEFT JOIN branches b ON b.id = u.branch_id WHERE u.id = ?""",
        (user["id"],),
    ).fetchone()
    profile = {
        "пациент": llm_service.patient_alias(user["id"], user["age"]),
        "height_cm": row["height_cm"],
        # Город/филиал не нужен для интерпретации замеров — не передаём его.
    }
    return json.dumps(profile, ensure_ascii=False)


def _recent_measurements(db: sqlite3.Connection, user_id: int, args: dict) -> str:
    limit = max(1, min(30, int(args.get("limit") or 10)))
    rows = db.execute(
        """SELECT recorded_at, systolic, diastolic, pulse, temperature, spo2,
                  sleep_hours, steps, water_ml, weight_kg
           FROM measurements WHERE user_id = ?
           ORDER BY recorded_at DESC, id DESC LIMIT ?""",
        (user_id, limit),
    ).fetchall()
    return _rows_to_json(rows)


def _last_analysis(db: sqlite3.Connection, user_id: int, _: dict) -> str:
    row = db.execute(
        """SELECT a.risk_level, a.findings, a.recommendations, a.created_at
           FROM analyses a JOIN measurements m ON m.id = a.measurement_id
           WHERE a.user_id = ? ORDER BY m.recorded_at DESC, m.id DESC LIMIT 1""",
        (user_id,),
    ).fetchone()
    if row is None:
        return json.dumps({"error": "анализов пока нет"}, ensure_ascii=False)
    d = dict(row)
    d["findings"] = json.loads(d["findings"])
    d["recommendations"] = json.loads(d["recommendations"])
    return json.dumps(d, ensure_ascii=False)


def _analyses_history(db: sqlite3.Connection, user_id: int, args: dict) -> str:
    limit = max(1, min(50, int(args.get("limit") or 10)))
    rows = db.execute(
        """SELECT m.recorded_at, a.risk_level, a.findings, a.recommendations, a.bmi
           FROM analyses a JOIN measurements m ON m.id = a.measurement_id
           WHERE a.user_id = ? ORDER BY m.recorded_at DESC, m.id DESC LIMIT ?""",
        (user_id, limit),
    ).fetchall()
    if not rows:
        return json.dumps({"error": "анализов пока нет"}, ensure_ascii=False)
    # findings/recommendations лежат в БД как JSON-строки. Разворачиваем их в
    # объекты: иначе модель получает экранированный JSON внутри строки и путается.
    items = []
    for r in rows:
        item = dict(r)
        for key in ("findings", "recommendations"):
            try:
                item[key] = json.loads(item[key] or "[]")
            except (json.JSONDecodeError, TypeError):
                item[key] = []
        items.append(item)
    return json.dumps(items, ensure_ascii=False)


def _stats_summary(db: sqlite3.Connection, user_id: int, args: dict) -> str:
    days = max(1, min(365, int(args.get("days") or 30)))
    row = db.execute(
        """SELECT COUNT(*) AS measurements,
                  ROUND(AVG(systolic), 1) AS avg_systolic,
                  ROUND(AVG(diastolic), 1) AS avg_diastolic,
                  ROUND(AVG(pulse), 1) AS avg_pulse,
                  ROUND(AVG(temperature), 1) AS avg_temperature,
                  ROUND(AVG(spo2), 1) AS avg_spo2,
                  ROUND(AVG(sleep_hours), 1) AS avg_sleep_hours,
                  ROUND(AVG(steps)) AS avg_steps,
                  ROUND(AVG(water_ml)) AS avg_water_ml,
                  ROUND(AVG(weight_kg), 1) AS avg_weight_kg
           FROM measurements
           WHERE user_id = ? AND date(recorded_at) >= date('now', 'localtime', ?)""",
        (user_id, f"-{days} days"),
    ).fetchone()
    return json.dumps({"period_days": days, **dict(row)}, ensure_ascii=False)


def _risk_history(db: sqlite3.Connection, user_id: int, args: dict) -> str:
    limit = max(1, min(50, int(args.get("limit") or 20)))
    rows = db.execute(
        """SELECT m.recorded_at, a.risk_level
           FROM measurements m LEFT JOIN analyses a ON a.measurement_id = m.id
           WHERE m.user_id = ? ORDER BY m.recorded_at DESC, m.id DESC LIMIT ?""",
        (user_id, limit),
    ).fetchall()
    return _rows_to_json(rows)


def _doctor_guard(db: sqlite3.Connection, doctor: sqlite3.Row, patient_id: int) -> Optional[sqlite3.Row]:
    """Пациент должен быть из филиала врача."""
    return db.execute(
        """SELECT id, name FROM users
           WHERE id = ? AND role = 'patient' AND branch_id IS ?""",
        (patient_id, doctor["branch_id"]),
    ).fetchone()


def _my_medcard(db: sqlite3.Connection, user: sqlite3.Row, _: dict) -> str:
    row = db.execute("SELECT * FROM patient_cards WHERE user_id = ?", (user["id"],)).fetchone()
    if row is None:
        return json.dumps({"error": "медкарта не заполнена"}, ensure_ascii=False)
    return json.dumps(dict(row), ensure_ascii=False)


def _my_visits(db: sqlite3.Connection, user: sqlite3.Row, _: dict) -> str:
    rows = db.execute(
        """SELECT visit_date, reason, complaints, status, conclusion, recommendations
           FROM visits WHERE patient_id = ?
           ORDER BY CASE status WHEN 'planned' THEN 0 ELSE 1 END, id DESC LIMIT 20""",
        (user["id"],),
    ).fetchall()
    return _rows_to_json(rows)


def _doctor_notes(db: sqlite3.Connection, user: sqlite3.Row, _: dict) -> str:
    # F034: имя врача (doctor_name) модели не отдаём — только текст заметки
    rows = db.execute(
        """SELECT n.text, n.created_at, a.risk_level
           FROM doctor_notes n
           JOIN analyses a ON a.id = n.analysis_id
           WHERE a.user_id = ? ORDER BY n.id DESC LIMIT 20""",
        (user["id"],),
    ).fetchall()
    return _rows_to_json(rows)


def _my_goals(db: sqlite3.Connection, user: sqlite3.Row, _: dict) -> str:
    row = db.execute("SELECT steps, sleep, water, weight FROM goals WHERE user_id = ?",
                     (user["id"],)).fetchone()
    if row is None:
        return json.dumps({"error": "цели не заданы"}, ensure_ascii=False)
    return json.dumps(dict(row), ensure_ascii=False)


def _my_documents(db: sqlite3.Connection, user: sqlite3.Row, _: dict) -> str:
    # Метаданные и признак «есть распознанный текст». Сам текст — через
    # read_my_document: он уходит внешнему LLM только по запросу модели
    # и только после DLP-очистки.
    rows = db.execute(
        """SELECT id, title, filename, mime, size, uploaded_at, ocr_status,
                  (ocr_text_clean IS NOT NULL AND ocr_text_clean <> '') AS has_text
           FROM documents WHERE user_id = ? ORDER BY id DESC LIMIT 50""",
        (user["id"],),
    ).fetchall()
    return _rows_to_json(rows)


def _document_text(db: sqlite3.Connection, owner_id: int, document_id,
                   *, audit_user_id: int) -> str:
    """Текст распознанного документа для модели — с DLP-очисткой и аудитом.

    Это единственное место, где содержимое медицинского документа уходит
    внешнему LLM, поэтому здесь сосредоточены все ограничения: владелец,
    статус OCR, лимит размера, вырезание персональных полей и запись в аудит.
    """
    if not config.CHAT_DOCUMENT_TEXT_ENABLED:
        return json.dumps({"error": "чтение текста документов отключено администратором клиники"},
                          ensure_ascii=False)
    try:
        doc_id = int(document_id)
    except (TypeError, ValueError):
        return json.dumps({"error": "нужен document_id из списка документов"}, ensure_ascii=False)
    row = db.execute(
        """SELECT id, title, mime, uploaded_at, ocr_status, ocr_text, ocr_text_clean
           FROM documents WHERE id = ? AND user_id = ?""",
        (doc_id, owner_id),
    ).fetchone()
    if row is None:
        return json.dumps({"error": "документ не найден"}, ensure_ascii=False)
    if row["ocr_status"] != "ready":
        return json.dumps({
            "error": "документ ещё не распознан",
            "ocr_status": row["ocr_status"],
            "hint": "текст появится после распознавания в разделе «Документы»",
        }, ensure_ascii=False)
    text = (row["ocr_text_clean"] or row["ocr_text"] or "").strip()
    if not text:
        return json.dumps({"error": "в документе не распознан текст"}, ensure_ascii=False)
    # DLP: модель получает показатели, но не ФИО/дату рождения/адрес с бланка.
    # Сначала очистка целиком, потом обрезка — иначе замена ПДн на плейсхолдеры
    # укоротила бы текст и «truncated» врал бы про обрезанный документ.
    safe_full = llm_service.redact_document(text, max(len(text), 1))
    safe = safe_full[:config.CHAT_DOCUMENT_TEXT_MAX]
    truncated = len(safe_full) > len(safe)
    record(db, "chat.document_text", user_id=audit_user_id, entity="document", entity_id=doc_id,
           details={"chars_sent": len(safe), "chars_total": len(text), "truncated": truncated})
    return json.dumps({
        "id": row["id"],
        "title": row["title"],
        "uploaded_at": row["uploaded_at"],
        "text": safe,
        "truncated": truncated,
    }, ensure_ascii=False)


def _search_measurements(db: sqlite3.Connection, user: sqlite3.Row, args: dict) -> str:
    date_from = str(args.get("date_from") or "1970-01-01")
    date_to = str(args.get("date_to") or "2999-12-31")
    rows = db.execute(
        """SELECT recorded_at, systolic, diastolic, pulse, temperature, spo2,
                  sleep_hours, steps, water_ml, weight_kg
           FROM measurements
           WHERE user_id = ? AND date(recorded_at) BETWEEN date(?) AND date(?)
           ORDER BY recorded_at DESC, id DESC LIMIT 50""",
        (user["id"], date_from, date_to),
    ).fetchall()
    return _rows_to_json(rows)


def _my_lab_values(db: sqlite3.Connection, user: sqlite3.Row, args: dict) -> str:
    """Распознанные показатели (Д5): история одного или последние по всем."""
    from . import lab_parse

    key = str(args.get("key") or "")
    if key in lab_parse.LAB_KEY_LABELS:
        rows = db.execute(
            """SELECT d.uploaded_at, d.title,
                      json_extract(j.value, '$.value') AS value,
                      json_extract(j.value, '$.unit') AS unit,
                      json_extract(j.value, '$.norm_text') AS norm_text,
                      json_extract(j.value, '$.status') AS status
               FROM documents d, json_each(d.lab_values, '$.items') j
               WHERE d.user_id = ? AND json_extract(j.value, '$.key') = ?
                 AND d.ocr_status = 'ready' AND json_extract(j.value, '$.value') IS NOT NULL
               ORDER BY d.uploaded_at DESC, d.id DESC LIMIT 20""",
            (user["id"], key),
        ).fetchall()
        return json.dumps({
            "key": key,
            "label": lab_parse.LAB_KEY_LABELS[key],
            "items": [dict(r) for r in rows],
        }, ensure_ascii=False)

    # Последнее значение каждого показателя: документы новыми сверху,
    # первый по ключу и есть свежий.
    rows = db.execute(
        """SELECT json_extract(j.value, '$.key') AS key,
                  json_extract(j.value, '$.label') AS label,
                  json_extract(j.value, '$.value') AS value,
                  json_extract(j.value, '$.unit') AS unit,
                  json_extract(j.value, '$.norm_text') AS norm_text,
                  json_extract(j.value, '$.status') AS status,
                  d.uploaded_at
           FROM documents d, json_each(d.lab_values, '$.items') j
           WHERE d.user_id = ? AND d.ocr_status = 'ready'
             AND json_extract(j.value, '$.value') IS NOT NULL
           ORDER BY d.uploaded_at DESC, d.id DESC""",
        (user["id"],),
    ).fetchall()
    latest: dict[str, dict] = {}
    for r in rows:
        if r["key"] in lab_parse.LAB_KEY_LABELS:
            latest.setdefault(r["key"], dict(r))
    items = sorted(latest.values(), key=lambda x: x["label"])
    return json.dumps({"items": items}, ensure_ascii=False)


def _compare_lab_documents(db: sqlite3.Connection, user: sqlite3.Row, args: dict) -> str:
    """Сравнение показателей двух распознанных документов («сравни анализы»)."""
    ids = []
    for arg in ("document_id_1", "document_id_2"):
        try:
            ids.append(int(args.get(arg)))
        except (TypeError, ValueError):
            return json.dumps({"error": "нужны document_id_1 и document_id_2 из списка документов"},
                              ensure_ascii=False)
    docs = []
    for doc_id in ids:
        row = db.execute(
            """SELECT id, title, uploaded_at, lab_values FROM documents
               WHERE id = ? AND user_id = ? AND ocr_status = 'ready' AND lab_values IS NOT NULL""",
            (doc_id, user["id"]),
        ).fetchone()
        if row is None:
            return json.dumps({"error": "документ не найден или не распознан"},
                              ensure_ascii=False)
        docs.append(row)
    parsed = []
    for row in docs:
        try:
            parsed.append(json.loads(row["lab_values"]))
        except (json.JSONDecodeError, TypeError):
            parsed.append({"items": [], "unparsed": 0})

    by_key: dict[str, dict] = {}
    for item in parsed[0].get("items", []):
        by_key[item["key"]] = {"label": item["label"], "unit": item["unit"],
                               "v1": item["value"], "status1": item["status"],
                               "norm1": item.get("norm_text", "")}
    for item in parsed[1].get("items", []):
        entry = by_key.setdefault(item["key"],
                                  {"label": item["label"], "unit": item["unit"], "v1": None,
                                   "status1": None, "norm1": ""})
        entry.update({"v2": item["value"], "status2": item["status"],
                      "norm2": item.get("norm_text", "")})
    items = []
    for entry in by_key.values():
        delta = None
        if entry.get("v1") is not None and entry.get("v2") is not None:
            delta = round(entry["v2"] - entry["v1"], 3)
        items.append({**entry, "delta": delta})
    items.sort(key=lambda x: x["label"])
    return json.dumps({
        "doc1": {"title": docs[0]["title"], "uploaded_at": docs[0]["uploaded_at"]},
        "doc2": {"title": docs[1]["title"], "uploaded_at": docs[1]["uploaded_at"]},
        "items": items,
    }, ensure_ascii=False)


PATIENT_EXECUTORS: dict[str, Callable] = {
    "get_profile": lambda db, user, args: _get_profile(db, user, args),
    "get_recent_measurements": lambda db, user, args: _recent_measurements(db, user["id"], args),
    "get_last_analysis": lambda db, user, args: _last_analysis(db, user["id"], args),
    "list_my_analyses": lambda db, user, args: _analyses_history(db, user["id"], args),
    "get_stats_summary": lambda db, user, args: _stats_summary(db, user["id"], args),
    "get_risk_history": lambda db, user, args: _risk_history(db, user["id"], args),
    "get_my_medcard": _my_medcard,
    "get_my_visits": _my_visits,
    "get_doctor_notes": _doctor_notes,
    "get_my_goals": _my_goals,
    "list_my_documents": _my_documents,
    "read_my_document": lambda db, user, args: _document_text(
        db, user["id"], args.get("document_id"), audit_user_id=user["id"]),
    "search_measurements": _search_measurements,
    "get_my_lab_values": _my_lab_values,
    "compare_my_lab_documents": _compare_lab_documents,
}


def _exec_patients_overview(db: sqlite3.Connection, doctor: sqlite3.Row, _: dict) -> str:
    # F034: имена пациентов модели не уходят — «Пациент N, X лет»; id остаётся,
    # чтобы модель могла обратиться к пациенту через get_patient_* инструменты.
    rows = db.execute(
        """SELECT u.id, u.age,
                  MAX(m.recorded_at) AS last_measurement_at,
                  (SELECT a.risk_level FROM analyses a
                   JOIN measurements m2 ON m2.id = a.measurement_id
                   WHERE m2.user_id = u.id
                   ORDER BY m2.recorded_at DESC, m2.id DESC LIMIT 1) AS last_risk
           FROM users u
           LEFT JOIN measurements m ON m.user_id = u.id
           WHERE u.role = 'patient' AND u.branch_id IS ?
           GROUP BY u.id ORDER BY u.id""",
        (doctor["branch_id"],),
    ).fetchall()
    items = []
    for r in rows:
        items.append({
            "id": _anonymous_patient_id(r["id"]),
            "пациент": llm_service.patient_alias(r["id"], r["age"]),
            "last_measurement_at": r["last_measurement_at"],
            "last_risk": r["last_risk"],
        })
    return json.dumps(items, ensure_ascii=False, default=str)


def _anonymous_patient_id(patient_id: int) -> int:
    """Положительный HMAC-псевдоним только для одного чата; не ID БД."""
    import hashlib
    import hmac
    return int.from_bytes(hmac.new(
        _chat_hmac_key, str(patient_id).encode(), hashlib.sha256
    ).digest()[:4], "big")


def _resolve_patient_id(db: sqlite3.Connection, doctor: sqlite3.Row, value: object) -> int:
    try:
        anonymous_id = int(value or 0)
    except (TypeError, ValueError):
        return 0
    rows = db.execute("SELECT id FROM users WHERE role = 'patient' AND branch_id IS ?",
                      (doctor["branch_id"],)).fetchall()
    return next((row["id"] for row in rows if _anonymous_patient_id(row["id"]) == anonymous_id), 0)


def _exec_patient_measurements(db: sqlite3.Connection, doctor: sqlite3.Row, args: dict) -> str:
    patient = _doctor_guard(db, doctor, _resolve_patient_id(db, doctor, args.get("patient_id")))
    if patient is None:
        return json.dumps({"error": "пациент не найден в вашем филиале"}, ensure_ascii=False)
    return _recent_measurements(db, patient["id"], args)


def _exec_patient_last_analysis(db: sqlite3.Connection, doctor: sqlite3.Row, args: dict) -> str:
    patient = _doctor_guard(db, doctor, _resolve_patient_id(db, doctor, args.get("patient_id")))
    if patient is None:
        return json.dumps({"error": "пациент не найден в вашем филиале"}, ensure_ascii=False)
    return _last_analysis(db, patient["id"], args)


def _exec_patient_analyses(db: sqlite3.Connection, doctor: sqlite3.Row, args: dict) -> str:
    patient = _doctor_guard(db, doctor, _resolve_patient_id(db, doctor, args.get("patient_id")))
    if patient is None:
        return json.dumps({"error": "пациент не найден в вашем филиале"}, ensure_ascii=False)
    return _analyses_history(db, patient["id"], args)


def _exec_patient_medcard(db: sqlite3.Connection, doctor: sqlite3.Row, args: dict) -> str:
    patient = _doctor_guard(db, doctor, _resolve_patient_id(db, doctor, args.get("patient_id")))
    if patient is None:
        return json.dumps({"error": "пациент не найден в вашем филиале"}, ensure_ascii=False)
    row = db.execute(
        "SELECT * FROM patient_cards WHERE user_id = ?", (patient["id"],)
    ).fetchone()
    if row is None:
        return json.dumps({"error": "медкарта не заполнена"}, ensure_ascii=False)
    return json.dumps(dict(row), ensure_ascii=False)


def _exec_patient_visits(db: sqlite3.Connection, doctor: sqlite3.Row, args: dict) -> str:
    patient = _doctor_guard(db, doctor, _resolve_patient_id(db, doctor, args.get("patient_id")))
    if patient is None:
        return json.dumps({"error": "пациент не найден в вашем филиале"}, ensure_ascii=False)
    rows = db.execute(
        """SELECT visit_date, reason, complaints, status, conclusion,
                  recommendations, created_at
           FROM visits WHERE patient_id = ?
           ORDER BY CASE status WHEN 'planned' THEN 0 ELSE 1 END, id DESC LIMIT 20""",
        (patient["id"],),
    ).fetchall()
    return _rows_to_json(rows)


def _exec_patient_documents(db: sqlite3.Connection, doctor: sqlite3.Row, args: dict) -> str:
    patient = _doctor_guard(db, doctor, _resolve_patient_id(db, doctor, args.get("patient_id")))
    if patient is None:
        return json.dumps({"error": "пациент не найден в вашем филиале"}, ensure_ascii=False)
    rows = db.execute(
        """SELECT id, title, filename, mime, size, uploaded_at, ocr_status,
                  (ocr_text_clean IS NOT NULL AND ocr_text_clean <> '') AS has_text
           FROM documents WHERE user_id = ? ORDER BY id DESC LIMIT 50""",
        (patient["id"],),
    ).fetchall()
    return _rows_to_json(rows)


def _exec_patient_document(db: sqlite3.Connection, doctor: sqlite3.Row, args: dict) -> str:
    patient = _doctor_guard(db, doctor, _resolve_patient_id(db, doctor, args.get("patient_id")))
    if patient is None:
        return json.dumps({"error": "пациент не найден в вашем филиале"}, ensure_ascii=False)
    # В аудит — кто именно смотрел текст документа пациента.
    return _document_text(db, patient["id"], args.get("document_id"),
                          audit_user_id=doctor["id"])


def _exec_patients_needing_attention(db: sqlite3.Connection, doctor: sqlite3.Row,
                                     args: dict) -> str:
    """Пациенты филиала с тревожным разбором за период (или непрочитанным
    красным флагом). Врач видит только свой филиал — как в /api/doctor/signals."""
    days = max(1, min(365, int(args.get("days") or 30)))
    rows = db.execute(
        """SELECT u.id AS patient_id, u.age,
                  m.recorded_at, a.risk_level, a.findings,
                  a.doctor_seen_at IS NULL AS unseen
           FROM analyses a
           JOIN measurements m ON m.id = a.measurement_id
           JOIN users u ON u.id = m.user_id
           WHERE u.role = 'patient' AND u.branch_id IS ?
             AND a.risk_level IN ('red', 'yellow')
             AND date(m.recorded_at) >= date('now', 'localtime', ?)
           ORDER BY CASE a.risk_level WHEN 'red' THEN 0 ELSE 1 END,
                    m.recorded_at DESC, m.id DESC LIMIT 50""",
        (doctor["branch_id"], f"-{days} days"),
    ).fetchall()
    items = []
    for r in rows:
        findings = json.loads(r["findings"] or "[]")
        top = next((f for f in findings if f.get("status") == "alarm"), None)
        items.append({
            # F034: ни реального имени, ни ID внутренней БД во внешний LLM.
            "id": _anonymous_patient_id(r["patient_id"]),
            "пациент": llm_service.patient_alias(r["patient_id"], r["age"]),
            "recorded_at": r["recorded_at"],
            "risk_level": r["risk_level"],
            "unseen": bool(r["unseen"]),
            "summary": f"{top['label']}: {top['value']}" if top else "",
        })
    return json.dumps(items, ensure_ascii=False)


DOCTOR_EXECUTORS: dict[str, Callable] = {
    "get_patients_overview": _exec_patients_overview,
    "get_patient_measurements": _exec_patient_measurements,
    "get_patient_last_analysis": _exec_patient_last_analysis,
    "get_patient_analyses": _exec_patient_analyses,
    "get_patient_medcard": _exec_patient_medcard,
    "get_patient_visits": _exec_patient_visits,
    "get_patient_documents": _exec_patient_documents,
    "get_patient_document": _exec_patient_document,
    "get_patients_needing_attention": _exec_patients_needing_attention,
}

# ---------- Агентный цикл ----------

def _chart(db: sqlite3.Connection, user: sqlite3.Row, args: dict) -> tuple[str, Optional[dict]]:
    """Серия замеров одного показателя. Имя показателя проверяется по белому списку,
    поэтому подстановка в SQL безопасна."""
    metric = str(args.get("metric") or "")
    if metric not in CHART_METRICS:
        return json.dumps({"error": "неизвестный показатель", "доступные": list(CHART_METRICS)},
                          ensure_ascii=False), None
    try:
        days = min(max(int(args.get("days") or 30), 1), 365)
    except (TypeError, ValueError):
        days = 30
    rows = db.execute(
        f"""SELECT recorded_at, value FROM (
                SELECT recorded_at, id, {metric} AS value FROM measurements
                WHERE user_id = ? AND {metric} IS NOT NULL
                  AND date(recorded_at) >= date('now', 'localtime', ?)
                ORDER BY recorded_at DESC, id DESC LIMIT ?)
            ORDER BY recorded_at ASC, id ASC""",
        (user["id"], f"-{days} days", CHART_POINTS),
    ).fetchall()
    if not rows:
        return json.dumps({"metric": metric, "error": "нет замеров за период"}, ensure_ascii=False), None
    points = [{"at": r["recorded_at"], "value": round(float(r["value"]), 1)} for r in rows]
    values = [p["value"] for p in points]
    summary = {
        "metric": metric, "label": CHART_METRICS[metric], "days": days, "count": len(points),
        "min": min(values), "max": max(values), "avg": round(sum(values) / len(values), 1),
        "first": points[0], "last": points[-1],
    }
    chart = {"metric": metric, "label": CHART_METRICS[metric], "days": days, "points": points}
    return json.dumps(summary, ensure_ascii=False), chart


_ACTION_NAMES = {
    "pulse": "пульс", "temperature": "температура", "spo2": "SpO₂", "sleep_hours": "сон, ч",
    "steps": "шаги", "water_ml": "вода, мл", "weight_kg": "вес, кг",
}


def action_label(kind: str, payload: dict) -> str:
    """Короткое описание действия для карточки в чате."""
    if kind == "symptom_note":
        return f"Дневник самочувствия: {payload.get('wellbeing')} из 5"
    parts = []
    if payload.get("systolic") is not None or payload.get("diastolic") is not None:
        parts.append(f"давление {_fmt(payload.get('systolic'))}/{_fmt(payload.get('diastolic'))}")
    for key, name in _ACTION_NAMES.items():
        if payload.get(key) is not None:
            parts.append(f"{name} {_fmt(payload[key])}")
    return "Замер: " + ", ".join(parts)


def _fmt(value: object) -> str:
    return str(int(value)) if isinstance(value, float) and value.is_integer() else str(value)


def action_view(row: sqlite3.Row | dict) -> dict:
    """Публичное представление действия: без служебных полей."""
    payload = json.loads(row["payload"] or "{}")
    return {
        "id": row["id"],
        "kind": row["kind"],
        "status": row["status"],
        "label": action_label(row["kind"], payload),
        "text": payload.get("text", ""),
        "expires_at": row["expires_at"],
    }


def _propose(db: sqlite3.Connection, user: sqlite3.Row, conversation_id: Optional[int],
             kind: str, args: dict) -> tuple[str, Optional[dict]]:
    """Сохраняет ПРЕДЛОЖЕНИЕ действия. Сами данные пишутся только после подтверждения
    пациентом (POST /api/chat/actions/{id}/confirm)."""
    try:
        if kind == "symptom_note":
            payload = SymptomNoteIn(wellbeing=int(args.get("wellbeing") or 0),
                                    text=args.get("text") or "").model_dump()
        else:
            raw = {k: args[k] for k in MEASUREMENT_FIELDS if args.get(k) is not None}
            payload = {k: v for k, v in MeasurementIn(**raw).model_dump().items() if v is not None}
            if not payload:
                raise ValueError("нет показателей")
    except (ValueError, TypeError):
        # Текст ошибки pydantic содержит входные значения (возможны ПДн) — не отдаём модели.
        return json.dumps({"error": "некорректные данные: уточни значения у пациента"},
                          ensure_ascii=False), None

    pending = db.execute(
        "SELECT COUNT(*) FROM chat_actions WHERE user_id = ? AND status = 'pending' "
        "AND expires_at > datetime('now', 'localtime')",
        (user["id"],),
    ).fetchone()[0]
    if pending >= MAX_PENDING_ACTIONS:
        return json.dumps({"error": "уже есть действия, ждущие подтверждения: пусть пациент "
                                    "подтвердит или отменит их"}, ensure_ascii=False), None

    expires_at = db.execute("SELECT datetime('now', 'localtime', ?) AS e",
                            (f"+{ACTION_TTL_MINUTES} minutes",)).fetchone()["e"]
    cursor = db.execute(
        "INSERT INTO chat_actions (user_id, conversation_id, kind, payload, expires_at) "
        "VALUES (?, ?, ?, ?, ?)",
        (user["id"], conversation_id, kind, json.dumps(payload, ensure_ascii=False), expires_at),
    )
    action = action_view({"id": cursor.lastrowid, "kind": kind, "status": "pending",
                          "payload": json.dumps(payload, ensure_ascii=False),
                          "expires_at": expires_at})
    result = {"status": "awaiting_confirmation", "action_id": cursor.lastrowid,
              "note": "Запись НЕ сохранена: пациент подтвердит её кнопкой в чате."}
    return json.dumps(result, ensure_ascii=False), action


def _suggestions(role: str, tools_used: list[str], charts: list[dict]) -> list[dict]:
    """Подсказки-чипы после ответа. Формируются правилами по использованным инструментам,
    без LLM. Элемент: {label, send} — отправить текст в чат; {label, href} — ссылка."""
    chips: list[dict] = []
    used = set(tools_used)

    def add(label: str, send: Optional[str] = None, href: Optional[str] = None) -> None:
        if len(chips) < 3 and all(c["label"] != label for c in chips):
            chips.append({"label": label, "send": send, "href": href})

    if role == "doctor":
        if "get_patients_needing_attention" in used:
            add("Открыть список пациентов", href="/patients")
        add("Кто требует внимания?", send="Кто из пациентов требует внимания?")
        return chips

    if charts:
        add("Сравни с прошлым месяцем", send="Сравни этот показатель с прошлым месяцем")
    if used & {"get_recent_measurements", "get_stats_summary", "search_measurements", "get_risk_history"}:
        add("Средние за 7 дней", send="Какие средние показатели за последние 7 дней?")
    if used & {"get_last_analysis", "list_my_analyses", "get_risk_history"}:
        add("Что делать при таком результате?", send="Что делать при таком результате разбора?")
    if used & {"list_my_documents", "read_my_document", "get_my_lab_values", "compare_my_lab_documents"}:
        add("Объясни отмеченные показатели", send="Объясни простыми словами отмеченные показатели")
    if not used:
        add("Что посмотреть в моих показателях?", send="Что посмотреть в моих показателях?")
        add("Запиши самочувствие в дневник", send="Хочу записать самочувствие в дневник")
    return chips


def _result(content: str, tools_used: list[str], charts: list[dict], actions: list[dict],
            role: str) -> dict:
    return {
        "reply": content,
        "tools_used": tools_used,
        "charts": charts,
        "actions": actions,
        "suggestions": _suggestions(role, tools_used, charts),
    }


PATIENT_ONLY_TOOLS = {"show_chart", "propose_symptom_note", "propose_measurement"}


# Режимы ассистента: только подсказка к промпту на один запрос. Права и инструменты
# от режима не зависят: запись по-прежнему только через подтверждение пациентом.
CHAT_MODES: dict[str, dict] = {
    "default": {"label": "Обычный", "roles": ("patient", "doctor"), "hint": None},
    "trends": {"label": "Динамика", "roles": ("patient", "doctor"), "hint": (
        "в первую очередь показывай динамику: как меняются показатели во времени, "
        "сравнивай периоды и выноси тенденции. Графики предлагай, когда они помогают "
        "увидеть изменения.")},
    "documents": {"label": "Документы", "roles": ("patient", "doctor"), "hint": (
        "в первую очередь работай с документами: найди нужный бланк в списке, прочитай "
        "текст и объясни показатели простыми словами, отмечая отклонения от референсных "
        "значений из документа. Если документ не распознан, так и скажи.")},
    "diary": {"label": "Дневник", "roles": ("patient",), "hint": (
        "помогай зафиксировать самочувствие и замеры: уточни детали и предложи запись "
        "через propose_symptom_note или propose_measurement. Не говори, что запись "
        "сохранена, пока пациент не подтвердит её кнопкой.")},
    "brief": {"label": "Кратко", "roles": ("patient", "doctor"), "hint": (
        "отвечай кратко: не больше трёх предложений, без списков и заголовков.")},
}


def attachments_note(docs: list[dict]) -> str:
    """Служебная пометка для модели: какие файлы прикреплены к сообщению.
    Текст документа модель получает отдельно — через read_my_document."""
    items = "; ".join(f"id={d['id']} «{d['title']}»" for d in docs)
    return f"[Пациент прикрепил документы: {items}. Текст читай через read_my_document по id.]"


def run(db: sqlite3.Connection, user: sqlite3.Row,
        history: list[dict], conversation_id: Optional[int] = None,
        mode: str = "default") -> Optional[dict]:
    """Прогоняет агентный цикл. Возвращает ответ с инструментами, графиками, предложениями
    действий и подсказками или None, если LLM недоступен."""
    is_doctor = user["role"] == "doctor"
    tools = DOCTOR_TOOLS if is_doctor else PATIENT_TOOLS
    executors = DOCTOR_EXECUTORS if is_doctor else PATIENT_EXECUTORS
    system = SYSTEM_PROMPT_DOCTOR if is_doctor else SYSTEM_PROMPT_PATIENT
    role = "doctor" if is_doctor else "patient"
    hint = CHAT_MODES.get(mode, CHAT_MODES["default"])["hint"]
    if hint:
        system += f"\n\nРежим на этот ответ: {hint}"

    messages: list[dict] = [{"role": "system", "content": system}]
    messages.extend(history[-HISTORY_LIMIT:])

    tools_used: list[str] = []
    charts: list[dict] = []
    actions: list[dict] = []
    for _ in range(MAX_TOOL_ROUNDS):
        message = llm_service.chat_completion({
            "model": config.CHAT_MODEL,
            "messages": messages,
            "tools": tools,
            "temperature": 0.5,
            "max_tokens": 800,
        })
        if message is None:
            return None

        tool_calls = message.get("tool_calls")
        if not tool_calls:
            content = str(message.get("content") or "").strip()
            return _result(content, tools_used, charts, actions, role) if content else None

        messages.append({"role": "assistant", "content": message.get("content") or "",
                         "tool_calls": tool_calls})
        for call in tool_calls:
            fn = call.get("function", {})
            name = str(fn.get("name") or "")
            executor = executors.get(name)
            try:
                args = json.loads(fn.get("arguments") or "{}")
            except json.JSONDecodeError:
                args = {}
            if not isinstance(args, dict):
                args = {}
            if name in PATIENT_ONLY_TOOLS and is_doctor:
                result: object = {"error": "неизвестный инструмент"}
            elif name == "show_chart":
                try:
                    result, chart = _chart(db, user, args)
                except Exception as exc:  # инструмент не должен ронять чат
                    logger.warning("Инструмент %s упал: %s", name, exc)
                    result, chart = json.dumps({"error": "не удалось получить данные"}), None
                if chart and len(charts) < MAX_CHARTS_PER_REPLY:
                    charts.append(chart)
            elif name in ("propose_symptom_note", "propose_measurement"):
                kind = "symptom_note" if name == "propose_symptom_note" else "measurement"
                try:
                    result, action = _propose(db, user, conversation_id, kind, args)
                except Exception as exc:
                    logger.warning("Инструмент %s упал: %s", name, exc)
                    result, action = json.dumps({"error": "не удалось подготовить запись"}), None
                if action:
                    actions.append(action)
            elif executor is None:
                result = {"error": "неизвестный инструмент"}
            else:
                try:
                    result = executor(db, user, args)
                except Exception as exc:  # инструмент не должен ронять чат
                    logger.warning("Инструмент %s упал: %s", name, exc)
                    result = {"error": "не удалось получить данные"}
            tools_used.append(name)
            messages.append({
                "role": "tool",
                "tool_call_id": call.get("id") or "",
                "content": result if isinstance(result, str) else json.dumps(result, ensure_ascii=False),
            })

    # Модель зациклилась на инструментах — просим ответить без них
    messages.append({"role": "user",
                     "content": "Достаточно данных — ответь на вопрос пользователя кратко, без вызовов инструментов."})
    message = llm_service.chat_completion({
        "model": config.CHAT_MODEL, "messages": messages,
        "temperature": 0.5, "max_tokens": 800,
    })
    if message and message.get("content"):
        return _result(str(message["content"]).strip(), tools_used, charts, actions, role)
    return None
