// Дашборд пациента: сводка по последним замерам.
// Композиция — редакционная: заголовок, ключевой показатель, полоса
// вторичных метрик, динамика, таблица. Один акцентный цвет, статусы —
// точкой и словом, без цветных плашек.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Cell, CartesianGrid, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import * as api from '../api'
import type { Finding, Measurement, Stats, Visit } from '../types'
import type { Goals, RiskLevel, Status } from '../types'
import { Icon } from '../components/Icon'
import type { IconName } from '../components/Icon'
import ArtSlot from '../components/art/ArtSlot'
import AvatarDoctor from '../components/AvatarDoctor'
import { Summary } from '../components/Summary'
import { Skeleton, SkeletonCard } from '../components/Skeleton'

const riskColors: Record<RiskLevel, string> = {
  green: '#4fd8ca',
  yellow: '#ffce6b',
  red: '#ff7a70',
}
const riskLabels: Record<RiskLevel, string> = {
  green: 'Норма',
  yellow: 'Внимание',
  red: 'Тревога',
}
const statusText: Record<Status, string> = {
  ok: 'норма',
  warn: 'внимание',
  alarm: 'тревога',
}
const statusClass: Record<Status, string> = {
  ok: 'badge-green',
  warn: 'badge-gold',
  alarm: 'badge-red',
}

// Графики: два тона бирюзы различают ряды, лаванда — точка актуального значения
const CHART = { systolic: '#cbfffc', diastolic: '#35bfb2', orb: '#fde9ff' }

function findingByKey(findings: Finding[] | undefined, key: string): Finding | undefined {
  return findings?.find((f) => f.key === key)
}

function StatusText({ status }: { status?: Status }) {
  if (!status) return <span className="badge text-ink-soft">нет данных</span>
  return <span className={`${statusClass[status]} badge`}>{statusText[status]}</span>
}

function shortDate(iso: string): string {
  const d = new Date(iso.replace(' ', 'T'))
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function humanDate(iso: string): string {
  const d = new Date(iso.replace(' ', 'T'))
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
}

// Ячейка полосы вторичных показателей
function MetricCell(props: {
  icon: IconName
  label: string
  value: string
  unit?: string
  status?: Status
  hint?: string
  goal?: number
  goalUnit?: string
}) {
  const num = Number(props.value.replace(',', '.'))
  const progress = props.goal && !Number.isNaN(num)
    ? Math.min(100, Math.round((num / props.goal) * 100))
    : null
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <span className="stat-label flex items-center gap-1.5">
          <Icon name={props.icon} size={14} className="opacity-50" />
          {props.label}
        </span>
        <StatusText status={props.status} />
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-1.5 min-h-[30px]">
        {props.value === '—' ? (
          <span className="text-[13px] text-ink-soft">нет данных</span>
        ) : (
          <>
            <span className="text-[24px] font-semibold tracking-[-0.02em] tabular-nums whitespace-nowrap">
              {props.value}
            </span>
            {props.unit && <span className="text-[12px] text-ink-soft whitespace-nowrap">{props.unit}</span>}
          </>
        )}
      </div>
      {progress !== null ? (
        <div className="mt-2">
          <div className="h-1 rounded-full bg-[#0c4a45] overflow-hidden">
            <div className="h-full rounded-full bg-teal-dark" style={{ width: progress + '%' }} />
          </div>
          <div className="mt-1.5 text-[11.5px] text-ink-soft tabular-nums">
            {progress}% до цели {props.goal} {props.goalUnit ?? ''}
          </div>
        </div>
      ) : (
        props.hint && <div className="mt-1.5 text-[11.5px] text-ink-soft">{props.hint}</div>
      )}
    </div>
  )
}

