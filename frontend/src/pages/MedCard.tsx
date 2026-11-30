// Медкарта пациента: анкета-анамнез + приёмы (жалобы пациента, заключения врача).
// Компоненты вкладок разнесены по pages/medcard/* (см. TECH_DEBT_AUDIT.md F008).
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import * as api from '../api'
import { Icon } from '../components/Icon'
import EmptyArt from '../components/EmptyArt'
import ArtSlot from '../components/art/ArtSlot'
import CheckupHorizon from '../components/art/CheckupHorizon'
import RiskSystems from '../components/RiskSystems'
import AnamnesisSurvey from '../components/AnamnesisSurvey'
import MeasurementsHistory from '../components/MeasurementsHistory'
import { repeatLastMeasurement } from '../api'
import type { Goals, Measurement, MedCard, RiskLevel, Visit } from '../types'
import { Skeleton, SkeletonCard } from '../components/Skeleton'
import AnamnesisForm from './medcard/AnamnesisForm'
import BookingMenu from './medcard/BookingMenu'
import DoctorNotesBlock from './medcard/DoctorNotesBlock'
import DocumentsTab from './medcard/DocumentsTab'
import GoalsEditor from './medcard/GoalsEditor'
import LabTrends from './medcard/LabTrends'
import OrdersBlock from './medcard/OrdersBlock'
import PressureDiary from './medcard/PressureDiary'
import SymptomDiary from './medcard/SymptomDiary'
import VisitCard from './medcard/VisitCard'
import VisitForm from './medcard/VisitForm'
import { TABS } from './medcard/shared'
import type { CardTab } from './medcard/shared'

const RISK_BADGE: Record<RiskLevel, string> = {
  green: 'badge-green',
  yellow: 'badge-gold',
  red: 'badge-red',
}
const RISK_LABEL: Record<RiskLevel, string> = {
  green: 'Норма',
  yellow: 'Внимание',
  red: 'Тревога',
}

