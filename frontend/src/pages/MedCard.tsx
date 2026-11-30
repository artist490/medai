// Медкарта пациента: анкета-анамнез + приёмы (жалобы пациента, заключения врача).
// Компоненты вкладок разнесены по pages/medcard/* (см. TECH_DEBT_AUDIT.md F008).
import { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import * as api from '../api'
import { Icon } from '../components/Icon'
import EmptyArt from '../components/EmptyArt'
import ArtSlot from '../components/art/ArtSlot'
import CheckupHorizon from '../components/art/CheckupHorizon'
import RiskSystems from '../components/RiskSystems'
import AnamnesisSurvey from '../components/AnamnesisSurvey'
import MeasurementsHistory from '../components/MeasurementsHistory'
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

const SECTION_ID: Record<CardTab, string> = {
  overview: 'sec-overview',
  anamnesis: 'sec-anamnesis',
  meas: 'meas',
  docs: 'sec-docs',
}

// Спарклайн пульса для обзора карты.
function PulseSpark({ values }: { values: number[] }) {
  const W = 260
  const H = 60
  const PAD = 4
  const points = values.filter((v) => v > 0)
  const n = points.length
  const min = n ? Math.min(...points) : 0
  const max = n ? Math.max(...points) : 0
  const span = max - min || 1
  // Одна точка — горизонталь до правого края: значение есть, динамики ещё нет
  const coords = points.map((v, i) => {
    const x = n > 1 ? PAD + (i / (n - 1)) * (W - PAD * 2) : W - PAD
    const y = n > 1 ? H - PAD - ((v - min) / span) * (H - PAD * 2) : H / 2
    return [x, y] as const
  })
  const line = n === 1
    ? `M${PAD},${H / 2} L${W - PAD},${H / 2}`
    : coords.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const lastPoint = coords[coords.length - 1] ?? [0, 0]
  const count = n === 1 ? 'замер' : n < 5 ? 'замера' : 'замеров'
  const note = n >= 2
    ? `${n} ${count} · от ${min} до ${max}`
    : n === 1 ? 'один замер — для динамики нужно больше' : 'появится после замера с пульсом'

  return (
    <div className="bento-hero-spark">
      <div className="bento-spark-head">
        <span className="bento-spark-title">Пульс</span>
        {n > 0 && (
          <span className="bento-spark-val">
            {points[n - 1]}<span className="bento-spark-unit">уд/мин</span>
          </span>
        )}
      </div>
      <div className="bento-spark-wrap">
        <svg
          className="bento-spark"
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={n ? `Пульс: динамика по ${n} ${count}` : 'Пульс: нет данных'}
        >
          <defs>
            <linearGradient id="pulse-spark-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-brand, #2447b5)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--color-brand, #2447b5)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {n === 0 && (
            <line x1={PAD} y1={H / 2} x2={W - PAD} y2={H / 2}
                  stroke="var(--color-line, #e5e7eb)" strokeDasharray="3 5" />
          )}
          {n >= 2 && (
            <path d={`${line} L${W - PAD},${H - PAD} L${PAD},${H - PAD} Z`} fill="url(#pulse-spark-fill)" stroke="none" />
          )}
          {n >= 1 && (
            <path d={line} fill="none" stroke="var(--color-brand, #2447b5)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          )}
        </svg>
        {/* Точка на последнем значении: HTML, чтобы не растягивалась вместе с svg */}
        {n >= 1 && (
          <span
            className="bento-spark-dot"
            style={{ left: `${(lastPoint[0] / W) * 100}%`, top: `${(lastPoint[1] / H) * 100}%` }}
            aria-hidden
          />
        )}
      </div>
      <span className="bento-spark-note">{note}</span>
    </div>
  )
}

export default function MedCard() {
  const [params] = useSearchParams()
  const location = useLocation()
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
    api.fetchMyNotes().then((d) => setNotesCount(d.items.length)).catch(() => setNotesCount(0))
    api.fetchMyOrders()
      .then((d) => setOrdersPlanned(d.items.filter((o) => o.status === 'planned').length))
      .catch(() => setOrdersPlanned(0))
  }, [])

  const hash = location.hash.slice(1)
  const anchor = hash === 'sec-meas' ? 'meas' : hash || (requested && requested !== 'overview' ? SECTION_ID[tab] : '')
  const cardReady = card !== null

  useEffect(() => {
    if (!cardReady || !anchor) return
    const target = document.getElementById(anchor)
    if (!target) return
    const jump = () => target.scrollIntoView({ block: 'start' })
    jump()

    // Секции выше якоря меняют высоту после загрузки. Не перебиваем прокрутку пользователя.
    const observer = new ResizeObserver(jump)
    for (let block: Element | null = target; block; block = block.parentElement) {
      for (let previous = block.previousElementSibling; previous; previous = previous.previousElementSibling) {
        observer.observe(previous)
      }
      if (block.classList.contains('medcard-page')) break
    }
    const stop = () => observer.disconnect()
    const interactions = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
    interactions.forEach((event) => window.addEventListener(event, stop, { passive: true, once: true }))
    return () => {
      stop()
      interactions.forEach((event) => window.removeEventListener(event, stop))
    }
  }, [anchor, cardReady, location.key])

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

  function sectionLink(id: string) {
    return { pathname: location.pathname, search: location.search, hash: `#${id}` }
  }

  const last = items[0] ?? null
  // Сводка показывает последнее именно давление: вес или шаги без давления не
  // должны выдавать себя за запись давления и скрывать более ранний замер.
  const lastBp = items.find((m) => m.systolic != null && m.diastolic != null) ?? null
  // Пульс для спарклайна: замеры приходят новыми первыми — разворачиваем в хронологию
  const pulseSeries = items
    .map((m) => m.pulse)
    .filter((v): v is number => v != null && v > 0)
    .reverse()
  const risk = lastBp?.analysis?.risk_level ?? null
  const nextPlanned = visits.find((v) => v.status === 'planned') ?? null
  const fmt = (n: number | null) => (n === null ? '…' : String(n))
  const fmtShort = (iso: string) => (iso || '').slice(0, 10).split('-').reverse().join('.')

  return (
    <div className="medcard-page flex flex-col gap-10 page-enter">
      <header className="pb-6 border-b border-line">
        <h1 className="page-title">Медкарта</h1>
        <button className="quiet-link no-print mt-3" onClick={() => window.print()}>
          <Icon name="download" size={13} /> Печать карты
        </button>
      </header>

      {/* Содержание документа: тихие якоря вместо таб-бара приложения */}
      <nav className="doc-toc no-print" aria-label="Разделы медкарты">
        {TABS.map((tb) => (
          <Link key={tb.id} to={sectionLink(SECTION_ID[tb.id])}>
            {tb.label}
          </Link>
        ))}
      </nav>

      {/* Хаб: герой «Состояние» в две колонки + узкая колонка навигации по разделам */}
      <div className="bento-grid no-print">
        <div className="bento-tile bento-tile--hero">
          <span className="bento-label">Состояние</span>
          <div className="bento-hero-cols">
            <div className="bento-hero-main">
              {lastBp ? (
                <>
                  <span className="bento-num">
                    {lastBp.systolic}/{lastBp.diastolic}
                  </span>
                  <span className="bento-hint">
                    мм рт. ст. · {fmtShort(lastBp.recorded_at)}
                  </span>
                  {/* Пульс живёт в спарклайне справа — здесь сон и активность */}
                  <div className="bento-hero-stats">
                    {lastBp.sleep_hours != null && (
                      <span className="bento-hero-stat">
                        <Icon name="sleep" size={15} />
                        <span className="bento-hero-stat-val">{lastBp.sleep_hours}</span>
                        <span className="bento-hero-stat-unit">ч сна</span>
                      </span>
                    )}
                    {lastBp.steps != null && (
                      <span className="bento-hero-stat">
                        <Icon name="steps" size={15} />
                        <span className="bento-hero-stat-val">{lastBp.steps}</span>
                        <span className="bento-hero-stat-unit">шагов</span>
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <span className="bento-hint">
                  {last ? 'В последних записях нет давления — добавьте замер.' : 'Пока нет замеров — начните с давления и пульса.'}
                </span>
              )}
            </div>
            <PulseSpark values={pulseSeries} />
          </div>
          <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 pt-4">
            {risk && (
              <span className={`badge ${RISK_BADGE[risk]}`}>
                разбор: {RISK_LABEL[risk]}
              </span>
            )}
            <Link className="quiet-link" to={sectionLink('visits-section')}>
              <Icon name="calendar" size={13} /> Записаться на приём
            </Link>
          </div>
        </div>

        {/* Навигация по карте: строки-разделы в одной колонке */}
        <div className="bento-rail">
          <Link className="bento-rail-row" to={sectionLink('visits-section')}>
            <span>
              <span className="bento-rail-label">Приёмы</span>
              <span className="bento-rail-hint">
                {nextPlanned
                  ? `ближайший${nextPlanned.visit_date ? ` ${fmtShort(nextPlanned.visit_date)}` : ''}`
                  : 'запланировано'}
              </span>
            </span>
            <span className="bento-rail-num">{plannedCount}</span>
            <span className="bento-rail-arrow"><Icon name="chevron" size={15} /></span>
          </Link>

          <Link className="bento-rail-row" to={sectionLink('meas')}>
            <span>
              <span className="bento-rail-label">Замеры</span>
              <span className="bento-rail-hint">последние записи · до 30</span>
            </span>
            <span className="bento-rail-num">{items.length}</span>
            <span className="bento-rail-arrow"><Icon name="chevron" size={15} /></span>
          </Link>

          <Link className="bento-rail-row" to={sectionLink('sec-docs')}>
            <span>
              <span className="bento-rail-label">Документы</span>
              <span className="bento-rail-hint">результаты исследований</span>
            </span>
            <span className="bento-rail-num">{fmt(docsCount)}</span>
            <span className="bento-rail-arrow"><Icon name="chevron" size={15} /></span>
          </Link>

          <Link className="bento-rail-row" to={sectionLink('sec-anamnesis')}>
            <span>
              <span className="bento-rail-label">Анкета</span>
              <span className="bento-rail-hint">
                {card.survey ? 'опросник Минздрава пройден' : 'опросник Минздрава не пройден'}
              </span>
            </span>
            {card.survey && <Icon name="check" size={16} className="text-teal-dark" />}
            <span className="bento-rail-arrow"><Icon name="chevron" size={15} /></span>
          </Link>

          <Link className="bento-rail-row" to={sectionLink('orders-section')}>
            <span>
              <span className="bento-rail-label">Направления</span>
              <span className="bento-rail-hint">к сдаче</span>
            </span>
            <span className="bento-rail-num">{fmt(ordersPlanned)}</span>
            <span className="bento-rail-arrow"><Icon name="chevron" size={15} /></span>
          </Link>

          <Link className="bento-rail-row" to={sectionLink('notes-section')}>
            <span>
              <span className="bento-rail-label">Заметки врача</span>
              <span className="bento-rail-hint">комментариев к разборам</span>
            </span>
            <span className="bento-rail-num">{fmt(notesCount)}</span>
            <span className="bento-rail-arrow"><Icon name="chevron" size={15} /></span>
          </Link>
        </div>

        {/* Промо чек-апа — полоса на всю ширину хаба */}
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

        <div className="doc-block scroll-mt-24" id="visits-section">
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
        <div id="orders-section" className="scroll-mt-24"><OrdersBlock /></div>

        {/* Полный список заметок врача по разборам (A2), новые сверху */}
        <div id="notes-section" className="scroll-mt-24"><DoctorNotesBlock /></div>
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
      <section id="meas" className="scroll-mt-24 print-skip">
        <h2 className="text-[19px] font-medium tracking-[-0.02em] text-ink pb-3 border-b border-line">
          Замеры
        </h2>
        <div className="mt-6 flex flex-col gap-8">
          <MeasurementsHistory
            onRemoved={(id) => setItems((previous) => previous.filter((item) => item.id !== id))}
            repeatActions={last && (
              <div>
                <p className="mt-2 text-[13px] text-ink-soft">
                  Заполните форму по прошлому замеру, сверьте значения и сохраните новый замер вручную.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(['morning', 'evening'] as const).map((period) => {
                    const source = items.find((item) => item.period === period && item.systolic != null && item.diastolic != null) ?? last
                    return (
                      <Link key={period} to="/new" state={{ repeatFrom: source, period }} className="mini-action min-h-11">
                        <Icon name="pressure" size={16} className="text-teal-dark" />
                        {period === 'morning' ? 'Заполнить утренний замер' : 'Заполнить вечерний замер'}
                      </Link>
                    )
                  })}
                </div>
              </div>
            )}
          />

          <div className="doc-block">
            <h3 className="text-[15px] font-medium text-ink">Дневник давления</h3>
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
        </div>
      </section>

      {/* 4. Документы */}
      <section id="sec-docs" className="scroll-mt-24 print-skip">
        <h2 className="text-[19px] font-medium tracking-[-0.02em] text-ink pb-3 border-b border-line flex items-center gap-3">
          Документы
          {docsCount !== null && <span className="pill-badge">{docsCount}</span>}
        </h2>
        <div className="mt-6">
          <DocumentsTab onCountChange={setDocsCount} />
        </div>
      </section>
    </div>
  )
}