export default function Dashboard() {
  const [items, setItems] = useState<Measurement[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [nextVisit, setNextVisit] = useState<Visit | null>(null)
  const [goals, setGoals] = useState<Goals>({ steps: null, sleep: null, water: null, weight: null })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [repeatBusy, setRepeatBusy] = useState(false)
  const [repeatMsg, setRepeatMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  function load() {
    setLoading(true)
    setError('')
    Promise.all([
      api.listMeasurements(10).then((d) => d.items),
      api.fetchStats(),
      api.fetchGoals(),
      api.fetchMyVisits().then((d) => d.items),
    ])
      .then(([ms, st, gl, visits]) => {
        setItems(ms)
        setStats(st)
        setGoals(gl)
        setNextVisit(visits.find((v) => v.status === 'planned') ?? null)
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Ошибка загрузки'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  // Напоминание о вечернем замере: после 18:00, если вечернего замера сегодня нет
  const showEveningReminder = useMemo(() => {
    const hour = new Date().getHours()
    if (hour < 18) return false
    const today = new Date().toISOString().slice(0, 10)
    return !items.some((m) => m.period === 'evening' && m.recorded_at.slice(0, 10) === today)
  }, [items])

  async function repeatEvening() {
    setRepeatBusy(true)
    setRepeatMsg(null)
    try {
      const m = await api.repeatLastMeasurement('evening')
      setItems((prev) => [m, ...prev])
      setRepeatMsg({ kind: 'ok', text: 'Замер добавлен' })
    } catch (err) {
      setRepeatMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось добавить замер' })
    } finally {
      setRepeatBusy(false)
    }
  }

  const latest = items[0] ?? null
  const a = latest?.analysis

  const riskCounts = useMemo(() => {
    const c = { green: 0, yellow: 0, red: 0 }
    items.forEach((m) => {
      if (m.analysis) c[m.analysis.risk_level] += 1
    })
    return c
  }, [items])
  const totalMeasured = riskCounts.green + riskCounts.yellow + riskCounts.red
  const donutData = [
    { name: 'Норма', value: riskCounts.green, color: riskColors.green },
    { name: 'Внимание', value: riskCounts.yellow, color: riskColors.yellow },
    { name: 'Тревога', value: riskCounts.red, color: riskColors.red },
  ].filter((d) => d.value > 0)

  const bpData = useMemo(
    () => (stats?.points ?? [])
      .filter((p) => p.systolic != null)
      .map((p) => ({ t: shortDate(p.recorded_at), systolic: p.systolic, diastolic: p.diastolic })),
    [stats],
  )

  const bpItem = items.find((m) => m.systolic != null)
  const bpFinding = findingByKey(bpItem?.analysis?.findings, 'blood_pressure')
  const pulseItem = items.find((m) => m.pulse != null)
  const pulseFinding = findingByKey(pulseItem?.analysis?.findings, 'pulse')
  const sleepItem = items.find((m) => m.sleep_hours != null)
  const sleepFinding = findingByKey(sleepItem?.analysis?.findings, 'sleep')
  const bmiItem = items.find((m) => m.analysis?.bmi != null)
  const bmiFinding = findingByKey(bmiItem?.analysis?.findings, 'bmi')

  const lastNote = useMemo(() => {
    const all = items.flatMap((m) => (m.analysis?.notes ?? []).map((n) => ({ ...n })))
    all.sort((x, y) => (x.created_at < y.created_at ? 1 : -1))
    return all[0] ?? null
  }, [items])

  return (
    <div className="flex flex-col gap-12 page-enter">
      <h1 className="sr-only">Обзор здоровья</h1>

      {loading && (
        <div className="flex flex-col gap-6" aria-busy>
          <Skeleton w="30%" h={14} r={4} />
          <Skeleton w="58%" h={68} r={8} />
          <SkeletonCard lines={3} />
        </div>
      )}

      {!loading && error && (
        <div className="flex flex-col items-start gap-3">
          <div className="text-[13px] text-coral-dark">{error}</div>
          <button className="btn btn-ghost" onClick={load}>Повторить</button>
        </div>
      )}

      {!loading && !error && (
        <>
          {latest && a ? (
            <>
              {/* Доминанта экрана: давление — единственный крупный объект.
                  Ни карточки, ни сетки равных плиток: число живёт на фоне. */}
              <section>
                <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                  <span className="stat-label">Артериальное давление</span>
                  <span className="text-[11.5px] text-ink-soft tabular-nums">
                    {bpItem ? `замер ${shortDate(bpItem.recorded_at)}` : 'нет замеров с давлением'}
                  </span>
                </div>

                <div className="mt-5 flex flex-wrap items-end gap-x-7 gap-y-4">
                  <span className="display-hero">
                    {bpItem ? `${bpItem.systolic}/${bpItem.diastolic ?? '—'}` : '—'}
                  </span>
                  <div className="pb-2 flex flex-col items-start gap-2.5">
                    <span className="text-[12.5px] text-ink-soft">мм рт. ст.</span>
                    <StatusText status={bpFinding?.status} />
                  </div>
                </div>

                <p className="mt-6 text-[15px] leading-relaxed text-ink-soft max-w-[64ch]">
                  {bpFinding ? bpFinding.message : 'Норма для взрослых — 120/80 мм рт. ст.'}
                </p>

                {/* Действия — тихие ссылки в строке документа, не ряд кнопок */}
                <div className="mt-7 flex flex-wrap items-center gap-x-8 gap-y-3 text-[12.5px]">
                  <Link to="/new" className="quiet-link">
                    <Icon name="pressure" size={13} /> Новый замер
                  </Link>
                  {bpItem && (
                    <Link to={`/result/${bpItem.id}`} className="quiet-link">
                      Разбор замера <Icon name="chevron" size={12} />
                    </Link>
                  )}
                  {nextVisit && (
                    <Link to="/medcard" className="quiet-link">
                      <Icon name="calendar" size={13} />
                      Приём{' '}
                      {nextVisit.visit_date
                        ? `${nextVisit.visit_date.slice(8, 10)}.${nextVisit.visit_date.slice(5, 7)}`
                        : 'дата уточняется'}
                      {nextVisit.reason ? ` · ${nextVisit.reason}` : ''}
                    </Link>
                  )}
                </div>

                {(showEveningReminder || repeatMsg) && (
                  <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-4 text-[12.5px]">
                    {showEveningReminder && (
                      <>
                        <span className="text-ink">Вечерний замер ещё не сделан.</span>
                        <button className="quiet-link" disabled={repeatBusy} onClick={repeatEvening}>
                          {repeatBusy ? 'Добавляем…' : 'Повторить вечерний'}
                        </button>
                      </>
                    )}
                    {repeatMsg && (
                      <span className={repeatMsg.kind === 'ok' ? 'text-[#5fe3a1]' : 'text-coral-dark'}>
                        {repeatMsg.text}
                      </span>
                    )}
                  </div>
                )}
              </section>

              {/* Подчинённые показатели: одна строка, волоски, никаких плиток */}
              <section>
                <div className="stat-strip">
                  <MetricCell
                    icon="pulse" label="Пульс"
                    value={pulseItem ? String(pulseItem.pulse) : '—'}
                    unit={pulseItem ? 'уд/мин' : undefined}
                    status={pulseFinding?.status}
                    hint={pulseFinding ? 'Норма 60–100' : 'Норма 60–100 уд/мин'}
                  />
                  <MetricCell
                    icon="sleep" label="Сон"
                    value={sleepItem ? String(sleepItem.sleep_hours) : '—'}
                    unit={sleepItem ? 'ч' : undefined}
                    status={sleepFinding?.status}
                    goal={goals.sleep ?? undefined}
                    goalUnit="ч"
                    hint={sleepFinding ? 'Норма 7–9' : 'Здесь появится продолжительность сна'}
                  />
                  <MetricCell
                    icon="scale" label="ИМТ"
                    value={bmiItem ? String(bmiItem.analysis!.bmi) : '—'}
                    unit={bmiItem ? 'кг/м²' : undefined}
                    status={bmiFinding?.status}
                    hint={bmiFinding ? 'Норма 18.5–24.9' : 'Нужен рост в профиле'}
                  />
                </div>
              </section>

              {/* Динамика и структура — на фоне, разделены волоском */}
              <div className="grid lg:grid-cols-[1.9fr_1fr] gap-x-12 gap-y-10">
                <section className="min-w-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-2">
                    <h2 className="stat-label">Давление в динамике</h2>
                    <div className="flex gap-4">
                      <span className="legend-pill"><span className="legend-dot" style={{ background: CHART.systolic }} />Систолическое</span>
                      <span className="legend-pill"><span className="legend-dot" style={{ background: CHART.diastolic }} />Диастолическое</span>
                    </div>
                  </div>
                  <div className="mt-4" style={{ height: 260 }}>
                    {bpData.length >= 2 ? (
                      <ResponsiveContainer>
                        <LineChart data={bpData} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                          <CartesianGrid strokeDasharray="2 4" stroke="#083a36" vertical={false} />
                          <XAxis
                            dataKey="t"
                            tick={{ fontSize: 10.5, fill: '#9fb0ad' }}
                            tickLine={false}
                            axisLine={{ stroke: '#0c4a45' }}
                          />
                          <YAxis
                            tick={{ fontSize: 10.5, fill: '#9fb0ad' }}
                            domain={['auto', 'auto']}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip
                            contentStyle={{
                              borderRadius: 6,
                              border: '1px solid #0c4a45',
                              background: '#011d1c',
                              color: '#edfffe',
                              fontSize: 12,
                              boxShadow: 'none',
                            }}
                            labelStyle={{ color: '#bbc7c6' }}
                            itemStyle={{ color: '#edfffe' }}
                          />
                          <Line
                            type="monotone" dataKey="systolic" name="Систолическое"
                            stroke={CHART.systolic} strokeWidth={1.6}
                            dot={{ r: 2.5, strokeWidth: 0, fill: CHART.systolic }}
                            activeDot={{ r: 4, fill: '#fde9ff', strokeWidth: 0 }}
                          />
                          <Line
                            type="monotone" dataKey="diastolic" name="Диастолическое"
                            stroke={CHART.diastolic} strokeWidth={1.6}
                            dot={{ r: 2.5, strokeWidth: 0, fill: CHART.diastolic }}
                            activeDot={{ r: 4, fill: '#fde9ff', strokeWidth: 0 }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-full grid place-items-center text-[13px] text-ink-soft text-center px-6">
                        Для графика нужно минимум два замера с давлением
                      </div>
                    )}
                  </div>
                </section>

                <section className="min-w-0 lg:border-l lg:border-line lg:pl-12">
                  <h2 className="stat-label">Структура замеров</h2>
                  <div className="relative mt-3" style={{ minHeight: 148 }}>
                    {totalMeasured > 0 ? (
                      <>
                        <ResponsiveContainer width="100%" height={148}>
                          <PieChart>
                            <Pie
                              data={donutData}
                              dataKey="value"
                              innerRadius="74%"
                              outerRadius="94%"
                              startAngle={90}
                              endAngle={-270}
                              paddingAngle={2}
                              stroke="none"
                            >
                              {donutData.map((d) => <Cell key={d.name} fill={d.color} />)}
                            </Pie>
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="absolute inset-0 grid place-items-center pointer-events-none">
                          <div className="text-center">
                            <div className="text-[22px] font-medium text-lavender tabular-nums leading-none">{totalMeasured}</div>
                            <div className="text-[10px] tracking-[0.14em] uppercase text-ink-soft mt-1.5">замеров</div>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="h-[148px] grid place-items-center text-[13px] text-ink-soft">Нет данных</div>
                    )}
                  </div>
                  <div className="mt-4 flex flex-col gap-1.5">
                    {donutData.map((d) => (
                      <div key={d.name} className="flex items-center gap-2 text-[12.5px] text-ink">
                        <span className="legend-dot" style={{ background: d.color }} />
                        {d.name}
                        <span className="ml-auto text-ink-soft tabular-nums">
                          {totalMeasured ? Math.round((d.value / totalMeasured) * 100) : 0}%
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              {/* Комментарий врача: цитата в документе, без коробки */}
              {lastNote && (
                <section className="border-t border-line pt-7 max-w-[72ch]">
                  <div className="flex items-center gap-2 text-[11.5px] text-ink-soft">
                    <AvatarDoctor size={18} /> {lastNote.doctor_name} · {lastNote.created_at.slice(0, 16)}
                  </div>
                  <p className="text-[15px] leading-relaxed text-ink mt-3">{lastNote.text}</p>
                </section>
              )}

              {/* Последние замеры — записи документа, не таблица */}
              <section>
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="stat-label">Последние замеры</h2>
                  <Link to="/history" className="quiet-link text-[12px]">
                    Вся история <Icon name="chevron" size={12} />
                  </Link>
                </div>
                <div className="mt-4">
                  {items.slice(0, 6).map((m) => (
                    <Link key={m.id} to={`/result/${m.id}`} className="list-row">
                      <span className={`row-avatar row-avatar--${m.analysis?.risk_level ?? 'green'}`}>
                        {m.recorded_at.slice(8, 10)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="list-row-title block text-[13.5px] font-medium text-ink">
                          {humanDate(m.recorded_at)}
                        </span>
                        <span className="block text-[12px] text-ink-soft truncate">
                          <Summary m={m} />
                        </span>
                      </span>
                      {m.analysis && (
                        <span className={`${statusClass[m.analysis.risk_level === 'green' ? 'ok' : m.analysis.risk_level === 'yellow' ? 'warn' : 'alarm']} badge shrink-0`}>
                          {riskLabels[m.analysis.risk_level]}
                        </span>
                      )}
                      <span className="text-[12px] text-ink-soft tabular-nums w-[36px] text-right shrink-0">
                        {shortDate(m.recorded_at).slice(-5)}
                      </span>
                    </Link>
                  ))}
                </div>
              </section>

              <p className="text-[11.5px] text-ink-soft max-w-[80ch] border-t border-line pt-5">
                Сервис не ставит диагноз. При тревожных показателях обратитесь к врачу,
                при критических — звоните 103.
              </p>
            </>
          ) : (
            /* Пустой кабинет: полоса-пульс и приглашение вместо пустого дашборда */
            <section className="flex flex-col gap-10">
              <ArtSlot slot="overview-pulse" src="/img/banners/overview-pulse.webp" className="w-full" />
              <div className="max-w-[58ch]">
                <h1 className="text-[clamp(30px,4.4vw,52px)] leading-[1.02] tracking-[-0.035em] font-medium">
                  <span className="kinetic">Медкарта ждёт первого замера</span>
                </h1>
                <p className="text-[14.5px] text-ink-soft mt-6 max-w-[46ch] leading-relaxed">
                  Внесите давление, пульс, сон или шаги — система разберёт
                  показатели по медицинским нормам и покажет динамику.
                </p>
                <Link to="/new" className="btn btn-gold mt-8">
                  Сделать первый замер
                </Link>
                <p className="text-[11.5px] text-ink-soft mt-6 max-w-[52ch]">
                  Замер занимает меньше минуты. Данные видны вам и врачу вашего филиала.
                </p>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}
