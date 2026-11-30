"""Роутер врача: общий пул пациентов клиники, детали и комментарии к анализам."""
import csv
import io
import json
import sqlite3
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response, status

from .. import auth
from ..database import get_db
from ..schemas import NoteIn, OrderIn, VisitCloseIn
from ..security import SlidingRateLimiter
from ..services import doc_categories, ocr, signals
from ..services import llm as llm_service
from ..services.audit import record
from ..services.payloads import (
    ORDER_SQL,
    PATIENT_FIELDS,
    VISIT_SELECT,
    analysis_payload,
    doc_payload,
    measurement_payload,
    notes_for,
    patient_payload,
    visit_payload,
)

router = APIRouter(prefix="/api/doctor", tags=["doctor"])

_summary_limiter = SlidingRateLimiter(20, 3600)


@router.get("/patients")
def list_patients(
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    """Пациенты филиала врача: последний риск, счётчики за 100 замеров, флаг внимания.

    Три групповых запроса на филиал вместо трёх на каждого пациента (N+1):
    замеры с оконной функцией ROW_NUMBER, анкеты, плановые приёмы."""
    patients = db.execute(
        f"SELECT {PATIENT_FIELDS} FROM users WHERE role = 'patient' AND branch_id IS ? ORDER BY id",
        (user["branch_id"],),
    ).fetchall()

    # Последние ≤100 замеров каждого пациента — один запрос с оконной функцией
    stat_rows = db.execute(
        """
        WITH ranked AS (
            SELECT m.user_id, m.recorded_at, a.risk_level,
                   ROW_NUMBER() OVER (
                       PARTITION BY m.user_id
                       ORDER BY m.recorded_at DESC, m.id DESC
                   ) AS rn
            FROM measurements m
            JOIN users u ON u.id = m.user_id
            LEFT JOIN analyses a ON a.measurement_id = m.id
            WHERE u.role = 'patient' AND u.branch_id IS ?
        )
        SELECT user_id, recorded_at, risk_level FROM ranked WHERE rn <= 100
        """,
        (user["branch_id"],),
    ).fetchall()

    stats: dict[int, dict] = {}
    for r in stat_rows:
        st = stats.setdefault(
            r["user_id"],
            {"counts": {"green": 0, "yellow": 0, "red": 0},
             "last_risk": None, "last_at": None, "total": 0},
        )
        st["total"] += 1
        risk = r["risk_level"]
        if risk in st["counts"]:
            st["counts"][risk] += 1
            if st["last_risk"] is None:
                st["last_risk"], st["last_at"] = risk, r["recorded_at"]

    # Анкеты (тревожные опросники) и плановые приёмы — по одному запросу
    surveys = {
        row["user_id"]: row["survey"]
        for row in db.execute(
            """SELECT pc.user_id, pc.survey FROM patient_cards pc
               JOIN users u ON u.id = pc.user_id
               WHERE u.role = 'patient' AND u.branch_id IS ?""",
            (user["branch_id"],),
        ).fetchall()
    }
    planned = {
        row["patient_id"]: row["c"]
        for row in db.execute(
            """SELECT v.patient_id, COUNT(*) AS c FROM visits v
               JOIN users u ON u.id = v.patient_id
               WHERE u.role = 'patient' AND u.branch_id IS ? AND v.status = 'planned'
               GROUP BY v.patient_id""",
            (user["branch_id"],),
        ).fetchall()
    }

    items = []
    for p in patients:
        st = stats.get(
            p["id"],
            {"counts": {"green": 0, "yellow": 0, "red": 0},
             "last_risk": None, "last_at": None, "total": 0},
        )
        survey_alarms = signals.survey_alarm_count(surveys.get(p["id"]))
        items.append({
            **patient_payload(p),
            "last_measurement_at": st["last_at"],
            "last_risk": st["last_risk"],
            "survey_alarms": survey_alarms,
            "planned_visits": planned.get(p["id"], 0),
            "requires_attention": st["last_risk"] == "red" or survey_alarms > 0,  # urgent всегда даёт red
            "counts": st["counts"],
            "total": st["total"],
        })

    # Непрочитанные сигналы: красные разборы без doctor_seen_at
    unread_by_patient = {
        row["pid"]: row["c"]
        for row in db.execute(
            """SELECT u.id AS pid, COUNT(*) AS c FROM analyses a
               JOIN measurements m ON m.id = a.measurement_id
               JOIN users u ON u.id = m.user_id
               WHERE a.risk_level = 'red' AND a.doctor_seen_at IS NULL
                 AND u.role = 'patient' AND u.branch_id IS ?
               GROUP BY u.id""",
            (user["branch_id"],),
        ).fetchall()
    }
    for item in items:
        item["unread_signals"] = unread_by_patient.get(item["id"], 0)

    # Свежие замеры — выше; затем стабильной сортировкой поднимаем требующих внимания
    items.sort(key=lambda x: x["last_measurement_at"] or "", reverse=True)
    items.sort(key=lambda x: not x["requires_attention"])
    return {"items": items}


@router.get("/patients/export.csv")
def export_patients_csv(
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    """CSV-выгрузка пула пациентов филиала (Е6), Excel-совместимая (BOM, ';').

    Маршрут объявлен до /patients/{patient_id}: иначе FastAPI пытался бы
    прочесть «export.csv» как int и отвечал бы 422.
    """
    rows = db.execute(
        f"""SELECT {PATIENT_FIELDS} FROM users
           WHERE role = 'patient' AND branch_id IS ? ORDER BY name, id""",
        (user["branch_id"],),
    ).fetchall()
    planned = {
        r["patient_id"]: r["c"]
        for r in db.execute(
            """SELECT v.patient_id, COUNT(*) AS c FROM visits v
               WHERE v.patient_id IN ({}) AND v.status = 'planned'
               GROUP BY v.patient_id""".format(", ".join(str(r["id"]) for r in rows) or "NULL"),
        ).fetchall()
    }
    risks: dict[int, str] = {}
    for r in db.execute(
        """SELECT m.user_id, a.risk_level, m.recorded_at FROM analyses a
           JOIN measurements m ON m.id = a.measurement_id
           WHERE m.user_id IN ({})
           ORDER BY m.recorded_at DESC, m.id DESC""".format(", ".join(str(r["id"]) for r in rows) or "NULL"),
    ).fetchall():
        risks.setdefault(r["user_id"], r["risk_level"])
    last_meas: dict[int, str] = {}
    for r in db.execute(
        """SELECT user_id, MAX(recorded_at) AS last_at FROM measurements
           WHERE user_id IN ({}) GROUP BY user_id""".format(", ".join(str(r["id"]) for r in rows) or "NULL"),
    ).fetchall():
        last_meas[r["user_id"]] = r["last_at"]

    risk_ru = {"green": "Норма", "yellow": "Внимание", "red": "Тревога"}
    sex_ru = {"male": "мужской", "female": "женский"}

    out = io.StringIO()
    writer = csv.writer(out, delimiter=";", lineterminator="\n")
    writer.writerow(("ФИО", "Email", "Телефон", "Возраст", "Пол", "Рост",
                     "Последний замер", "Последний риск", "Плановые приёмы", "Регистрация"))
    for r in rows:
        writer.writerow((
            r["name"] or r["email"],
            r["email"],
            r["phone"] if "phone" in r.keys() else "",
            r["age"] or "",
            sex_ru.get(r["sex"], "") if r["sex"] else "",
            r["height_cm"] or "",
            last_meas.get(r["id"], ""),
            risk_ru.get(risks.get(r["id"], ""), ""),
            planned.get(r["id"], 0),
            (r["created_at"] or "")[:10],
        ))
    content = "\ufeff" + out.getvalue()  # UTF-8 BOM: Excel открывает кириллицу
    return Response(
        content=content.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="patients.csv"',
                 "Cache-Control": "private, no-store"},
    )


@router.get("/patients/{patient_id}")
def patient_detail(
    patient_id: int,
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    p = db.execute(
        f"SELECT {PATIENT_FIELDS} FROM users WHERE id = ? AND role = 'patient' AND branch_id IS ?",
        (patient_id, user["branch_id"]),
    ).fetchone()
    if p is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Пациент не найден")

    rows = db.execute(
        """
        SELECT m.*, a.id AS a_id, a.measurement_id AS a_mid, a.created_at AS a_created,
               a.risk_level, a.source, a.findings, a.recommendations, a.llm_text, a.bmi, a.urgent
        FROM measurements m
        LEFT JOIN analyses a ON a.measurement_id = m.id
        WHERE m.user_id = ?
        ORDER BY m.recorded_at DESC, m.id DESC
        LIMIT 100
        """,
        (patient_id,),
    ).fetchall()

    items = []
    for row in rows:
        analysis = None
        if row["a_id"] is not None:
            analysis = analysis_payload(row, id_key="a_id", mid_key="a_mid", created_key="a_created")
            analysis["notes"] = notes_for(db, analysis["id"])
        items.append(measurement_payload(row, analysis))
    record(db, "patient.measurements.read", user_id=user["id"], entity="patient", entity_id=patient_id)
    db.commit()
    return {"patient": patient_payload(p), "items": items}


@router.post("/analyses/{analysis_id}/seen", status_code=200)
def mark_analysis_seen(
    analysis_id: int,
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    """Врач отметил разбор тревожного замера разобранным (сигнал закрыт)."""
    analysis = db.execute(
        """SELECT a.id FROM analyses a
           JOIN measurements m ON m.id = a.measurement_id
           JOIN users u ON u.id = m.user_id
           WHERE a.id = ? AND u.role = 'patient' AND u.branch_id IS ?""",
        (analysis_id, user["branch_id"]),
    ).fetchone()
    if analysis is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Анализ не найден")
    db.execute(
        "UPDATE analyses SET doctor_seen_at = datetime('now', 'localtime') WHERE id = ? AND doctor_seen_at IS NULL",
        (analysis_id,),
    )
    db.commit()  # см. комментарий в routers/auth.py register
    return {"ok": True}


@router.get("/signals")
def unread_signals(
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    """Непрочитанные красные флаги филиала: разборы без doctor_seen_at."""
    rows = db.execute(
        """SELECT a.id AS analysis_id, u.id AS patient_id, u.name AS patient_name,
                  m.recorded_at, a.findings
           FROM analyses a
           JOIN measurements m ON m.id = a.measurement_id
           JOIN users u ON u.id = m.user_id
           WHERE a.risk_level = 'red' AND a.doctor_seen_at IS NULL
             AND u.role = 'patient' AND u.branch_id IS ?
           ORDER BY m.recorded_at DESC, m.id DESC""",
        (user["branch_id"],),
    ).fetchall()
    items = []
    for r in rows:
        findings = json.loads(r["findings"])
        top = next((f for f in findings if f["status"] == "alarm"), findings[0] if findings else None)
        items.append({
            "analysis_id": r["analysis_id"],
            "patient_id": r["patient_id"],
            "patient_name": r["patient_name"],
            "recorded_at": r["recorded_at"],
            "summary": (top["label"] + ": " + top["value"]) if top else "Тревога",
        })
    return {"unread": len(items), "items": items}


@router.post("/analyses/{analysis_id}/notes", status_code=201)
def add_note(
    analysis_id: int,
    data: NoteIn,
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    # Гвард филиала: комментировать можно только анализ пациента своего филиала
    analysis = db.execute(
        """
        SELECT a.id FROM analyses a
        JOIN measurements m ON m.id = a.measurement_id
        JOIN users u ON u.id = m.user_id
        WHERE a.id = ? AND u.role = 'patient' AND u.branch_id IS ?
        """,
        (analysis_id, user["branch_id"]),
    ).fetchone()
    if analysis is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Анализ не найден")

    cursor = db.execute(
        """
        INSERT INTO doctor_notes (analysis_id, doctor_id, doctor_name, text)
        VALUES (?, ?, ?, ?)
        """,
        (analysis_id, user["id"], user["name"].strip() or "Врач", data.text.strip()),
    )
    # комментарий врача закрывает сигнал тревоги по этому разбору
    db.execute(
        "UPDATE analyses SET doctor_seen_at = datetime('now', 'localtime') WHERE id = ? AND doctor_seen_at IS NULL",
        (analysis_id,),
    )
    note = db.execute(
        "SELECT id, doctor_name, text, created_at FROM doctor_notes WHERE id = ?",
        (cursor.lastrowid,),
    ).fetchone()
    db.commit()  # см. комментарий в routers/auth.py register
    return dict(note)


# ---------- Приёмы ----------

def _branch_patient(db: sqlite3.Connection, patient_id: int, doctor: sqlite3.Row) -> sqlite3.Row:
    """Пациент филиала врача — единый гвард для карточки/приёмов/сводки."""
    patient = db.execute(
        f"SELECT {PATIENT_FIELDS} FROM users WHERE id = ? AND role = 'patient' AND branch_id IS ?",
        (patient_id, doctor["branch_id"]),
    ).fetchone()
    if patient is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Пациент не найден")
    return patient


@router.get("/patients/{patient_id}/visits")
def patient_visits(
    patient_id: int,
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    """Приёмы пациента: плановые сверху, затем история."""
    _branch_patient(db, patient_id, user)
    rows = db.execute(
        f"{VISIT_SELECT} WHERE v.patient_id = ? {ORDER_SQL}",
        (patient_id,),
    ).fetchall()
    return {"items": [visit_payload(r) for r in rows]}


# ---------- Документы пациента (В1—В4) ----------

def _branch_document(db: sqlite3.Connection, patient_id: int, doc_id: int,
                     doctor: sqlite3.Row) -> sqlite3.Row:
    """Документ пациента филиала — единый гвард для карточки/скачивания."""
    _branch_patient(db, patient_id, doctor)
    row = db.execute(
        "SELECT * FROM documents WHERE id = ? AND user_id = ?",
        (doc_id, patient_id),
    ).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Документ не найден")
    return row


def _mark_viewed(db: sqlite3.Connection, doc_id: int, patient_id: int,
                 doctor: sqlite3.Row) -> None:
    """Врач открыл содержимое документа: факт в аудит и пациенту (В4)."""
    db.execute(
        "UPDATE documents SET doctor_viewed_at = datetime('now', 'localtime') WHERE id = ?",
        (doc_id,),
    )
    record(db, "document.viewed_by_doctor", user_id=doctor["id"], entity="document",
           entity_id=doc_id, details={"patient_id": patient_id})


@router.get("/patients/{patient_id}/documents")
def patient_documents(
    patient_id: int,
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    """Документы пациента филиала: список с категориями и статусом распознавания."""
    _branch_patient(db, patient_id, user)
    rows = db.execute(
        """SELECT * FROM documents WHERE user_id = ?
           ORDER BY uploaded_at DESC, id DESC""",
        (patient_id,),
    ).fetchall()
    record(db, "patient.documents.read", user_id=user["id"], entity="patient", entity_id=patient_id)
    db.commit()
    return {"items": [doc_payload(r) for r in rows]}


@router.get("/patients/{patient_id}/documents/{doc_id}/download")
def patient_document_download(
    patient_id: int,
    doc_id: int,
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    """Скачивание документа пациента филиала: гвард филиала + аудит просмотра."""
    row = _branch_document(db, patient_id, doc_id, user)
    _mark_viewed(db, doc_id, patient_id, user)
    db.commit()
    from fastapi.responses import Response
    name = (row["filename"] or "document").replace('"', "")
    return Response(
        content=row["data"],
        media_type=row["mime"],
        headers={"Content-Disposition": f'attachment; filename="{name}"',
                 "Content-Security-Policy": "sandbox; default-src 'none'",
                 "Cache-Control": "private, no-store"},
    )


@router.get("/patients/{patient_id}/documents/{doc_id}/ocr")
def patient_document_ocr(
    patient_id: int,
    doc_id: int,
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    """Текст распознанного бланка для врача; открытие текста фиксируется."""
    row = _branch_document(db, patient_id, doc_id, user)
    _mark_viewed(db, doc_id, patient_id, user)
    db.commit()
    return ocr.ocr_payload(row, include_text=True)


@router.put("/visits/{visit_id}")
def complete_visit(
    visit_id: int,
    data: VisitCloseIn,
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    """Врач принимает пациента: заключение + рекомендации, приём завершён."""
    visit = db.execute(
        """
        SELECT v.id, v.status FROM visits v
        JOIN users u ON u.id = v.patient_id
        WHERE v.id = ? AND u.role = 'patient' AND u.branch_id IS ?
        """,
        (visit_id, user["branch_id"]),
    ).fetchone()
    if visit is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Приём не найден")
    if visit["status"] != "planned":
        raise HTTPException(status.HTTP_409_CONFLICT, "Приём уже обработан")

    db.execute(
        """
        UPDATE visits SET status = 'completed', doctor_id = ?, conclusion = ?,
                          recommendations = ?, updated_at = ?
        WHERE id = ?
        """,
        (user["id"], data.conclusion.strip(), data.recommendations.strip(),
         datetime.now().strftime("%Y-%m-%d %H:%M:%S"), visit_id),
    )
    db.commit()
    row = db.execute(f"{VISIT_SELECT} WHERE v.id = ?", (visit_id,)).fetchone()
    return visit_payload(row)


# ---------- Дневник самочувствия (Е2) и направления (Е3) ----------

@router.get("/patients/{patient_id}/symptoms")
def patient_symptoms(
    patient_id: int,
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    """Дневник самочувствия пациента филиала — только чтение."""
    _branch_patient(db, patient_id, user)
    rows = db.execute(
        "SELECT id, recorded_at, wellbeing, text FROM symptom_notes "
        "WHERE user_id = ? ORDER BY id DESC LIMIT 20",
        (patient_id,),
    ).fetchall()
    return {"items": [dict(r) for r in rows]}


@router.get("/patients/{patient_id}/orders")
def patient_orders(
    patient_id: int,
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    """Направления пациента филиала: плановые сверху, затем история."""
    _branch_patient(db, patient_id, user)
    rows = db.execute(
        """SELECT id, doctor_name, title, category, status, created_at, completed_at
           FROM doctor_orders WHERE patient_id = ?
           ORDER BY CASE status WHEN 'planned' THEN 0 ELSE 1 END, id DESC""",
        (patient_id,),
    ).fetchall()
    return {"items": [dict(r) for r in rows]}


@router.post("/patients/{patient_id}/orders", status_code=201)
def create_order(
    patient_id: int,
    data: OrderIn,
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    """Врач создаёт направление: «сдать анализ X», категория нужного бланка."""
    _branch_patient(db, patient_id, user)
    category = data.category.strip()
    if category:
        known = {c.key for c in doc_categories.DOC_CATEGORIES} | {doc_categories.OTHER.key}
        if category not in known:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Неизвестная категория")
    cursor = db.execute(
        """INSERT INTO doctor_orders (patient_id, doctor_id, doctor_name, title, category)
           VALUES (?, ?, ?, ?, ?)""",
        (patient_id, user["id"], user["name"].strip() or "Врач", data.title.strip(), category),
    )
    record(db, "order.create", user_id=user["id"], entity="patient", entity_id=patient_id,
           details={"order_id": int(cursor.lastrowid or 0), "category": category})
    db.commit()
    row = db.execute(
        """SELECT id, doctor_name, title, category, status, created_at, completed_at
           FROM doctor_orders WHERE id = ?""",
        (cursor.lastrowid,),
    ).fetchone()
    return dict(row)


@router.post("/orders/{order_id}/cancel")
def cancel_order(
    order_id: int,
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    """Врач отменяет плановое направление."""
    row = db.execute(
        """SELECT o.id, o.status FROM doctor_orders o
           JOIN users u ON u.id = o.patient_id
           WHERE o.id = ? AND u.role = 'patient' AND u.branch_id IS ?""",
        (order_id, user["branch_id"]),
    ).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Направление не найдено")
    if row["status"] != "planned":
        raise HTTPException(status.HTTP_409_CONFLICT, "Направление уже обработано")
    db.execute(
        "UPDATE doctor_orders SET status = 'cancelled', completed_at = NULL WHERE id = ?",
        (order_id,),
    )
    db.commit()
    fresh = db.execute(
        """SELECT id, doctor_name, title, category, status, created_at, completed_at
           FROM doctor_orders WHERE id = ?""",
        (order_id,),
    ).fetchone()
    return dict(fresh)


# ---------- ИИ-сводка пациента ----------

CARD_LABELS = (
    ("blood_type", "Группа крови"),
    ("allergies", "Аллергии"),
    ("chronic", "Хронические заболевания"),
    ("medications", "Постоянные лекарства"),
    ("surgeries", "Операции, госпитализации"),
    ("smoking", "Курение"),
    ("alcohol", "Алкоголь"),
    ("activity", "Физическая активность"),
)

# Расшифровка ответов опросника Минздрава (приказ 404н) для ИИ-сводки
SURVEY_LABELS: dict[str, str] = {
    "dx_hypertension": "гипертоническая болезнь",
    "dx_hypertension_rx": "принимает препараты от давления",
    "dx_chd": "ишемическая болезнь сердца (стенокардия)",
    "dx_cvd": "заболевание сосудов головного мозга",
    "dx_lung": "хроническое заболевание бронхов или лёгких",
    "dx_tb": "туберкулёз",
    "dx_diabetes": "сахарный диабет или повышенный сахар",
    "dx_diabetes_rx": "принимает препараты для снижения сахара",
    "dx_stomach": "заболевание желудка (гастрит, язва)",
    "dx_kidney": "хроническое заболевание почек",
    "dx_cancer": "злокачественное новообразование",
    "dx_cholesterol": "повышенный холестерин",
    "dx_cholesterol_rx": "принимает препараты от холестерина",
    "hx_mi_self": "был инфаркт миокарда",
    "hx_stroke_self": "был инсульт",
    "hx_mi_stroke_family": "инфаркт/инсульт у близких родственников в молодом возрасте",
    "hx_cancer_family": "злокачественные новообразования у близких родственников",
    "sym_chest_pain": "жжение/давление за грудиной при нагрузке или на холоде",
    "sym_chest_pain_relieves": "грудные боли проходят в покое или от нитроглицерина",
    "sym_sudden_weakness": "внезапная слабость в руке/ноге (маркер ТИА)",
    "sym_sudden_numbness": "внезапное онемение половины лица или конечности",
    "sym_vision_loss": "внезапная потеря зрения на один глаз",
    "sym_chronic_cough": "кашель с мокротой ~3 месяца в году",
    "sym_wheezing": "свистящие хрипы в груди",
    "sym_hemoptysis": "кровохарканье",
    "sym_epigastric": "боли в верхней части живота, отрыжка, тошнота",
    "sym_black_stool": "чёрный дегтеобразный стул (маркер кровотечения)",
    "sym_weight_loss": "похудение без видимых причин",
    "sym_rectal_pain": "боль в заднепроходном отверстии",
    "sym_blood_in_stool": "кровь в стуле",
    "smoking_now": "курит",
    "walking_30min": "ходит пешком ≥30 минут в день",
    "vegetables_daily": "есть 400–500 г овощей и фруктов ежедневно",
    "salting": "подсаливает пищу не пробуя",
    "drugs_last_year": "принимал психотропные/наркотические вещества без назначения",
}


def _survey_lines(survey_raw: str | None) -> list[str]:
    """Тревожные и значимые ответы опросника одной строкой на пункт."""
    if not survey_raw:
        return []
    try:
        data = json.loads(survey_raw)
    except (json.JSONDecodeError, TypeError):
        return []
    lines: list[str] = []
    for key, label in SURVEY_LABELS.items():
        if data.get(key) is True:
            lines.append(f"- {label}")
    cigarettes = data.get("cigarettes_per_day")
    if cigarettes:
        lines.append(f"- {SURVEY_LABELS['smoking_now']}: {cigarettes} сиг/день")
    audit = sum(data.get(k, 0) or 0 for k in ("alcohol_freq", "alcohol_portions", "alcohol_binge"))
    if audit > 0:
        lines.append(f"- баллы AUDIT-C (алкоголь): {audit}" + (" — риск пагубного потребления" if audit >= 6 else ""))
    other = str(data.get("other_complaints") or "").strip()
    if other:
        lines.append(f"- другие жалобы: {other}")
    return lines


def _build_summary_payload(db: sqlite3.Connection, patient: sqlite3.Row) -> str:
    """Собирает данные пациента в текст для ИИ-сводки.

    F034: реальные имя/пол/возраст подменяются на «Пациент N, X лет» —
    во внешний LLM уходят только клинические данные."""
    lines = [
        "Пациент:",
        f"- {llm_service.patient_alias(patient['id'], patient['age'])}",
    ]
    if patient["height_cm"]:
        lines.append(f"- рост: {patient['height_cm']} см")

    card = db.execute(
        "SELECT * FROM patient_cards WHERE user_id = ?", (patient["id"],)
    ).fetchone()
    lines.append("\nАнамнез (медкарта):")
    card_lines = [
        f"- {label}: {card[key]}" for key, label in CARD_LABELS
        if card is not None and card[key]
    ]
    lines.extend(card_lines or ["- не заполнен"])

    if card is not None:
        survey_lines = _survey_lines(card["survey"] if "survey" in card.keys() else None)
        if survey_lines:
            lines.append("\nОпросник Минздрава (анкета скрининга), значимые ответы:")
            lines.extend(survey_lines)

    measurements = db.execute(
        """
        SELECT m.recorded_at, m.systolic, m.diastolic, m.pulse, m.temperature, m.spo2,
               m.weight_kg, a.risk_level
        FROM measurements m LEFT JOIN analyses a ON a.measurement_id = m.id
        WHERE m.user_id = ? ORDER BY m.recorded_at DESC, m.id DESC LIMIT 10
        """,
        (patient["id"],),
    ).fetchall()
    lines.append("\nПоследние замеры (новые сверху):")
    risk_ru = {"green": "норма", "yellow": "внимание", "red": "ТРЕВОГА"}
    m_lines = []
    for m in measurements:
        parts = []
        if m["systolic"] and m["diastolic"]:
            parts.append(f"давление {m['systolic']:g}/{m['diastolic']:g}")
        if m["pulse"]:
            parts.append(f"пульс {m['pulse']:g}")
        if m["temperature"]:
            parts.append(f"температура {m['temperature']:g}")
        if m["spo2"]:
            parts.append(f"SpO2 {m['spo2']:g}%")
        if m["weight_kg"]:
            parts.append(f"вес {m['weight_kg']:g} кг")
        risk = risk_ru.get(m["risk_level"], "без разбора")
        m_lines.append(f"- {m['recorded_at']}: {', '.join(parts) or 'без показателей'} [{risk}]")
    lines.extend(m_lines or ["- замеров нет"])

    visits = db.execute(
        """
        SELECT visit_date, reason, complaints, status, conclusion, created_at
        FROM visits WHERE patient_id = ? ORDER BY id DESC LIMIT 5
        """,
        (patient["id"],),
    ).fetchall()
    lines.append("\nПриёмы:")
    v_lines = []
    for v in visits:
        status_ru = {"planned": "запланирован", "completed": "завершён", "cancelled": "отменён"}[v["status"]]
        entry = f"- {v['created_at']} ({status_ru}): {v['reason'] or 'цель не указана'}"
        if v["complaints"]:
            entry += f"; жалобы: {v['complaints']}"
        if v["conclusion"]:
            entry += f"; заключение врача: {v['conclusion']}"
        v_lines.append(entry)
    lines.extend(v_lines or ["- приёмов нет"])

    lines.append(
        "\nНапиши справку для врача перед приёмом: краткая характеристика пациента, "
        "анамнез, жалобы, динамика показателей и на что обратить внимание. "
        "Диагнозы не ставь."
    )
    return "\n".join(lines)


@router.post("/patients/{patient_id}/summary")
def ai_summary(
    patient_id: int,
    user: sqlite3.Row = Depends(auth.get_current_doctor),
    db: sqlite3.Connection = Depends(get_db),
):
    """ИИ-сводка о пациенте к приёму (LLM, без изменения данных)."""
    patient = _branch_patient(db, patient_id, user)
    if not _summary_limiter.allow(f"summary|{user['id']}"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Лимит ИИ-сводок исчерпан — повторите позже")
    record(db, "patient.summary.generate", user_id=user["id"], entity="patient", entity_id=patient_id)
    db.commit()
    payload = _build_summary_payload(db, patient)
    summary = llm_service.patient_summary(payload)
    if summary is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "ИИ-сводка сейчас недоступна")
    return {"summary": summary}
