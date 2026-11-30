import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import * as api from '../api'
import { Icon } from '../components/Icon'
import type { IconName } from '../components/Icon'
import type { Measurement, Stats } from '../types'
import type { RiskLevel } from '../types'
import { SkeletonRows } from '../components/Skeleton'

const riskLabels: Record<RiskLevel, string> = {
  green: 'Норма',
  yellow: 'Внимание',
  red: 'Тревога',
}
const statusBadgeClass: Record<RiskLevel, string> = {
  green: 'badge-green',
  yellow: 'badge-gold',
  red: 'badge-red',
}

function shortDate(iso: string): string {
  const d = new Date(iso.replace(' ', 'T'))
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const PERIODS = [0, 7, 30] as const

function measurementValues(m: Measurement): string[] {
  const values: string[] = []
  if (m.systolic != null || m.diastolic != null) values.push(`АД ${m.systolic ?? '—'}/${m.diastolic ?? '—'} мм рт. ст.`)
  if (m.pulse != null) values.push(`Пульс ${m.pulse} уд/мин`)
  if (m.temperature != null) values.push(`Температура ${m.temperature} °C`)
  if (m.spo2 != null) values.push(`SpO₂ ${m.spo2} %`)
  if (m.weight_kg != null) values.push(`Вес ${m.weight_kg} кг`)
  if (m.sleep_hours != null) values.push(`Сон ${m.sleep_hours} ч`)
  if (m.steps != null) values.push(`${m.steps} шагов`)
  if (m.water_ml != null) values.push(`Вода ${m.water_ml} мл`)
  return values
}

function dateTime(iso: string) {
  return iso.replace(' ', 'T')
}

function formatDate(iso: string) {
  return new Date(dateTime(iso)).toLocaleString('ru-RU', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

function Chart({ title, subtitle, icon, data, series }: {
  title: string
  subtitle?: string
  icon: IconName
  data: Array<Record<string, unknown>>
  series: Array<{ key: string; name: string; color: string }>
}) {
  if (!series.some(({ key }) => data.filter((point) => typeof point[key] === 'number').length >= 2)) return null
  return (
    <section className="doc-block">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h4 className="text-[15px] font-medium text-ink flex items-center gap-2">
            <Icon name={icon} size={15} className="opacity-50" /> {title}
          </h4>
          {subtitle && <p className="text-[11.5px] text-ink-soft mt-1">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap gap-4">
          {series.map((s) => (
            <span key={s.key} className="legend-pill">
              <span className="legend-dot" style={{ background: s.color }} />{s.name}
            </span>
          ))}
        </div>
      </div>
      <div style={{ height: 220 }}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false} />
            <XAxis
              dataKey="t"
              minTickGap={18}
              tick={{ fontSize: 10.5, fill: '#bbbfc7' }}
              tickLine={false}
              axisLine={{ stroke: '#e5e7eb' }}
            />
            <YAxis
              tick={{ fontSize: 10.5, fill: '#bbbfc7' }}
              domain={['auto', 'auto']}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              labelStyle={{ color: '#bbbfc7', fontSize: 12 }}
              itemStyle={{ color: '#0b2b45' }}
              cursor={{ stroke: '#e5e7eb' }}
              contentStyle={{
                borderRadius: 6,
                border: '1px solid #e5e7eb',
                background: '#ffffff',
                fontSize: 12,
                boxShadow: 'none',
              }}
            />
            {series.map((s) => (
              <Line
                key={s.key} type="monotone" dataKey={s.key} name={s.name}
                stroke={s.color} strokeWidth={1.6}
                dot={{ r: 2.5, strokeWidth: 0, fill: s.color }}
                activeDot={{ r: 4 }}
                connectNulls
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}

export default function MeasurementsHistory({ repeatActions, onRemoved }: {
  repeatActions?: ReactNode
  onRemoved?: (id: number) => void
}) {
  const [items, setItems] = useState<Measurement[] | null>(null)
  const [total, setTotal] = useState(0)
  const [stats, setStats] = useState<Stats | null>(null)
  const [listError, setListError] = useState(false)
  const [statsError, setStatsError] = useState(false)
  const [removalError, setRemovalError] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(0)
  const [searchParams] = useSearchParams()
  const query = (searchParams.get('q') ?? '').trim().toLowerCase()

  function loadList() {
    setListError(false)
    return api.listMeasurements(100).then((data) => {
      setItems(data.items)
      setTotal(data.total)
    }).catch(() => setListError(true))
  }

  function loadStats() {
    setStatsError(false)
    return api.fetchStats().then(setStats).catch(() => setStatsError(true))
  }

  useEffect(() => {
    void loadList()
    void loadStats()
  }, [])

  async function removeMeasurement(id: number) {
    if (removing || !window.confirm('Удалить этот замер?')) return
    setRemoving(true)
    setRemovalError(false)
    try {
      await api.deleteMeasurement(id)
      setItems((previous) => previous?.filter((item) => item.id !== id) ?? null)
      setTotal((previous) => Math.max(0, previous - 1))
      onRemoved?.(id)
      await Promise.all([loadList(), loadStats()])
    } catch {
      setRemovalError(true)
    } finally {
      setRemoving(false)
    }
  }

  const cutoff = useMemo(() => {
    if (period === 0) return -Infinity
    const date = new Date()
    date.setHours(0, 0, 0, 0)
    date.setDate(date.getDate() - period + 1)
    return date.getTime()
  }, [period])
  const inPeriod = (item: { recorded_at: string }) => new Date(dateTime(item.recorded_at)).getTime() >= cutoff
  const filtered = (items ?? []).filter(inPeriod).filter((m) => !query || [
    m.recorded_at, formatDate(m.recorded_at), ...measurementValues(m),
    m.analysis?.risk_level ?? '', m.analysis ? riskLabels[m.analysis.risk_level] : 'Оценка недоступна',
  ].join(' ').toLowerCase().includes(query))
  const chartData = (stats?.points ?? []).filter(inPeriod).map((p) => ({ ...p, t: shortDate(p.recorded_at) }))
  const bmiData = (stats?.bmi_points ?? []).filter(inPeriod).map((p) => ({ t: shortDate(p.recorded_at), bmi: p.bmi }))
  const charts: Array<Parameters<typeof Chart>[0]> = [
    { title: 'Давление', subtitle: 'мм рт. ст.', icon: 'pressure', data: chartData,
      series: [{ key: 'systolic', name: 'Систолическое', color: '#1e3a8a' },
               { key: 'diastolic', name: 'Диастолическое', color: '#4a67d0' }] },
    { title: 'Пульс', subtitle: 'уд/мин', icon: 'pulse', data: chartData,
      series: [{ key: 'pulse', name: 'Пульс', color: '#1e3a8a' }] },
    { title: 'Вес', subtitle: 'кг', icon: 'scale', data: chartData,
      series: [{ key: 'weight_kg', name: 'Вес', color: '#2e93d9' }] },
    { title: 'ИМТ', subtitle: 'кг/м²', icon: 'scale', data: bmiData,
      series: [{ key: 'bmi', name: 'ИМТ', color: '#e39a2e' }] },
    { title: 'Сон', subtitle: 'часы', icon: 'sleep', data: chartData,
      series: [{ key: 'sleep_hours', name: 'Сон', color: '#1e3a8a' }] },
    { title: 'Активность', subtitle: 'шаги', icon: 'steps', data: chartData,
      series: [{ key: 'steps', name: 'Шаги', color: '#17a673' }] },
    { title: 'Вода', subtitle: 'мл', icon: 'water', data: chartData,
      series: [{ key: 'water_ml', name: 'Вода', color: '#2e93d9' }] },
  ]
  const visibleCharts = charts.filter(({ data, series }) =>
    series.some(({ key }) => data.filter((point) => typeof point[key] === 'number').length >= 2))

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <section className="doc-block min-w-0" aria-labelledby="history-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="history-title" className="text-[17px] font-medium text-ink">История замеров</h3>
          <Link to="/new" className="btn btn-ghost min-h-11">Новый замер</Link>
        </div>
        {repeatActions}
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Период истории">
          {PERIODS.map((days) => (
            <button key={days} type="button" aria-pressed={period === days}
                    className={`chip-btn min-h-11 ${period === days ? 'chip-btn--on' : ''}`}
                    onClick={() => setPeriod(days)}>{days ? `${days} дней` : 'Последние записи'}</button>
          ))}
        </div>
        <div className="mt-2 flex flex-col gap-1 text-[13px] text-ink-soft" role="status">
          {query && <p className="wrap-anywhere">Поиск: «{query}»</p>}
          {items && <p>Показано записей: {filtered.length}{total > items.length ? ` · среди ${items.length} последних из ${total}` : ''}</p>}
        </div>
        {listError && (
          <div className="my-2 flex flex-wrap items-center gap-2">
            <p className="text-[13px] text-coral-dark" role="alert">Не удалось загрузить записи.</p>
            <button className="btn btn-ghost min-h-11" onClick={loadList}>Повторить загрузку записей</button>
          </div>
        )}
        {removalError && <p className="mt-2 text-[13px] text-coral-dark" role="alert">Не удалось удалить замер. Запись оставлена в списке.</p>}
        {items === null ? (
          !listError && <div className="mt-3" aria-busy><SkeletonRows rows={5} /></div>
        ) : filtered.length === 0 ? (
          <p className="mt-3 text-[13px] text-ink-soft">
            {query ? 'В выбранном периоде ничего не найдено.' : period ? 'За этот период замеров нет.' : 'Замеров пока нет.'}
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-line border-t border-line">
            {filtered.map((m) => {
              const values = measurementValues(m)
              const risk = m.analysis?.risk_level
              return (
                <li key={m.id} className="grid min-w-0 gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0 text-[13px]">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <time className="font-medium text-ink tabular-nums" dateTime={dateTime(m.recorded_at)}>{formatDate(m.recorded_at)}</time>
                      {risk ? (
                        <span className={`badge ${statusBadgeClass[risk]} normal-case tracking-normal`}>{riskLabels[risk]}</span>
                      ) : <span className="text-ink-soft">Оценка недоступна</span>}
                    </div>
                    <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-ink-soft tabular-nums">
                      {values.length ? values.map((value) => <span key={value}>{value}</span>) : 'Нет значений'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 no-print">
                    <Link to={`/result/${m.id}`} className="btn btn-ghost min-h-11">Открыть замер</Link>
                    <button type="button" className="topbar-icon !w-11 !h-11" title="Удалить замер"
                            aria-label={`Удалить замер от ${formatDate(m.recorded_at)}`}
                            disabled={removing} onClick={() => removeMeasurement(m.id)}>
                      <Icon name="trash" size={15} />
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="flex min-w-0 flex-col gap-4" aria-labelledby="history-trends">
        <div>
          <h3 id="history-trends" className="text-[17px] font-medium text-ink">Динамика замеров</h3>
          <p className="mt-1 text-[13px] text-ink-soft">
            {period ? `За ${period} дней` : 'Последние записи'} · по данным до 60 последних замеров{query ? ' без учёта поиска' : ''}
          </p>
        </div>
        {statsError && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[13px] text-coral-dark" role="alert">Не удалось обновить графики.</p>
            <button className="btn btn-ghost min-h-11" onClick={loadStats}>Повторить загрузку графиков</button>
          </div>
        )}
        {stats ? (visibleCharts.length ? visibleCharts.map((chart) => <Chart key={chart.title} {...chart} />)
          : <p className="text-[13px] text-ink-soft">Для графика нужны хотя бы два значения одного показателя за выбранный период.</p>
        ) : !statsError && <p className="text-[13px] text-ink-soft" role="status">Загружаем графики…</p>}
      </section>
    </div>
  )
}
