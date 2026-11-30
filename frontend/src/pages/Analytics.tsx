// Аналитика филиала для врача: активность замеров, риски, остывшие пациенты.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import * as api from '../api'
import type { BranchAnalytics } from '../types'
import { Icon } from '../components/Icon'
import { Skeleton, SkeletonCard } from '../components/Skeleton'

const riskLabels: Record<string, string> = {
  green: 'Норма',
  yellow: 'Внимание',
  red: 'Тревога',
}
const riskColors: Record<string, string> = {
  green: '#1e3a8a',
  yellow: '#e39a2e',
  red: '#e62a7b',
}

function Metric(props: { label: string; value: string | number; attention?: boolean }) {
  return (
    <div>
      <div className="stat-label">{props.label}</div>
      <div
        className={`mt-2 text-[30px] font-medium tracking-[-0.03em] leading-none tabular-nums ${
          props.attention ? 'text-coral' : 'text-lavender'
        }`}
      >
        {props.value}
      </div>
    </div>
  )
}

export default function Analytics() {
  const [data, setData] = useState<BranchAnalytics | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api.fetchAnalytics()
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Ошибка загрузки'))
  }, [])

  if (error) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-[13.5px] text-coral-dark">{error}</p>
        <Link to="/patients" className="quiet-link text-[12.5px]">К пациентам</Link>
      </div>
    )
  }
  if (!data) {
    return (
      <div className="flex flex-col gap-6" aria-busy>
        <Skeleton w="28%" h={14} r={4} />
        <Skeleton w="46%" h={72} r={8} />
        <SkeletonCard lines={4} />
      </div>
    )
  }

  const total = data.patients_total || 1

  return (
    <div className="flex flex-col gap-12 page-enter">
      <h1 className="stat-label">Аналитика филиала</h1>

      {/* Доминанта: сколько пациентов требует разбора — единственный крупный объект */}
      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <span className="stat-label">Требуют внимания</span>
          <span className="text-[11.5px] text-ink-soft tabular-nums">
            {data.patients_total} пациентов в филиале
          </span>
        </div>
        <div className="mt-5 flex flex-wrap items-end gap-x-7 gap-y-4">
          <span className={`display-hero ${data.requires_attention > 0 ? 'text-coral' : ''}`}>
            {data.requires_attention}
          </span>
          <div className="pb-2">
            <p className="text-[13px] text-ink-soft max-w-[42ch] leading-relaxed">
              {data.requires_attention > 0
                ? 'Есть красные или жёлтые замеры за последние дни — им нужен разбор.'
                : 'Красных и жёлтых замеров нет. Дальше — активность филиала.'}
            </p>
          </div>
        </div>
        <div className="mt-7 flex flex-wrap items-center gap-x-8 gap-y-3 text-[12.5px]">
          <Link to="/patients" className="quiet-link">
            <Icon name="chevron-left" size={13} /> К пациентам
          </Link>
        </div>
      </section>

      {/* Подчинённая полоса: остальные счётчики одной строкой */}
      <section>
        <div className="stat-strip">
          <Metric label="Пациентов в филиале" value={data.patients_total} />
          <Metric label="Без замеров 14+ дней" value={data.stale_patients} />
          <Metric
            label="Замеров за 14 дней"
            value={data.measurements_14d.reduce((s, d) => s + d.count, 0)}
          />
        </div>
      </section>

      {/* Графики: на фоне, разделены волоском */}
      <div className="grid lg:grid-cols-[1.6fr_1fr] gap-x-12 gap-y-10">
        <section className="min-w-0">
          <h2 className="stat-label">Замеры пациентов за 14 дней</h2>
          <div className="mt-4" style={{ height: 220 }}>
            <ResponsiveContainer>
              <BarChart data={data.measurements_14d} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
                <XAxis
                  dataKey="day"
                  tick={{ fontSize: 10.5, fill: '#bbbfc7' }}
                  tickLine={false}
                  axisLine={{ stroke: '#e5e7eb' }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 10.5, fill: '#bbbfc7' }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(203, 219, 255,0.04)' }}
                  labelStyle={{ color: '#bbbfc7', fontSize: 12 }}
                  itemStyle={{ color: '#0b2b45' }}
                  contentStyle={{
                    borderRadius: 6,
                    border: '1px solid #e5e7eb',
                    background: '#ffffff',
                    fontSize: 12,
                    boxShadow: 'none',
                  }}
                />
                <Bar dataKey="count" name="Замеры" className="analytics-bar" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="min-w-0 lg:border-l lg:border-line lg:pl-12">
          <h2 className="stat-label">Последний риск пациентов</h2>
          <div className="mt-5 flex flex-col gap-4">
            {(['green', 'yellow', 'red'] as const).map((k) => {
              const pct = Math.round((data.risk_split[k] / total) * 100)
              return (
                <div key={k} className="flex items-center gap-3">
                  <span className="legend-dot" style={{ background: riskColors[k] }} aria-hidden />
                  <span className="text-[12.5px] text-ink w-20">{riskLabels[k]}</span>
                  <div className="flex-1 h-1 rounded-full bg-[#e5e7eb] overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, background: riskColors[k] }} />
                  </div>
                  <span className="text-[12px] tabular-nums text-ink-soft w-14 text-right">
                    {data.risk_split[k]} · {pct}%
                  </span>
                </div>
              )
            })}
          </div>
        </section>
      </div>

      {/* Пациенты и статус — записи документа, не таблица */}
      <section>
        <h2 className="stat-label">Пациенты и их статус</h2>
        {data.patients.length === 0 ? (
          <p className="text-[13px] text-ink-soft mt-4">Пациентов в филиале пока нет</p>
        ) : (
          <div className="mt-2">
            {data.patients.map((p) => (
              <Link key={p.id} to={`/patients/${p.id}`} className="list-row">
                <span className="list-row-title text-[13.5px] font-medium text-ink min-w-0 truncate">
                  {p.name || '(без имени)'}
                </span>
                <span className="ml-auto text-[11.5px] text-ink-soft tabular-nums shrink-0">
                  {p.last_at ? `последний замер ${p.last_at.slice(0, 16).replace('T', ' ')}` : 'замеров нет'}
                </span>
                {p.last_risk && (
                  <span className="legend-dot shrink-0" style={{ background: riskColors[p.last_risk] }} aria-hidden />
                )}
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
