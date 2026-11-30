// Кабинет врача: пациенты клиники, требующие внимания — сверху.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import * as api from '../api'
import { Icon } from '../components/Icon'
import type { PatientRow } from '../types'
import type { RiskLevel } from '../types'
import { brand } from '../brand'
import { useAuth } from '../auth'
import AvatarPatient from '../components/AvatarPatient'
import { SkeletonRows } from '../components/Skeleton'

const riskBadge: Record<RiskLevel, string> = {
  green: 'badge-green',
  yellow: 'badge-gold',
  red: 'badge-red',
}
const riskLabels: Record<RiskLevel, string> = {
  green: 'Норма',
  yellow: 'Внимание',
  red: 'Тревога',
}

function shortDate(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso.replace(' ', 'T'))
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function PatientAvatar({ p, size = 'md' }: { p: PatientRow; size?: 'sm' | 'md' }) {
  const cls = p.last_risk ? `row-avatar--${p.last_risk}` : 'row-avatar--green'
  return (
    <span className={`row-avatar ${cls} ${size === 'sm' ? '!w-8 !h-8' : ''}`}>
      <AvatarPatient size={size === 'sm' ? 20 : 26} />
    </span>
  )
}

function AttentionCard({ p }: { p: PatientRow }) {
  return (
    <Link
      to={`/patients/${p.id}`}
      className="block border-t border-line pt-4 hover:opacity-90 transition-quick"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="list-row-title text-[13.5px] font-medium text-ink flex items-center gap-2 min-w-0 truncate">
          <span className="w-1.5 h-1.5 rounded-full bg-coral shrink-0" aria-hidden />
          {p.name || p.email}
        </span>
        <Icon name="chevron" size={13} className="text-ink-soft shrink-0" />
      </div>
      <p className="text-[12.5px] leading-relaxed text-ink-soft mt-1.5">
        {(p.survey_alarms ?? 0) > 0
          ? `Опросник: ${p.survey_alarms} ${p.survey_alarms === 1 ? 'тревожный пункт' : 'тревожных пункта'}. `
          : `Последний замер ${shortDate(p.last_measurement_at)} — риск «Тревога». `}
        Требуется разбор.
      </p>
    </Link>
  )
}

