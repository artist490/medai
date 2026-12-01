import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import * as api from '../api'
import { Icon } from '../components/Icon'
import { SkeletonCard } from '../components/Skeleton'
import type { Goals, Measurement, RiskLevel, Stats, Status, Visit } from '../types'
import type { MeasurementRepeatState } from './NewMeasurement'
import '../styles/patient-measurements.css'

const riskStatus: Record<RiskLevel, Status> = { green: 'ok', yellow: 'warn', red: 'alarm' }
const statusText: Record<Status, string> = {
  ok: 'В пределах референса',
  warn: 'Требует внимания',
  alarm: 'Тревожное значение',
}
const chartColors = { systolic: '#1e3a8a', diastolic: '#4a67d0' }
const dateTime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })
const dateOnly = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' })
const chartDate = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit' })
const numberFormat = new Intl.NumberFormat('ru-RU')
const pressureUnit = 'мм рт. ст.'

function timestamp(value: string) {
  return new Date(value.replace(' ', 'T')).getTime()
}

function RecordedTime({ value }: { value: string }) {
  const time = timestamp(value)
  return (
    <time className="pm-meta" dateTime={value.replace(' ', 'T')}>
      {Number.isFinite(time) ? dateTime.format(time) : value}
    </time>
  )
}

function StatusText({ status, overall = false }: { status?: Status; overall?: boolean }) {
  return (
    <span className={`pm-status pm-status--${status ?? 'unknown'}`}>
      {status === 'alarm' && overall ? 'Тревожные показатели' : status ? statusText[status] : 'Оценка недоступна'}
    </span>
  )
}

function pressureValue({ systolic, diastolic }: { systolic?: number | null; diastolic?: number | null }) {
  return `${systolic == null ? '—' : numberFormat.format(systolic)}/${diastolic == null ? '—' : numberFormat.format(diastolic)}`
}

const metrics = [
  { key: 'pulse', finding: 'pulse', label: 'Пульс', unit: 'уд/мин' },
  { key: 'temperature', finding: 'temperature', label: 'Температура', unit: '°C' },
  { key: 'spo2', finding: 'spo2', label: 'Сатурация', unit: '%' },
  { key: 'sleep_hours', finding: 'sleep', label: 'Сон', unit: 'ч', goal: 'sleep' },
  { key: 'steps', finding: 'steps', label: 'Шаги', unit: 'шагов', goal: 'steps' },
  { key: 'water_ml', finding: 'water', label: 'Вода', unit: 'мл', goal: 'water' },
  { key: 'weight_kg', finding: 'weight', label: 'Вес', unit: 'кг', goal: 'weight' },
] as const

type PressurePoint = { recorded_at: string; systolic?: number | null; diastolic?: number | null }

