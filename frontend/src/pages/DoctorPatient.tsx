// Карточка пациента: вкладки «Замеры», «Медкарта» (анкета + ИИ-сводка + печать)
// и «Приёмы» (жалобы пациента к визиту, заключения врача).
import { FormEvent, useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import * as api from '../api'
import { markSignalSeen } from '../api'
import IndicatorCard from '../components/IndicatorCard'
import { Summary } from '../components/Summary'
import RiskBadge from '../components/RiskBadge'
import { Icon } from '../components/Icon'
import AvatarPatient from '../components/AvatarPatient'
import OcrText from '../components/OcrText'
import { ALARM_KEYS } from '../components/AnamnesisSurvey'
import { CardFormFields, CardView, defaultCardForm } from '../components/CardAnamnesis'
import type { CardFormState } from '../components/CardAnamnesis'
import RiskSystems from '../components/RiskSystems'
import { Skeleton, SkeletonCard, SkeletonRows } from '../components/Skeleton'
import { categoryLabel, DOC_CATEGORIES } from './medcard/shared'
import '../styles/clinic-workspaces.css'
import type { DoctorOrder, DocumentItem, Measurement, MedCard, OcrResult, SymptomNote, User, DoctorNote, Visit, VisitStatus } from '../types'

const riskBadgeClass = {
  green: 'badge-green',
  yellow: 'badge-gold',
  red: 'badge-red',
} as const

const riskLabels = {
  green: 'Норма',
  yellow: 'Внимание',
  red: 'Тревога',
} as const

const STATUS_INFO: Record<VisitStatus, { cls: string; label: string }> = {
  planned: { cls: 'badge-teal', label: 'Запланирован' },
  completed: { cls: 'badge-green', label: 'Завершён' },
  cancelled: { cls: 'badge', label: 'Отменён' },
}

type Tab = 'measurements' | 'medcard' | 'visits' | 'documents'

const TABS: Array<{ key: Tab; label: string; icon: 'stethoscope' | 'care' | 'calendar' | 'doc' }> = [
  { key: 'measurements', label: 'Замеры', icon: 'stethoscope' },
  { key: 'medcard', label: 'Медкарта', icon: 'care' },
  { key: 'visits', label: 'Приёмы', icon: 'calendar' },
  { key: 'documents', label: 'Документы', icon: 'doc' },
]

function shortDate(iso: string): string {
  const d = new Date(iso.replace(' ', 'T'))
  return Number.isNaN(d.getTime()) ? 'Дата не указана' : d.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })
}