export default function MedCard() {
  const [params] = useSearchParams()
  // Медкарта — один документ: разделы идут подряд, ?tab= остаётся для
  // старых ссылок и просто прокручивает к нужному разделу.
  const requested = params.get('tab')
  const tab: CardTab = TABS.some((t) => t.id === requested) ? (requested as CardTab) : 'overview'
  const [card, setCard] = useState<MedCard | null>(null)
  const [visits, setVisits] = useState<Visit[]>([])
  const [items, setItems] = useState<Measurement[]>([])
  const [showVisitForm, setShowVisitForm] = useState(false)
  const [editing, setEditing] = useState<Visit | null>(null)
  const [prefillReason, setPrefillReason] = useState('')
  const [bookMenu, setBookMenu] = useState<string | null>(null) // причина из риск-блока
  const [showSurvey, setShowSurvey] = useState(false)
  const [error, setError] = useState('')
  const [goals, setGoals] = useState<Goals>({ steps: null, sleep: null, water: null, weight: null })
  const [goalsLoaded, setGoalsLoaded] = useState(false)
  const [goalsError, setGoalsError] = useState('')
  const [diaryBusy, setDiaryBusy] = useState('')
  const [diaryMsg, setDiaryMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  // Счётчики плиток хаба: документы, заметки врача, направления к сдаче
  const [docsCount, setDocsCount] = useState<number | null>(null)
  const [notesCount, setNotesCount] = useState<number | null>(null)
  const [ordersPlanned, setOrdersPlanned] = useState<number | null>(null)

  // Цели грузятся асинхронно: «Сохранить» активна только после успешной загрузки —
  // иначе пустая форма молча перезапишет цели на сервере. При сбое — ошибка и «Повторить».
  function loadGoals() {
    setGoalsError('')
    setGoalsLoaded(false)
    api.fetchGoals()
      .then(setGoals)
      .then(() => setGoalsLoaded(true))
      .catch(() => setGoalsError('Не удалось загрузить цели'))
  }

  useEffect(() => {
    api.fetchMedCard().then(setCard).catch((e) => setError(e instanceof Error ? e.message : 'Ошибка загрузки'))
    api.fetchMyVisits().then((d) => setVisits(d.items)).catch(() => {})
    api.listMeasurements(30).then((d) => setItems(d.items)).catch(() => {})
    loadGoals()
    api.fetchDocuments().then((d) => setDocsCount(d.items.length)).catch(() => setDocsCount(0))
    api.fetchMyNotes().then((d) => setNotesCount(d.items.length)).catch(() => setNotesCount(0))
    api.fetchMyOrders()
      .then((d) => setOrdersPlanned(d.items.filter((o) => o.status === 'planned').length))
      .catch(() => setOrdersPlanned(0))
     
  }, [])

  // ?tab= из старых ссылок и поиска: мягко подводим к нужному разделу.
  // Повторяем после догрузки — высота секций выше меняется, и первый
  // прыжок иначе оказывается в середине соседнего раздела.
  useEffect(() => {
    if (!card || requested === null || requested === 'overview') return
    const jump = () => document.getElementById(`sec-${tab}`)?.scrollIntoView({ block: 'start' })
    jump()
    const t = window.setTimeout(jump, 700)
    return () => window.clearTimeout(t)
  }, [card, requested, tab])

  if (error && !card) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-[13.5px] text-coral-dark">{error}</p>
      </div>
    )
  }
  if (!card) {
    return (
      <div className="flex flex-col gap-8" aria-busy>
        <Skeleton w="30%" h={14} r={4} />
        <Skeleton w="34%" h={44} r={6} />
        <SkeletonCard lines={4} />
        <SkeletonCard lines={3} />
      </div>
    )
  }

  function onVisitDone(visit: Visit, isEdit: boolean) {
    setVisits((prev) => isEdit ? prev.map((v) => (v.id === visit.id ? visit : v)) : [visit, ...prev])
    setShowVisitForm(false)
    setEditing(null)
    setPrefillReason('')
    setBookMenu(null)
  }

  function startEdit(visit: Visit) {
    setEditing(visit)
    setPrefillReason('')
    setBookMenu(null)
    setShowVisitForm(true)
  }

  // CTA из риск-профиля: предложить способы записи к реальному врачу
  function bookFromRisk(reason: string) {
    setEditing(null)
    setShowVisitForm(false)
    setBookMenu(reason)
    document.getElementById('visits-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function bookInApp() {
    const reason = bookMenu ?? ''
    setBookMenu(null)
    setPrefillReason(reason)
    setShowVisitForm(true)
  }

  // Опросник МЗ завершён: JSON ответов + человекочитаемый список диагнозов
  async function onSurveySaved(surveyJson: string, chronicText: string) {
    try {
      const updated = await api.updateMedCard({
        survey: surveyJson,
        ...(chronicText ? { chronic: chronicText } : {}),
      })
      setCard((prev) => (prev ? { ...prev, survey: updated.survey, chronic: updated.chronic, updated_by: 'patient', updated_at: updated.updated_at } : prev))
      setShowSurvey(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить опросник')
    }
  }

  const plannedCount = visits.filter((v) => v.status === 'planned').length

  function jump(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const last = items[0] ?? null
  const risk = last?.analysis?.risk_level ?? null
  const nextPlanned = visits.find((v) => v.status === 'planned') ?? null
  const fmt = (n: number | null) => (n === null ? '…' : String(n))
  const fmtShort = (iso: string) => (iso || '').slice(0, 10).split('-').reverse().join('.')

  return (
    <div className="flex flex-col gap-10 page-enter">
      <header className="pb-6 border-b border-line">
        <h1 className="page-title">Медкарта</h1>
        <button className="quiet-link no-print mt-3" onClick={() => window.print()}>
          <Icon name="download" size={13} /> Печать карты
        </button>
      </header>

      {/* Содержание документа: тихие якоря вместо таб-бара приложения */}
      <nav className="doc-toc no-print" aria-label="Разделы медкарты">
        {TABS.map((tb) => (
          <a
            key={tb.id}
            href={`#sec-${tb.id}`}
            onClick={(e) => {
              e.preventDefault()
              document.getElementById(`sec-${tb.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }}
          >
            {tb.label}
          </a>
        ))}
      </nav>

      {/* Bento-хаб: живые плитки-разделы на первом экране */}
      <div className="bento-grid no-print">
        <div className="bento-tile bento-tile--hero">
          <span className="bento-label">Состояние</span>
          {last && last.systolic ? (
            <>
              <span className="bento-num">
                {last.systolic}/{last.diastolic}
              </span>
              <span className="bento-hint">
                мм рт. ст.{last.pulse ? ` · пульс ${last.pulse}` : ''} · {fmtShort(last.recorded_at)}
              </span>
              {/* Мини-показатели в герое: заполняют высоту плитки данными */}
              <div className="bento-hero-stats">
                {last.pulse != null && (
                  <span className="bento-hero-stat">
                    <Icon name="pulse" size={15} />
                    <span className="bento-hero-stat-val">{last.pulse}</span>
                    <span className="bento-hero-stat-unit">уд/мин</span>
                  </span>
                )}
                {last.sleep_hours != null && (
                  <span className="bento-hero-stat">
                    <Icon name="sleep" size={15} />
                    <span className="bento-hero-stat-val">{last.sleep_hours}</span>
                    <span className="bento-hero-stat-unit">ч сна</span>
                  </span>
                )}
                {last.steps != null && (
                  <span className="bento-hero-stat">
                    <Icon name="steps" size={15} />
                    <span className="bento-hero-stat-val">{last.steps}</span>
                    <span className="bento-hero-stat-unit">шагов</span>
                  </span>
                )}
              </div>
            </>
          ) : (
            <span className="bento-hint">Пока нет замеров — начните с давления и пульса.</span>
          )}
          <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 pt-3">
            {risk && (
              <span className={`badge ${RISK_BADGE[risk]}`}>
                разбор: {RISK_LABEL[risk]}
              </span>
            )}
            <button className="quiet-link" onClick={() => jump('visits-section')}>
              <Icon name="calendar" size={13} /> Записаться на приём
            </button>
          </div>
        </div>

        <button className="bento-tile" onClick={() => jump('visits-section')}>
          <span className="bento-label">Приёмы</span>
          <span className="bento-num">{plannedCount}</span>
          <span className="bento-hint">
            {nextPlanned
              ? `ближайший${nextPlanned.visit_date ? ` ${fmtShort(nextPlanned.visit_date)}` : ''}`
              : 'запланировано'}
          </span>
          <span className="bento-arrow"><Icon name="chevron" size={15} /></span>
        </button>

        <button className="bento-tile" onClick={() => jump('sec-meas')}>
          <span className="bento-label">Замеры</span>
          <span className="bento-num">{items.length}</span>
          <span className="bento-hint">за последние 30 дней</span>
          <span className="bento-arrow"><Icon name="chevron" size={15} /></span>
        </button>

        <button className="bento-tile" onClick={() => jump('sec-docs')}>
          <span className="bento-label">Документы</span>
          <span className="bento-num">{fmt(docsCount)}</span>
          <span className="bento-hint">результаты исследований</span>
          <span className="bento-arrow"><Icon name="chevron" size={15} /></span>
        </button>

        <button className="bento-tile" onClick={() => jump('sec-anamnesis')}>
          <span className="bento-label">Анкета</span>
          <span className="bento-hint mt-2 leading-relaxed">
            {card.survey ? 'Опросник Минздрава пройден' : 'Опросник Минздрава ещё не пройден — займёт около 5 минут'}
          </span>
          <span className="bento-arrow"><Icon name="chevron" size={15} /></span>
        </button>

        <button className="bento-tile bento-tile--wide" onClick={() => jump('sec-overview')}>
          <span className="bento-label">Направления</span>
          <span className="bento-num">{fmt(ordersPlanned)}</span>
          <span className="bento-hint">к сдаче</span>
          <span className="bento-arrow"><Icon name="chevron" size={15} /></span>
        </button>

        <button className="bento-tile bento-tile--wide" onClick={() => jump('sec-overview')}>
          <span className="bento-label">Заметки врача</span>
          <span className="bento-num">{fmt(notesCount)}</span>
          <span className="bento-hint">комментариев к разборам</span>
          <span className="bento-arrow"><Icon name="chevron" size={15} /></span>
        </button>

        {/* Промо чек-апа — широкая плитка хаба */}
        <div className="bento-tile bento-tile--promo no-print" aria-labelledby="checkup-title">
          <ArtSlot slot="medcard-checkup" variant="band">
            <CheckupHorizon />
          </ArtSlot>
          <div className="promo-band-body">
            <h2 id="checkup-title" className="text-[19px] font-medium tracking-[-0.02em] text-ink">
              Годовой чек-ап
            </h2>
            <p className="text-[13px] text-ink-soft leading-relaxed max-w-[46ch]">
              Раз в год: давление, кровь, ЭКГ и осмотр терапевта. Результаты
              лягут в эту же карту — врач увидит их до приёма.
            </p>
            <button className="quiet-link mt-1" onClick={() => bookFromRisk('Годовой чек-ап')}>
              Записаться на чек-ап
            </button>
          </div>
        </div>
      </div>

      {/* 1. Обзор карты */}
      <section id="sec-overview" className="scroll-mt-24 flex flex-col gap-8">
        <RiskSystems items={items} survey={card.survey} alarmKeys={card.alarm_keys} onBook={bookFromRisk} />

        <div className="doc-block" id="visits-section">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-[15px] font-medium text-ink flex items-center gap-3">
              Приёмы
              {plannedCount > 0 && <span className="pill-badge">{plannedCount} запланировано</span>}
            </h2>
            {!showVisitForm && (
              <button className="quiet-link text-[12.5px]" onClick={() => { setEditing(null); setShowVisitForm(true) }}>
                <Icon name="calendar" size={13} /> Записаться на приём
              </button>
            )}
          </div>

          <div className="mt-5 flex flex-col gap-4">
            {bookMenu !== null && (
              <BookingMenu
                reason={bookMenu}
                onAppBooking={bookInApp}
                onClose={() => setBookMenu(null)}
              />
            )}

            {showVisitForm && (
              <VisitForm
                key={prefillReason || (editing ? `edit-${editing.id}` : 'new')}
                editing={editing}
                defaultReason={prefillReason}
                onDone={onVisitDone}
                onCancel={() => { setShowVisitForm(false); setEditing(null); setPrefillReason('') }}
              />
            )}

            {visits.length === 0 && !showVisitForm && (
              <div className="flex flex-col items-start gap-2 py-6">
                <EmptyArt className="opacity-70 mb-1" />
                <p className="text-[13.5px] font-medium text-ink">Приёмов пока нет</p>
                <p className="text-[12.5px] text-ink-soft max-w-[44ch] leading-relaxed">
                  Запишитесь и опишите жалобы — врач подготовится заранее.
                </p>
              </div>
            )}

            {visits.map((visit) => (
              <div key={visit.id}>
                <VisitCard visit={visit} onChanged={(v) => setVisits((prev) => prev.map((x) => (x.id === v.id ? v : x)))} />
                {visit.status === 'planned' && !showVisitForm && (
                  <button
                    className="quiet-link no-print text-[12px] mt-2"
                    onClick={() => startEdit(visit)}
                  >
                    Изменить жалобу или дату
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Направления врача (Е3): чеклист «сдать анализ X» */}
        <OrdersBlock />

        {/* Полный список заметок врача по разборам (A2), новые сверху */}
        <DoctorNotesBlock />
      </section>

      {/* 2. Анкета-анамнез */}
      <section id="sec-anamnesis" className="scroll-mt-24 print-skip">
        <h2 className="text-[19px] font-medium tracking-[-0.02em] text-ink pb-3 border-b border-line">
          Анкета-анамнез
        </h2>
        <div className="mt-6 flex flex-col gap-5">
          {showSurvey ? (
            <AnamnesisSurvey
              initial={card.survey}
              alarmKeys={card.alarm_keys}
              onSaved={onSurveySaved}
              onCancel={() => setShowSurvey(false)}
            />
          ) : (
            <>
              <button
                className="flex items-start gap-3 text-left w-full border-t border-line pt-5 hover:text-teal-dark transition-quick"
                onClick={() => setShowSurvey(true)}
              >
                <Icon name="check" size={17} className="text-teal-dark shrink-0 mt-0.5" />
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-medium text-ink">
                    {card.survey ? 'Пройти опросник Минздрава заново' : 'Пройти опросник Минздрава'}
                  </span>
                  <span className="block text-[12.5px] text-ink-soft mt-1 leading-relaxed max-w-[62ch]">
                    28 вопросов как на диспансеризации — диагнозы, симптомы, привычки. Занимает около 5 минут.
                  </span>
                </span>
                <Icon name="chevron" size={14} className="ml-auto text-ink-soft shrink-0 mt-1" />
              </button>
              <AnamnesisForm card={card} />
            </>
          )}
        </div>
      </section>

      {/* 3. Замеры и дневники */}
      <section id="sec-meas" className="scroll-mt-24 print-skip">
        <h2 className="text-[19px] font-medium tracking-[-0.02em] text-ink pb-3 border-b border-line">
          Замеры
        </h2>
        <div className="mt-6 flex flex-col gap-8">
          <div className="doc-block">
            <h3 className="text-[15px] font-medium text-ink">Дневник давления</h3>
            {/* Мини-карточки-действия: повтор замера в один тап */}
            <div className="mt-3 flex flex-wrap gap-2">
              {(['morning', 'evening'] as const).map((pt) => (
                <button key={pt} className="mini-action" disabled={diaryBusy !== ''}
                        onClick={async () => {
                          setDiaryBusy(pt)
                          setDiaryMsg(null)
                          try {
                            const m = await repeatLastMeasurement(pt)
                            setItems((prev) => [m, ...prev])
                            setDiaryMsg({ kind: 'ok', text: 'Замер добавлен' })
                          } catch (err) {
                            setDiaryMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось добавить замер' })
                          } finally {
                            setDiaryBusy('')
                          }
                        }}>
                  <Icon name="pressure" size={16} className="text-teal-dark" />
                  {diaryBusy === pt ? 'Добавляем…' : (pt === 'morning' ? 'Повторить утренний' : 'Повторить вечерний')}
                </button>
              ))}
            </div>
            {diaryMsg && (
              <div className={`text-[12.5px] mt-3 ${diaryMsg.kind === 'ok' ? 'text-[#17a673]' : 'text-coral-dark'}`}>
                {diaryMsg.text}
              </div>
            )}
            <div className="mt-4">
              <PressureDiary items={items} />
            </div>
          </div>

          {/* Динамика показателей анализов (Д4) */}
          <LabTrends />

          {/* Дневник самочувствия (Е2) */}
          <SymptomDiary />

          {/* Мои цели */}
          <div className="doc-block">
            <GoalsEditor goals={goals} onSaved={setGoals} loaded={goalsLoaded} />
            {goalsError && (
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="text-[12.5px] text-coral-dark">{goalsError}</div>
                <button className="quiet-link text-[12.5px]" onClick={loadGoals}>Повторить</button>
              </div>
            )}
          </div>

          <MeasurementsHistory />
        </div>
      </section>

      {/* 4. Документы */}
      <section id="sec-docs" className="scroll-mt-24 print-skip">
        <h2 className="text-[19px] font-medium tracking-[-0.02em] text-ink pb-3 border-b border-line flex items-center gap-3">
          Документы
          {docsCount !== null && <span className="pill-badge">{docsCount}</span>}
        </h2>
        <div className="mt-6">
          <DocumentsTab />
        </div>
      </section>
    </div>
  )
}