function PressureTrend({ points, unavailable }: { points: PressurePoint[]; unavailable: boolean }) {
  const data = points
    .filter((point) => point.systolic != null || point.diastolic != null)
    .map((point) => ({ ...point, time: timestamp(point.recorded_at) }))
    .filter((point) => Number.isFinite(point.time))
  const start = data[0]?.time
  const end = data[data.length - 1]?.time
  const period = start != null && end != null
    ? `${dateOnly.format(start)}${dateOnly.format(start) === dateOnly.format(end) ? '' : ` — ${dateOnly.format(end)}`}`
    : null

  return (
    <section className="pm-section" aria-labelledby="dashboard-trend">
      <div className="pm-section-heading">
        <div>
          <h2 id="dashboard-trend">Давление в динамике</h2>
          <p className="pm-meta">{period ? `${period} · ` : ''}{pressureUnit}</p>
        </div>
        {data.length >= 2 && (
          <div className="pm-legend" aria-label="Ряды графика">
            <span>Систолическое</span><span>Диастолическое</span>
          </div>
        )}
      </div>
      {data.length >= 2 ? (
        <div className="pm-chart">
          <ResponsiveContainer>
            <LineChart data={data} margin={{ top: 10, right: 18, bottom: 4, left: 0 }} accessibilityLayer>
              <CartesianGrid stroke="#dfe5ee" strokeDasharray="3 4" vertical={false} />
              <XAxis
                dataKey="time" type="number" scale="time" domain={['dataMin', 'dataMax']}
                tickFormatter={(value: number) => chartDate.format(value)} tickCount={4}
                minTickGap={24} tick={{ fontSize: 12, fill: '#526579' }} tickLine={false}
              />
              <YAxis
                width={38} tick={{ fontSize: 12, fill: '#526579' }} domain={['auto', 'auto']}
                tickLine={false} axisLine={false} allowDecimals={false}
              />
              <Tooltip
                labelFormatter={(value) => dateTime.format(Number(value))}
                contentStyle={{ borderRadius: 8, borderColor: '#e5e7eb', fontSize: 13 }}
              />
              <Line dataKey="systolic" name="Систолическое" unit={` ${pressureUnit}`} stroke={chartColors.systolic}
                strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
              <Line dataKey="diastolic" name="Диастолическое" unit={` ${pressureUnit}`} stroke={chartColors.diastolic}
                strokeWidth={2} strokeDasharray="5 4" dot={{ r: 2 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="pm-meta pm-chart-empty">
          {unavailable ? 'Не удалось загрузить динамику.' : 'Для графика нужны как минимум два замера с давлением.'}
        </p>
      )}
    </section>
  )
}

function recentValues(measurement: Measurement) {
  const values = metrics.flatMap(({ key, unit }) => {
    const value = measurement[key]
    return value == null ? [] : [`${numberFormat.format(value)} ${unit}`]
  })
  if (measurement.systolic != null || measurement.diastolic != null) {
    values.unshift(`${pressureValue(measurement)} ${pressureUnit}`)
  }
  return values
}

export default function Dashboard() {
  const [items, setItems] = useState<Measurement[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [visits, setVisits] = useState<Visit[]>([])
  const [goals, setGoals] = useState<Goals | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [statsFailed, setStatsFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    api.listMeasurements(10).then(({ items }) => {
      if (active) setItems(items)
    }).catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : 'Не удалось загрузить замеры')
    }).finally(() => {
      if (active) setLoading(false)
    })
    api.fetchStats().then((value) => {
      if (active) setStats(value)
    }).catch(() => {
      if (active) setStatsFailed(true)
    })
    api.fetchMyVisits().then(({ items }) => {
      if (active) setVisits(items)
    }).catch(() => {})
    api.fetchGoals().then((value) => {
      if (active) setGoals(value)
    }).catch(() => {})
    return () => { active = false }
  }, [attempt])

  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const latest = items[0]
  const bpItem = items.find((item) => item.systolic != null || item.diastolic != null)
  const statsPressure = stats?.points.slice().reverse().find((point) => point.systolic != null || point.diastolic != null)
  const pressure: PressurePoint | undefined = bpItem ?? (statsPressure && {
    recorded_at: statsPressure.recorded_at,
    systolic: statsPressure.systolic,
    diastolic: statsPressure.diastolic,
  })
  const pressureFinding = bpItem?.analysis?.findings.find(({ key }) => key === 'blood_pressure')
  const showEveningReminder = now.getHours() >= 18 && !items.some((item) => (
    item.period === 'evening' && item.recorded_at.slice(0, 10) === today
  ))
  const planned = visits.filter((visit) => visit.status === 'planned')
  const nextVisit = planned.filter((visit) => visit.visit_date >= today)
    .sort((a, b) => a.visit_date.localeCompare(b.visit_date))[0]
    ?? planned.find((visit) => !visit.visit_date)
  const lastNote = items.flatMap((item) => (item.analysis?.notes ?? []).map((note) => ({ note, item })))
    .sort((a, b) => b.note.created_at.localeCompare(a.note.created_at))[0]

  return (
    <div className="pm-page pm-dashboard">
      <header className="pm-page-heading">
        <h1>Обзор</h1>
        <Link to="/new" className="btn btn-primary pm-primary">
          <Icon name="pressure" size={18} /> Новый замер
        </Link>
      </header>

      {loading && <div aria-busy="true" aria-label="Загружаем замеры"><SkeletonCard lines={3} /></div>}
      {!loading && error && (
        <div className="pm-section">
          <p className="pm-error" role="alert">{error}</p>
          <button type="button" className="btn btn-ghost pm-button" onClick={() => {
            setError('')
            setStatsFailed(false)
            setLoading(true)
            setAttempt((count) => count + 1)
          }}>Повторить загрузку</button>
        </div>
      )}
      {!loading && !error && (
        <>
          {latest ? (
            <section className="pm-panel" aria-labelledby="dashboard-latest">
              <div className="pm-section-heading">
                <div>
                  <h2 id="dashboard-latest">Последний замер</h2>
                  <RecordedTime value={latest.recorded_at} />
                </div>
                <StatusText status={latest.analysis && riskStatus[latest.analysis.risk_level]} overall />
              </div>
              <div className="pm-pressure">
                <div>
                  <h3>Артериальное давление</h3>
                  {pressure ? (
                    <>
                      <div className="pm-pressure-reading">
                        <strong>{pressureValue(pressure)}</strong> <span className="pm-meta">{pressureUnit}</span>
                      </div>
                      <p className="pm-meta">Запись с давлением · <RecordedTime value={pressure.recorded_at} /></p>
                    </>
                  ) : <p className="pm-meta">Нет записей с давлением.</p>}
                </div>
                {pressure && <StatusText status={pressureFinding?.status} />}
              </div>
              <dl className="pm-metrics">
                {metrics.map((metric) => {
                  const value = latest[metric.key]
                  if (value == null) return null
                  const finding = latest.analysis?.findings.find(({ key }) => key === metric.finding)
                  const goal = 'goal' in metric ? goals?.[metric.goal] : null
                  return (
                    <div key={metric.key}>
                      <dt>{metric.label}</dt>
                      <dd className="pm-metric-value">{numberFormat.format(value)} <span>{metric.unit}</span></dd>
                      {(finding || goal != null) && (
                        <dd className="pm-metric-detail">
                          {finding && <StatusText status={finding.status} />}
                          {goal != null && <span className="pm-meta">Цель · {numberFormat.format(goal)} {metric.unit}</span>}
                        </dd>
                      )}
                    </div>
                  )
                })}
                {latest.analysis?.bmi != null && (
                  <div>
                    <dt>ИМТ</dt>
                    <dd className="pm-metric-value">{numberFormat.format(latest.analysis.bmi)} <span>кг/м²</span></dd>
                    <dd className="pm-metric-detail"><StatusText status={latest.analysis.findings.find(({ key }) => key === 'bmi')?.status} /></dd>
                  </div>
                )}
              </dl>
              <div className="pm-actions">
                <Link className="pm-link" to={`/result/${latest.id}`}>Открыть замер <Icon name="chevron" size={15} /></Link>
                {showEveningReminder && (
                  <div className="pm-reminder">
                    <span className="pm-meta">Сегодня нет вечернего замера.</span>
                    <Link className="pm-link" to="/new" state={{ repeatFrom: latest, period: 'evening' } satisfies MeasurementRepeatState}>
                      Заполнить из предыдущего
                    </Link>
                  </div>
                )}
              </div>
            </section>
          ) : (
            <section className="pm-panel">
              <p>После первого замера здесь появятся показатели и история записей.</p>
            </section>
          )}

          {(nextVisit || lastNote) && (
            <section className="pm-followup" aria-label="Приём и заметка врача">
              {nextVisit && (
                <div>
                  <h2>Ближайший приём</h2>
                  <p className="pm-meta">
                    {nextVisit.visit_date ? (
                      <time dateTime={nextVisit.visit_date}>{dateOnly.format(timestamp(`${nextVisit.visit_date}T00:00`))}</time>
                    ) : 'Дата уточняется'}
                    {nextVisit.reason && ` · ${nextVisit.reason}`}
                  </p>
                  <Link className="pm-link" to="/medcard?tab=overview#visits-section">К приёмам <Icon name="chevron" size={15} /></Link>
                </div>
              )}
              {lastNote && (
                <div>
                  <h2>Заметка врача</h2>
                  <p className="pm-meta">{lastNote.note.doctor_name} · <RecordedTime value={lastNote.note.created_at} /></p>
                  <p className="pm-note">{lastNote.note.text}</p>
                  <Link className="pm-link" to={`/result/${lastNote.item.id}`}>Замер с заметкой <Icon name="chevron" size={15} /></Link>
                </div>
              )}
            </section>
          )}

          {latest && (
            <>
              <PressureTrend points={stats?.points ?? items.slice().reverse().map((item) => ({
                recorded_at: item.recorded_at,
                systolic: item.systolic ?? undefined,
                diastolic: item.diastolic ?? undefined,
              }))} unavailable={statsFailed} />
              <section className="pm-section" aria-labelledby="dashboard-history">
                <div className="pm-section-heading">
                  <h2 id="dashboard-history">Последние записи</h2>
                  <Link className="pm-link" to="/medcard?tab=meas">Вся история <Icon name="chevron" size={15} /></Link>
                </div>
                <ul className="pm-history">
                  {items.slice(0, 6).map((item) => {
                    const values = recentValues(item)
                    return (
                      <li key={item.id}>
                        <Link to={`/result/${item.id}`} className="pm-history-row">
                          <RecordedTime value={item.recorded_at} />
                          <span className="pm-history-values">{values.length ? values.join(' · ') : 'Нет показателей'}</span>
                          <StatusText status={item.analysis && riskStatus[item.analysis.risk_level]} overall />
                          <Icon name="chevron" size={15} />
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </section>
              <p className="pm-meta">Сервис не ставит диагноз. При тревожных показателях обратитесь к врачу, при критических звоните 103.</p>
            </>
          )}
        </>
      )}
    </div>
  )
}
