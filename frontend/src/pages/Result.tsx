import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import * as api from '../api'
import RiskBadge from '../components/RiskBadge'
import AvatarDoctor from '../components/AvatarDoctor'
import Disclaimer from '../components/Disclaimer'
import { Icon } from '../components/Icon'
import type { IconName } from '../components/Icon'
import { SkeletonCard } from '../components/Skeleton'
import { brand } from '../brand'
import { useAuth } from '../auth'
import type { Measurement } from '../types'

const ADVICE_ICONS: IconName[] = ['bulb', 'run', 'water', 'salad', 'sleep', 'clock']

export default function Result() {
  const { id } = useParams()
  const { user } = useAuth()
  const [m, setM] = useState<Measurement | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api.getMeasurement(id!)
      .then(setM)
      .catch((e) => setError(e instanceof Error ? e.message : 'Ошибка загрузки'))
  }, [id])

  if (error) {
    return (
      <div className="text-center py-10">
        <p className="text-[13.5px] text-coral-dark mb-4">{error}</p>
        <Link to="/" className="btn btn-ghost">На главную</Link>
      </div>
    )
  }
  if (!m) return <div aria-busy><SkeletonCard lines={4} /></div>

  const a = m.analysis!
  const hasAlarm = a.findings.some((f) => f.status === 'alarm')
  const statusDot: Record<string, string> = {
    ok: 'bg-green',
    warn: 'bg-gold',
    alarm: 'bg-coral',
  }
  // Доминанта разбора — давление: с него начинают читать любой замер
  const lead = a.findings.find((f) => f.key === 'blood_pressure') ?? a.findings[0]
  const rest = a.findings.filter((f) => f !== lead)

  return (
    <div className="flex flex-col gap-12 page-enter">
      <h1 className="stat-label">Разбор замера</h1>

      {/* Доминанта: один показатель крупно, остальные — ниже строкой */}
      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <span className="stat-label">{lead.label}</span>
          <span className="text-[11.5px] text-ink-soft tabular-nums">
            замер {a.created_at.slice(0, 16).replace('T', ' ')}
          </span>
        </div>

        <div className="mt-5 flex flex-wrap items-end gap-x-7 gap-y-4">
          <span className={`display-hero ${hasAlarm ? 'text-coral' : ''}`}>{lead.value}</span>
          <div className="pb-2 flex flex-col gap-2">
            <span className="text-[12px] text-ink-soft">{lead.unit}</span>
            <RiskBadge level={a.risk_level} />
          </div>
          <p className="pb-2 text-[13px] text-ink-soft leading-relaxed max-w-[46ch]">
            {lead.message}
          </p>
        </div>

        <div className="mt-7 flex flex-wrap items-center gap-x-8 gap-y-3 text-[12.5px]">
          <Link to="/new" className="quiet-link">
            <Icon name="pressure" size={13} /> Новый замер
          </Link>
          <Link to="/medcard" className="quiet-link">
            Медкарта <Icon name="chevron" size={12} />
          </Link>
          <Link to="/chat" className="quiet-link">Спросить ассистента</Link>
        </div>
      </section>

      {hasAlarm && (
        <section className="border-t border-coral/40 pt-6">
          <div className="flex items-center gap-2 text-[13.5px] font-medium text-coral-dark">
            <Icon name="warning" size={16} /> Обратитесь к врачу
          </div>
          <p className="text-[13px] leading-relaxed text-ink-soft mt-2 max-w-[70ch]">
            Есть тревожные показатели. Не ждите ухудшения — запишитесь к терапевту
            или позвоните в клинику:{' '}
            <span className="text-ink font-medium">{user?.branch?.phone || brand.phone}</span>.
            При критических значениях звоните 103.
          </p>
        </section>
      )}

      {rest.length > 0 && (
        <section>
          <h2 className="text-[19px] font-medium tracking-[-0.02em] text-ink pb-3 border-b border-line">
            Остальные показатели
          </h2>
          <div className="mt-1">
            {rest.map((f) => (
              <div key={f.key} className="list-row items-baseline">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDot[f.status] ?? 'bg-green'}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="list-row-title block text-[13.5px] font-medium text-ink">
                    {f.label}
                  </span>
                  <span className="block text-[12px] text-ink-soft truncate">{f.message}</span>
                </span>
                <span className="text-[15px] font-medium tabular-nums text-ink shrink-0">
                  {f.value}
                  <span className="text-[11.5px] font-normal text-ink-soft ml-1">{f.unit}</span>
                </span>
                <span className="text-[11.5px] text-ink-soft tabular-nums whitespace-nowrap text-right shrink-0 hidden sm:block">
                  норма {f.norm}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {a.notes && a.notes.length > 0 && (
        <section>
          <h2 className="text-[19px] font-medium tracking-[-0.02em] text-ink pb-3 border-b border-line">
            Комментарий врача
          </h2>
          <div className="mt-1">
            {a.notes.map((n) => (
              <div key={n.id} className="doc-block">
                <div className="text-[11.5px] text-ink-soft flex items-center gap-1.5">
                  <AvatarDoctor size={18} /> {n.doctor_name} · {n.created_at.slice(0, 16)}
                </div>
                <p className="text-[13.5px] leading-relaxed text-ink mt-2">{n.text}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="text-[19px] font-medium tracking-[-0.02em] text-ink pb-3 border-b border-line">
          Что можно сделать
        </h2>

        <div className="mt-6">
          {a.llm_summary && (
            <p className="text-[14px] leading-relaxed text-ink max-w-[78ch] mb-6">
              {a.llm_summary}
            </p>
          )}

          <ul className="flex flex-col">
            {(a.llm_items ?? a.recommendations).map((item, i) => (
              <li key={i} className="flex gap-3 text-[13.5px] leading-relaxed text-ink border-t border-line py-3.5">
                <Icon
                  name={ADVICE_ICONS[i % ADVICE_ICONS.length]}
                  size={16}
                  className="mt-0.5 text-teal-dark shrink-0"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <p className="text-[11.5px] text-ink-soft mt-4 pt-4 border-t border-line">
            {a.source === 'rules+llm'
              ? 'Текст сформулирован языковой моделью по вашим показателям; данные обезличены и хранятся в РФ.'
              : 'Рекомендации составлены базой правил по медицинским нормам, без обращения к языковой модели.'}
          </p>
        </div>
      </section>

      <Disclaimer urgent={a.risk_level === 'red'} phone={user?.branch?.phone} />
    </div>
  )
}