export default function DoctorPatients() {
  const { user } = useAuth()
  const [items, setItems] = useState<PatientRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searchParams] = useSearchParams()
  const query = (searchParams.get('q') ?? '').trim().toLowerCase()

  useEffect(() => {
    api.fetchPatients()
      .then((d) => setItems(d.items))
      .catch((e) => setError(e instanceof Error ? e.message : 'Ошибка загрузки'))
      .finally(() => setLoading(false))
  }, [])

  // Один и тот же предикат поиска для обеих секций: найденный тревожный
  // пациент остаётся карточкой в «Требуют внимания», а не исчезает из выдачи
  const matchesQuery = useCallback(
    (p: PatientRow) =>
      !query ||
      (p.name || '').toLowerCase().includes(query) ||
      p.email.toLowerCase().includes(query),
    [query],
  )
  const attention = useMemo(
    () => items.filter((p) => p.requires_attention && matchesQuery(p)),
    [items, matchesQuery],
  )
  const others = useMemo(
    () => items.filter((p) => !p.requires_attention && matchesQuery(p)),
    [items, matchesQuery],
  )

  async function downloadCsv() {
    const resp = await fetch('/api/doctor/patients/export.csv', { credentials: 'same-origin' })
    if (!resp.ok) return
    const blob = await resp.blob()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'patients.csv'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const attentionCount = items.filter((p) => p.requires_attention).length

  return (
    <div className="flex flex-col gap-12 page-enter">
      <h1 className="stat-label">
        {user?.branch ? `${user.branch.city} · пациенты клиники` : 'Пациенты клиники'}
      </h1>

      {/* Доминанта: сколько человек ждут разбора */}
      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <span className="stat-label">Требуют разбора</span>
          <span className="text-[11.5px] text-ink-soft tabular-nums">
            всего {items.length}
          </span>
        </div>
        <div className="mt-5 flex flex-wrap items-end gap-x-7 gap-y-4">
          <span className={`display-hero ${attentionCount > 0 ? 'text-coral' : ''}`}>
            {attentionCount}
          </span>
          <div className="pb-2 max-w-[46ch]">
            <p className="text-[13px] text-ink-soft leading-relaxed">
              {attentionCount > 0
                ? 'Красные замеры, тревожные пункты опросника или непрочитанные сигналы. Дальше — все пациенты по последнему замеру.'
                : 'Красных замеров и тревожных пунктов нет. Дальше — все пациенты по последнему замеру.'}
            </p>
          </div>
        </div>
        <div className="mt-7 flex flex-wrap items-center gap-x-8 gap-y-3 text-[12.5px]">
          <button className="quiet-link" onClick={downloadCsv}>
            <Icon name="download" size={13} /> Выгрузить CSV
          </button>
          {query && <span className="text-ink-soft">поиск: «{query}»</span>}
        </div>
      </section>

      {error && <div className="text-[12.5px] text-coral-dark">{error}</div>}

      {loading ? (
        <SkeletonRows rows={6} />
      ) : (
        <>
          {attention.length > 0 && (
            <section>
              <h2 className="stat-label">
                Требуют внимания
                <span className="text-ink-soft font-normal"> · {attention.length}</span>
              </h2>
              <div className="mt-4 grid md:grid-cols-2 gap-x-10 gap-y-5">
                {attention.map((p) => <AttentionCard key={p.id} p={p} />)}
              </div>
            </section>
          )}

          {/* Список пациентов: записи документа, одна метрика на строку */}
          <section>
            <h2 className="stat-label">
              Все пациенты
              {others.length > 0 && <span className="text-ink-soft font-normal"> · {others.length}</span>}
            </h2>

            {others.length === 0 && attention.length === 0 ? (
              <p className="text-[13px] text-ink-soft mt-4">
                {query
                  ? `Никого не найдено по «${query}»`
                  : 'Пациентов пока нет — они появятся после регистрации'}
              </p>
            ) : (
              <div className="mt-2">
                {others.map((p) => (
                  <Link key={p.id} to={`/patients/${p.id}`} className="list-row">
                    <PatientAvatar p={p} />
                    <span className="min-w-0 flex-1">
                      <span className="list-row-title block text-[13.5px] font-medium text-ink truncate">
                        {p.name || '(без имени)'}
                      </span>
                      <span className="block text-[12px] text-ink-soft truncate">{p.email}</span>
                    </span>

                    {/* Статус — точка и слово, детали — тихой строкой */}
                    <span className="hidden sm:flex items-center gap-4 shrink-0">
                      {p.last_risk ? (
                        <span className={`${riskBadge[p.last_risk]} badge`}>{riskLabels[p.last_risk]}</span>
                      ) : (
                        <span className="text-[12px] text-ink-soft">нет замеров</span>
                      )}
                      {(p.unread_signals ?? 0) > 0 && (
                        <span className="flex items-center gap-1.5 text-[12px] text-coral">
                          <span className="w-1.5 h-1.5 rounded-full bg-coral" aria-hidden />
                          {p.unread_signals}
                        </span>
                      )}
                      {(p.survey_alarms ?? 0) > 0 && (
                        <span className="text-[12px] text-coral">опросник {p.survey_alarms}</span>
                      )}
                      {(p.planned_visits ?? 0) > 0 && (
                        <span className="text-[12px] text-teal-dark">
                          приём {p.planned_visits === 1 ? '' : `× ${p.planned_visits}`}
                        </span>
                      )}
                    </span>

                    <span className="text-[11.5px] text-ink-soft tabular-nums w-[92px] text-right shrink-0 hidden md:block">
                      {shortDate(p.last_measurement_at)}
                    </span>
                    <span className="text-[11.5px] text-ink-soft tabular-nums w-[54px] text-right shrink-0 hidden md:block">
                      {p.total} зам.
                    </span>
                    <Icon name="chevron" size={13} className="text-ink-soft shrink-0" />
                  </Link>
                ))}
              </div>
            )}
          </section>

          <p className="text-[11.5px] text-ink-soft border-t border-line pt-5">
            Данные пациентов конфиденциальны — доступ есть только у врачей {brand.name}.
          </p>
        </>
      )}
    </div>
  )
}