function fmtDate(iso: string): string {
  if (!iso) return '—'
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}.${m}.${y}`
}

function hasSurveyAlarm(card: MedCard | null) {
  if (!card?.survey) return false
  try {
    const answers = JSON.parse(card.survey) as Record<string, unknown> | null
    return Array.from(card.alarm_keys ?? ALARM_KEYS).some((key) => answers?.[key] === true)
  } catch {
    return false
  }
}

function sexLabel(sex: User['sex']): string {
  if (sex === 'male') return 'мужской'
  if (sex === 'female') return 'женский'
  return '—'
}

function NoteForm({ analysisId, onAdded }: { analysisId: number; onAdded: (n: DoctorNote) => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit() {
    const t = text.trim()
    if (!t) return
    setBusy(true)
    setError('')
    try {
      const note = await api.addDoctorNote(analysisId, t)
      onAdded(note)
      setText('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-2 mt-3 no-print">
      <textarea
        className="flip-input min-h-[64px]"
        placeholder="Комментарий пациенту: разбор показателей, что сделать дальше…"
        value={text}
        maxLength={1000}
        onChange={(e) => setText(e.target.value)}
        aria-label="Комментарий врача"
      />
      {error && <div className="text-[12.5px] text-coral-dark">{error}</div>}
      <button className="btn btn-primary w-fit" disabled={busy || !text.trim()} onClick={submit}>
        {busy ? 'Отправляем…' : 'Добавить комментарий'}
      </button>
    </div>
  )
}

// ---------- Вкладка «Замеры» (прежнее содержимое карточки) ----------

function MeasurementsTab({ items, selectedId, setSelectedId, onNoteAdded, onMarkSeen, signalBusy, signalError }: {
  items: Measurement[]
  selectedId: number | null
  setSelectedId: (id: number | null) => void
  onNoteAdded: (note: DoctorNote) => void
  onMarkSeen: (analysisId: number) => void
  signalBusy: boolean
  signalError: string
}) {
  const selected = items.find((m) => m.id === selectedId) ?? null
  const a = selected?.analysis ?? null

  return (
    <>
      <section className="panel">
        <h2 className="text-[15px] font-bold text-ink">
          Замеры <span className="text-ink-soft font-normal">· {items.length}</span>
        </h2>
        {items.length === 0 ? (
          <p className="text-[13px] text-ink-soft mt-4">Замеров пока нет</p>
        ) : (
          <div className="mt-3">
            {items.map((m) => (
              <button
                key={m.id}
                className="clinic-measurement-row w-full text-left"
                onClick={() => setSelectedId(m.id === selectedId ? null : m.id)}
                aria-expanded={m.id === selectedId}
              >
                <span className="row-avatar clinic-patient-avatar" aria-hidden="true">
                  {m.recorded_at.slice(8, 10)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`list-row-title block text-[13.5px] font-medium tabular-nums ${m.id === selectedId ? 'text-[#172554]' : 'text-ink'}`}>
                    <time dateTime={m.recorded_at.replace(' ', 'T')}>{shortDate(m.recorded_at)}</time>
                  </span>
                  <span className="block clinic-meta [overflow-wrap:anywhere]">
                    <Summary m={m} />
                  </span>
                </span>
                {m.analysis ? (
                  <span className={`${riskBadgeClass[m.analysis.risk_level]} badge shrink-0`}>
                    {riskLabels[m.analysis.risk_level]}
                  </span>
                ) : (
                  <span className="text-[12px] text-ink-soft shrink-0">Нет оценки</span>
                )}
                <span className="clinic-meta">
                  {m.id === selectedId ? 'Свернуть' : 'Открыть замер'}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {selected && !a && (
        <section className="panel mt-3" aria-label="Замер без оценки">
          <h2 className="clinic-section-title">Замер без оценки</h2>
          <p className="clinic-meta mt-2"><time dateTime={selected.recorded_at.replace(' ', 'T')}>{shortDate(selected.recorded_at)}</time></p>
          <p className="mt-2"><Summary m={selected} /></p>
        </section>
      )}
      {selected && a && (
        <section className="panel mt-3 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-[15px] font-medium text-ink">Разбор замера</h2>
              <RiskBadge level={a.risk_level} />
              {a.risk_level === 'red' && !a.doctor_seen_at && (
                <button className="btn btn-ghost btn-sm no-print"
                        disabled={signalBusy} onClick={() => onMarkSeen(a.id)}>
                  {signalBusy ? 'Отмечаем…' : 'Отметить просмотренным'}
                </button>
              )}
            </div>

            <span className="text-[11.5px] text-ink-soft tabular-nums">анализ от {shortDate(a.created_at)}</span>
          </div>

          {signalError && <p className="text-sm text-coral-dark" role="alert">{signalError}</p>}
          <div className="grid md:grid-cols-2 gap-3">
            {a.findings.map((f) => <IndicatorCard key={f.key} finding={f} />)}
          </div>

          <div className="doc-block">
            <h3 className="text-[15px] font-medium text-ink">
              Комментарии врача {a.notes && a.notes.length > 0 && <span className="text-ink-soft font-normal">· {a.notes.length}</span>}
            </h3>

            {a.notes && a.notes.length > 0 ? (
              <div className="flex flex-col gap-2">
                {a.notes.map((n) => (
                  <div key={n.id} className="flip-card flip-card--gold">
                    <div className="text-[11.5px] text-ink-soft tabular-nums">
                      {n.doctor_name} · {n.created_at.slice(0, 16)}
                    </div>
                    <p className="text-[13px] leading-relaxed text-ink mt-1.5">{n.text}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="clinic-meta">Комментариев пока нет. Добавленный комментарий увидит пациент.</p>
            )}

            <NoteForm analysisId={a.id} onAdded={onNoteAdded} />
          </div>
        </section>
      )}
    </>
  )
}

// ---------- Вкладка «Медкарта»: анкета + ИИ-сводка + печать ----------

function MedcardTab({ patientId, items, card, onCardSaved }: {
  patientId: string
  items: Measurement[]
  card: MedCard
  onCardSaved: (card: MedCard) => void
}) {
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<CardFormState>(defaultCardForm(card))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // ИИ-сводка
  const [summary, setSummary] = useState('')
  const [summaryBusy, setSummaryBusy] = useState(false)
  const [summaryError, setSummaryError] = useState('')

  function setField(key: keyof CardFormState, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      onCardSaved(await api.updatePatientMedCard(patientId, form))
      setEditing(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить')
    } finally {
      setBusy(false)
    }
  }

  async function askSummary() {
    setSummaryBusy(true)
    setSummaryError('')
    setSummary('')
    try {
      setSummary((await api.fetchPatientSummary(patientId)).summary)
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Не удалось получить сводку')
    } finally {
      setSummaryBusy(false)
    }
  }

  if (editing) {
    return (
      <>
        <form onSubmit={save} className="doc-block flex flex-col gap-4 no-print">
          <h2 className="text-[15px] font-medium text-ink">Правка анкеты пациента</h2>
          <CardFormFields form={form} setField={setField} />
          {error && <div className="text-[12.5px] text-coral-dark">{error}</div>}
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Отмена</button>
          </div>
        </form>
        <div className="hidden print:block">
          <h3 className="clinic-section-title mb-3">Анкета-анамнез</h3>
          <CardView card={card} alarmKeys={card.alarm_keys} />
        </div>
      </>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Риск-профиль по системам: картина одним взглядом */}
      <RiskSystems items={items} survey={card.survey} alarmKeys={card.alarm_keys} />

      {/* Сводка к приёму */}
      <section className="doc-block">
        <h2 className="text-[15px] font-medium text-ink">Сводка к приёму</h2>
        {summaryBusy && <p className="text-[13px] text-ink-soft mt-3">Готовим сводку по данным пациента…</p>}
        {!summaryBusy && summary && (
          <p className="text-[13px] leading-relaxed text-ink whitespace-pre-wrap mt-3">{summary}</p>
        )}
        {!summaryBusy && !summary && summaryError && (
          <div className="text-[12.5px] text-coral-dark mt-2">{summaryError}</div>
        )}
        {!summaryBusy && !summary && !summaryError && (
          <p className="text-[13px] text-ink-soft leading-relaxed mt-3">
            Языковая модель обобщит анкету, последние замеры и записи о приёмах.
          </p>
        )}
        {summary && (
          <p className="text-[11.5px] text-ink-soft mt-3">
            Источник · языковая модель. Сверьте сводку с записями в медкарте.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2 mt-4 no-print">
          <button className="btn btn-ghost btn-sm" disabled={summaryBusy} onClick={askSummary}>
            {summary ? 'Обновить сводку' : 'Сгенерировать сводку'}
          </button>
        </div>
      </section>

      {/* Анкета */}
      <div id="psec-questionnaire" className="doc-block scroll-mt-32">
        <h2 className="text-[15px] font-medium text-ink mb-3">Анкета-анамнез</h2>
        <CardView card={card} alarmKeys={card.alarm_keys} />
        <div className="mt-4 no-print">
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => { setForm(defaultCardForm(card)); setError(''); setEditing(true) }}
          >
            Редактировать анкету
          </button>
        </div>
      </div>

      {/* Направления врача (Е3) и дневник самочувствия (Е2) */}
      <OrdersSection patientId={patientId} />
      <SymptomsSection patientId={patientId} />
    </div>
  )
}

// ---------- Вкладка «Приёмы» ----------

function CloseVisitForm({ visit, onDone }: { visit: Visit; onDone: (visit: Visit) => void }) {
  const [conclusion, setConclusion] = useState('')
  const [recommendations, setRecommendations] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!conclusion.trim()) return
    setBusy(true)
    setError('')
    try {
      onDone(await api.completeVisit(visit.id, conclusion.trim(), recommendations.trim()))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось завершить приём')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="no-print mt-3 flex flex-col gap-3 bg-[#e9eef2] rounded-md p-4 border border-line">
      <div className="text-[13px] font-medium text-ink">Принять пациента</div>
      <div>
        <label className="flip-label" htmlFor="cl-conclusion">Заключение</label>
        <textarea id="cl-conclusion" className="flip-input min-h-[64px]" maxLength={2000} required
                  placeholder="что увидели, что порекомендовали пациенту"
                  value={conclusion} onChange={(e) => setConclusion(e.target.value)} />
      </div>
      <div>
        <label className="flip-label" htmlFor="cl-recommendations">Рекомендации</label>
        <textarea id="cl-recommendations" className="flip-input min-h-[56px]" maxLength={2000}
                  placeholder="что делать дальше (необязательно)"
                  value={recommendations} onChange={(e) => setRecommendations(e.target.value)} />
      </div>
      {error && <div className="text-[12.5px] text-coral-dark">{error}</div>}
      <button className="btn btn-primary btn-sm w-fit" disabled={busy || !conclusion.trim()}>
        {busy ? 'Сохраняем…' : 'Завершить приём'}
      </button>
    </form>
  )
}

function VisitsTab({ visits, onVisits }: {
  visits: Visit[]
  onVisits: (visits: Visit[]) => void
}) {
  const [openId, setOpenId] = useState<number | null>(null)

  function onDone(done: Visit) {
    onVisits(visits.map((v) => (v.id === done.id ? done : v)))
    setOpenId(null)
  }

  const planned = visits.filter((v) => v.status === 'planned')
  const history = visits.filter((v) => v.status !== 'planned')

  return (
    <div className="flex flex-col gap-4">
      <section className="panel">
        <h2 className="text-[15px] font-bold text-ink mb-3">
          Ждут приёма <span className="text-ink-soft font-normal">· {planned.length}</span>
        </h2>
        {planned.length === 0 ? (
          <div className="py-8 text-[13px] text-ink-soft">
            Плановых приёмов нет.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {planned.map((v) => (
              <div key={v.id} className="flip-card">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`badge ${STATUS_INFO[v.status].cls}`}>
                    {v.visit_date ? `приём ${fmtDate(v.visit_date)}` : 'дата не указана'}
                  </span>
                  {v.reason && <span className="text-[13px] font-medium text-ink">{v.reason}</span>}
                </div>
                <div className="mt-2.5">
                  <div className="text-[11px] text-ink-soft">Жалобы пациента</div>
                  <p className="text-[13.5px] leading-relaxed text-ink whitespace-pre-wrap mt-1">{v.complaints}</p>
                </div>
                {openId === v.id ? (
                  <CloseVisitForm visit={v} onDone={onDone} />
                ) : (
                  <button className="btn btn-ghost btn-sm mt-3 no-print" onClick={() => setOpenId(v.id)}>
                    Принять пациента
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <h2 className="text-[15px] font-bold text-ink mb-3">
          История приёмов <span className="text-ink-soft font-normal">· {history.length}</span>
        </h2>
        {history.length === 0 ? (
          <div className="text-[13px] text-ink-soft">Завершённых и отменённых приёмов пока нет.</div>
        ) : (
          <div className="flex flex-col gap-2">
            {history.map((v) => (
              <div key={v.id} className={`flip-card ${v.status === 'cancelled' ? 'opacity-60' : ''}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`badge ${STATUS_INFO[v.status].cls}`}>{STATUS_INFO[v.status].label}</span>
                  <span className="text-[11.5px] text-ink-soft tabular-nums">
                    {v.visit_date ? `${fmtDate(v.visit_date)} · ` : ''}запись от {fmtDate(v.created_at)}
                  </span>
                </div>
                {v.reason && <div className="text-[13px] font-medium text-ink mt-1.5">{v.reason}</div>}
                <p className="text-[13px] leading-relaxed text-ink-soft mt-1 whitespace-pre-wrap">{v.complaints}</p>
                {v.conclusion && (
                  <div className="mt-3 pt-3 border-t border-line">
                    <div className="text-[11px] text-ink-soft">Заключение</div>
                    <p className="text-[13px] leading-relaxed text-ink whitespace-pre-wrap mt-1">{v.conclusion}</p>
                    {v.recommendations && (
                      <p className="text-[13px] leading-relaxed text-ink-soft whitespace-pre-wrap mt-1.5">
                        <span className="text-ink font-medium">Рекомендации: </span>{v.recommendations}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

// ---------- Вкладка «Документы» (В2): результаты исследований пациента ----------

function DocumentsDoctorTab({ patientId }: { patientId: string }) {
  const [docs, setDocs] = useState<DocumentItem[] | null>(null)
  const [error, setError] = useState('')
  const [openDoc, setOpenDoc] = useState<{ id: number; ocr: OcrResult } | null>(null)
  const [textBusy, setTextBusy] = useState<number | null>(null)

  function load() {
    setError('')
    setDocs(null)
    api.fetchPatientDocuments(patientId)
      .then((d) => setDocs(d.items))
      .catch((e) => setError(e instanceof Error ? e.message : 'Не удалось загрузить документы'))
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [patientId])

  async function showText(doc: DocumentItem) {
    if (openDoc?.id === doc.id) { setOpenDoc(null); return }
    setTextBusy(doc.id)
    setError('')
    try {
      const ocr = await api.fetchPatientDocumentOcr(patientId, doc.id)
      setOpenDoc({ id: doc.id, ocr })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось открыть текст')
    } finally {
      setTextBusy(null)
    }
  }

  async function download(doc: DocumentItem) {
    const resp = await fetch(`/api/doctor/patients/${patientId}/documents/${doc.id}/download`, {
      credentials: 'same-origin',
    })
    if (!resp.ok) return
    const blob = await resp.blob()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = doc.filename
    a.click()
    URL.revokeObjectURL(a.href)
  }

  function fmtSize(n: number): string {
    if (n > 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' МБ'
    return Math.max(1, Math.round(n / 1024)) + ' КБ'
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flip-hint">
        Результаты исследований, загруженные пациентом. Открытие текста или скачивание
        фиксируется — пациент видит, что врач открывал документ.
      </div>
      {error && <div className="text-[12.5px] text-coral-dark">{error}</div>}
      {docs === null ? (
        <SkeletonRows rows={3} />
      ) : docs.length === 0 ? (
        <div className="py-8 text-[13px] text-ink-soft">
          Пациент ещё не загрузил ни одного документа.
        </div>
      ) : (
        <div className="divide-y divide-[#e5e7eb]">
          {docs.map((d) => (
            <div key={d.id} className="py-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="emoji-box"><Icon name="doc" size={18} /></span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium text-ink [overflow-wrap:anywhere]">{d.title}</div>
                  <div className="text-xs text-ink-soft">
                    {categoryLabel(d.category)} · {fmtSize(d.size)} · {d.uploaded_at.slice(0, 16).replace('T', ' ')}
                  </div>
                </div>
                <button className="btn btn-ghost btn-sm no-print" disabled={textBusy === d.id}
                        onClick={() => showText(d)}
                        title="Показать распознанный текст">
                  {openDoc?.id === d.id ? 'Свернуть' : 'Текст'}
                </button>
                <button className="btn btn-ghost btn-sm no-print" onClick={() => download(d)}
                        aria-label={'Скачать ' + d.title}>
                  <Icon name="download" size={16} />
                </button>
              </div>
              {openDoc?.id === d.id && (
                <div className="mt-3 pl-[30px]">
                  {openDoc.ocr.status === 'ready' && openDoc.ocr.text ? (
                    <OcrText text={openDoc.ocr.text} raw={openDoc.ocr.text_raw} />
                  ) : (
                    <p className="text-[13px] text-ink-soft">
                      Документ ещё не распознан — пациент может запустить распознавание в медкарте.
                    </p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------- Дневник самочувствия пациента (Е2, только чтение) ----------

const WELLBEING_LABELS = ['Очень плохо', 'Плохо', 'Средне', 'Хорошо', 'Отлично']

function SymptomsSection({ patientId }: { patientId: string }) {
  const [notes, setNotes] = useState<SymptomNote[] | null>(null)

  useEffect(() => {
    api.fetchPatientSymptoms(patientId).then((d) => setNotes(d.items)).catch(() => setNotes([]))
  }, [patientId])

  if (!notes || notes.length === 0) return null

  return (
    <div className="doc-block">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h2 className="text-[15px] font-medium text-ink">Дневник самочувствия</h2>
        <span className="text-[11.5px] text-ink-soft">· {notes.length}</span>
      </div>
      <div className="flex flex-col gap-2">
        {notes.map((n) => (
          <div key={n.id} className="flip-card">
            <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-ink-soft tabular-nums">
              <span>{n.recorded_at.slice(0, 16).replace('T', ' ')}</span>
              <span className="badge badge-teal">{WELLBEING_LABELS[n.wellbeing - 1]}</span>
            </div>
            <p className="text-[13px] leading-relaxed text-ink whitespace-pre-wrap mt-1.5">{n.text}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------- Направления врача (Е3): «сдать анализ X» ----------

function OrdersSection({ patientId }: { patientId: string }) {
  const [orders, setOrders] = useState<DoctorOrder[] | null>(null)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function load() {
    api.fetchPatientOrders(patientId).then((d) => setOrders(d.items)).catch(() => setOrders([]))
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [patientId])

  async function create(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    setBusy(true)
    setError('')
    try {
      const order = await api.createPatientOrder(patientId, {
        title: title.trim(),
        category: category || undefined,
      })
      setOrders((prev) => prev ? [order, ...prev] : [order])
      setTitle('')
      setCategory('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать направление')
    } finally {
      setBusy(false)
    }
  }

  async function cancel(order: DoctorOrder) {
    const done = await api.cancelPatientOrder(order.id).catch(() => null)
    if (done) setOrders((prev) => prev?.map((o) => (o.id === done.id ? done : o)) ?? prev)
  }

  const planned = orders?.filter((o) => o.status === 'planned') ?? []
  const history = orders?.filter((o) => o.status !== 'planned') ?? []

  return (
    <div className="doc-block">
      <h2 className="text-[15px] font-medium text-ink mb-1">Направления</h2>
      <p className="text-[12px] text-ink-soft mb-4">
        «Сдать анализ X» — чеклист появится у пациента в медкарте. Категория подскажет,
        какой бланк загрузить в Документы.
      </p>

      <form onSubmit={create} className="no-print flex flex-wrap items-end gap-2">
        <div className="flex-1 min-w-0 basis-52">
          <label className="flip-label" htmlFor="order-title">Что сдать</label>
          <input id="order-title" className="flip-input" maxLength={200} required
                 placeholder="Общий анализ крови, ТТГ…"
                 value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="min-w-[180px]">
          <label className="flip-label" htmlFor="order-category">Категория бланка</label>
          <select id="order-category" className="flip-input" value={category}
                  onChange={(e) => setCategory(e.target.value)}>
            <option value="">Не указана</option>
            {DOC_CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>{c.label}</option>
            ))}
          </select>
        </div>
        <button className="btn btn-primary" disabled={busy || !title.trim()}>
          {busy ? 'Создаём…' : 'Создать направление'}
        </button>
      </form>
      {error && <div className="text-[12.5px] text-coral-dark mt-2">{error}</div>}

      {orders !== null && orders.length > 0 && (
        <div className="flex flex-col gap-2 mt-4">
          {planned.map((o) => (
            <div key={o.id} className="flip-card flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium text-ink">{o.title}</div>
                <div className="text-[11.5px] text-ink-soft mt-0.5">
                  {o.doctor_name || 'Врач'} · запись от {o.created_at.slice(0, 10)}
                  {o.category && <> · «{categoryLabel(o.category)}»</>}
                </div>
              </div>
              <button className="btn btn-ghost btn-sm text-coral no-print" onClick={() => cancel(o)}>
                Отменить
              </button>
            </div>
          ))}
          {history.map((o) => (
            <div key={o.id} className={`flip-card ${o.status === 'cancelled' ? 'opacity-60' : ''}`}>
              <div className="text-[13px] text-ink-soft">
                <span className="text-ink font-medium">{o.title}</span>
                {' — '}{o.status === 'done' ? 'выполнено пациентом' : 'отменено'}
                {o.completed_at && <> · {o.completed_at.slice(0, 10)}</>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------- Страница ----------

export default function DoctorPatient() {
  const { id } = useParams()
  const { hash } = useLocation()
  const [patient, setPatient] = useState<User | null>(null)
  const [items, setItems] = useState<Measurement[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [card, setCard] = useState<MedCard | null>(null)
  const [cardLoading, setCardLoading] = useState(true)
  const [cardError, setCardError] = useState('')
  const [visits, setVisits] = useState<Visit[]>([])
  const [signalError, setSignalError] = useState('')
  const [signalBusy, setSignalBusy] = useState(false)
  const [error, setError] = useState('')

  function loadCard() {
    setCardLoading(true)
    setCardError('')
    api.fetchPatientMedCard(id!)
      .then(setCard)
      .catch((e) => setCardError(e instanceof Error ? e.message : 'Не удалось загрузить медкарту'))
      .finally(() => setCardLoading(false))
  }

  useEffect(() => {
    api.fetchPatient(id!)
      .then((d) => {
        setPatient(d.patient)
        setItems(d.items)
        const first = d.items.find((m) => m.analysis?.risk_level === 'red' && !m.analysis.doctor_seen_at)
          ?? d.items.find((m) => m.analysis) ?? d.items[0]
        if (first) setSelectedId(first.id)
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Ошибка загрузки'))
    loadCard()
    api.fetchPatientVisits(id!).then((d) => setVisits(d.items)).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  useEffect(() => {
    if (!patient || !hash.startsWith('#psec-') || (hash === '#psec-questionnaire' && !card)) return
    const frame = requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [patient, hash, card])

  if (error) {
    return (
      <div className="py-10 text-center">
        <p className="text-[13.5px] text-coral-dark mb-4">{error}</p>
        <Link to="/patients" className="btn btn-ghost">К списку пациентов</Link>
      </div>
    )
  }
  if (!patient) {
    return (
      <div className="flex flex-col gap-6" aria-busy>
        <Skeleton w="45%" h={26} r={4} />
        <SkeletonCard lines={2} />
        <SkeletonRows rows={4} />
      </div>
    )
  }

  async function markSignal(aid: number) {
    if (signalBusy) return
    setSignalBusy(true)
    setSignalError('')
    try {
      await markSignalSeen(aid)
      setItems((prev) => prev.map((m) => (
        m.analysis && m.analysis.id === aid
          ? { ...m, analysis: { ...m.analysis, doctor_seen_at: new Date().toISOString() } }
          : m
      )))
    } catch (err) {
      setSignalError(err instanceof Error ? err.message : 'Не удалось отметить сигнал')
    } finally {
      setSignalBusy(false)
    }
  }

  const plannedCount = visits.filter((v) => v.status === 'planned').length
  const pendingSignal = items.find((m) => m.analysis?.risk_level === 'red' && !m.analysis.doctor_seen_at)
  const lastAssessed = items.find((m) => m.analysis)
  const highlighted = pendingSignal ?? lastAssessed ?? items[0]
  const assessment = highlighted?.analysis
  const surveyAlarm = hasSurveyAlarm(card)
  const next = pendingSignal || assessment?.risk_level === 'red'
    ? { section: 'measurements', label: 'Разобрать замер' }
    : surveyAlarm ? { section: 'questionnaire', label: 'Открыть опросник' }
      : plannedCount > 0 ? { section: 'visits', label: 'Смотреть приёмы' }
        : highlighted ? { section: 'measurements', label: 'Смотреть замеры' }
          : { section: 'medcard', label: 'Открыть медкарту' }

  function onNoteAdded(note: DoctorNote) {
    setItems((prev) => prev.map((m) => (
      m.id === selectedId && m.analysis
        ? { ...m, analysis: { ...m.analysis, doctor_seen_at: m.analysis.doctor_seen_at ?? note.created_at, notes: [...(m.analysis.notes ?? []), note] } }
        : m
    )))
  }

  return (
    <div className="clinic-workspace clinic-patient-detail flex flex-col gap-7">
      <header className="pb-5 border-b border-line">
        <Link to="/patients" className="quiet-link no-print">
          <Icon name="chevron-left" size={13} /> К списку
        </Link>
        <h1 className="page-title mt-3 [overflow-wrap:anywhere]">{patient.name || 'Имя не указано'}</h1>
        <div className="clinic-patient-overview mt-4">
          <div>
            {assessment ? <span className={`badge ${riskBadgeClass[assessment.risk_level]}`}>{riskLabels[assessment.risk_level]}</span>
              : <span className="clinic-meta">{highlighted ? 'Нет оценки замера' : 'Нет замеров'}</span>}
            {pendingSignal && <p className="clinic-meta mt-1">Сигнал ещё не просмотрен</p>}
            {surveyAlarm && <p className="clinic-meta mt-1">В опроснике есть тревожные ответы</p>}
          </div>
          {highlighted && (
            <div className="clinic-meta tabular-nums">
              {pendingSignal && assessment ? 'Сигнал сформирован' : assessment ? 'Последний замер с оценкой' : 'Последний замер'}
              <time className="block text-ink" dateTime={(pendingSignal && assessment ? assessment.created_at : highlighted.recorded_at).replace(' ', 'T')}>
                {shortDate(pendingSignal && assessment ? assessment.created_at : highlighted.recorded_at)}
              </time>
            </div>
          )}
          <a href={`#psec-${next.section}`} className="btn btn-primary no-print w-fit"
             onClick={() => { if (next.section === 'measurements' && highlighted) setSelectedId(highlighted.id) }}>{next.label}</a>
        </div>
      </header>

      {/* Профиль: аватар + мета-строка */}
      <section className="flex flex-wrap items-center gap-x-8 gap-y-4">
        <span className="row-avatar clinic-patient-avatar" aria-hidden="true">
          <AvatarPatient size={26} />
        </span>
        <dl className="min-w-0 flex flex-wrap gap-x-8 gap-y-3 text-[13px] [overflow-wrap:anywhere]">
          <div>
            <dt className="text-[11px] text-ink-soft">Email</dt>
            <dd className="text-ink mt-0.5">{patient.email}</dd>
          </div>
          {patient.phone && (
            <div>
              <dt className="text-[11px] text-ink-soft">Телефон</dt>
              <dd className="text-ink mt-0.5 tabular-nums">{patient.phone}</dd>
            </div>
          )}
          <div>
            <dt className="text-[11px] text-ink-soft">Возраст</dt>
            <dd className="text-ink mt-0.5 tabular-nums">{patient.age ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-ink-soft">Пол</dt>
            <dd className="text-ink mt-0.5">{sexLabel(patient.sex)}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-ink-soft">Рост</dt>
            <dd className="text-ink mt-0.5 tabular-nums">{patient.height_cm ? `${patient.height_cm} см` : '—'}</dd>
          </div>
        </dl>
      </section>

      {/* Содержание документа */}
      <nav className="doc-toc no-print" aria-label="Разделы карты пациента">
        {TABS.map((t) => (
          <a
            key={t.key}
            href={`#psec-${t.key}`}
            onClick={(e) => {
              e.preventDefault()
              document.getElementById(`psec-${t.key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }}
          >
            {t.label}
            {t.key === 'visits' && plannedCount > 0 && (
              <span className="ml-1.5 text-ink-soft tabular-nums">{plannedCount}</span>
            )}
          </a>
        ))}
      </nav>

      <section id="psec-measurements" className="scroll-mt-32">
        <MeasurementsTab
          items={items}
          selectedId={selectedId}
          setSelectedId={setSelectedId}
          onNoteAdded={onNoteAdded}
          onMarkSeen={markSignal}
          signalBusy={signalBusy}
          signalError={signalError}
        />
      </section>

      <section id="psec-medcard" className="scroll-mt-32">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-line">
          <h2 className="clinic-section-title">Медкарта</h2>
          {card && !cardLoading && !cardError && <button className="btn btn-ghost no-print" onClick={() => window.print()}>Печать карточки</button>}
        </div>
        <div className="mt-6">
          {(cardLoading || cardError || !card) && (
            <>
              {cardLoading && (
                <div className="flex flex-col gap-6" aria-busy>
                  <Skeleton w="38%" h={20} r={4} />
                  <SkeletonCard lines={4} />
                </div>
              )}
              {!cardLoading && cardError && (
                <div className="flex flex-col items-start gap-3">
                  <div className="text-[12.5px] text-coral-dark">{cardError}</div>
                  <button className="quiet-link text-[12.5px]" onClick={loadCard}>Повторить</button>
                </div>
              )}
            </>
          )}
          {!cardLoading && !cardError && card && (
            <MedcardTab patientId={id!} items={items} card={card} onCardSaved={setCard} />
          )}
        </div>
      </section>

      <section id="psec-visits" className="scroll-mt-32">
        <h2 className="text-[19px] font-bold tracking-[-0.02em] text-ink pb-3 border-b border-line">
          Приёмы
        </h2>
        <div className="mt-6">
          <VisitsTab visits={visits} onVisits={setVisits} />
        </div>
      </section>

      <section id="psec-documents" className="scroll-mt-32">
        <h2 className="text-[19px] font-bold tracking-[-0.02em] text-ink pb-3 border-b border-line">
          Документы
        </h2>
        <div className="mt-6">
          <DocumentsDoctorTab patientId={id!} />
        </div>
      </section>
    </div>
  )
}
