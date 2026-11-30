// Кабинет врача: пациенты клиники, требующие внимания — сверху.
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import * as api from '../api'
import { Icon } from '../components/Icon'
import type { DoctorSignal, PatientRow, RiskLevel } from '../types'
import { useAuth } from '../auth'
import AvatarPatient from '../components/AvatarPatient'
import { SkeletonRows } from '../components/Skeleton'
import '../styles/clinic-workspaces.css'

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
  return Number.isNaN(d.getTime()) ? 'Дата не указана' : d.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })
}

function PatientListRow({ patient, signal }: { patient: PatientRow; signal?: DoctorSignal }) {
  const survey = patient.survey_alarms > 0
  const unread = patient.unread_signals > 0
  const reviewMeasurement = patient.last_risk === 'red' || unread
  const section = reviewMeasurement ? '#psec-measurements' : survey ? '#psec-questionnaire' : patient.planned_visits > 0 ? '#psec-visits' : ''
  const action = reviewMeasurement ? 'Смотреть замеры' : survey ? 'Открыть опросник' : patient.planned_visits > 0 ? 'Смотреть приёмы' : 'Открыть карточку'
  return (
    <li className="clinic-patient-row">
      <div className="flex items-start gap-3 min-w-0">
        <span className="row-avatar clinic-patient-avatar" aria-hidden="true"><AvatarPatient size={22} /></span>
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="text-[15px] font-semibold text-ink">{patient.name || 'Имя не указано'}</p>
          <p className="clinic-meta mt-0.5">{patient.email}</p>
        </div>
      </div>
      <div className="flex flex-col items-start gap-1">
        {patient.last_risk
          ? <span className={`badge ${riskBadge[patient.last_risk]}`}>{riskLabels[patient.last_risk]}</span>
          : <span className="clinic-meta">{patient.total > 0 ? 'Нет оценки' : 'Нет замеров'}</span>}
        {unread && <span className="clinic-meta">Новые сигналы · {patient.unread_signals}</span>}
        {survey && <span className="clinic-meta">Тревожные ответы · {patient.survey_alarms}</span>}
        {patient.planned_visits > 0 && <span className="clinic-meta">Плановые приёмы · {patient.planned_visits}</span>}
      </div>
      <div className="clinic-meta tabular-nums">
        {signal ? (
          <>Замер по новому сигналу <time className="block text-ink" dateTime={signal.recorded_at.replace(' ', 'T')}>{shortDate(signal.recorded_at)}</time></>
        ) : patient.last_measurement_at ? (
          <>Последний замер с оценкой <time className="block text-ink" dateTime={patient.last_measurement_at.replace(' ', 'T')}>{shortDate(patient.last_measurement_at)}</time></>
        ) : 'Замеров с оценкой пока нет'}
        {survey && <p className="mt-1">Дата тревожного ответа не указана</p>}
      </div>
      <Link to={`/patients/${patient.id}${section}`} className="quiet-link clinic-row-action" aria-label={`${action} · ${patient.name || patient.email}`}>
        {action}<Icon name="chevron" size={14} className="shrink-0" />
      </Link>
    </li>
  )
}

export default function DoctorPatients() {
  const { user } = useAuth()
  const [items, setItems] = useState<PatientRow[]>([])
  const [latestSignals, setLatestSignals] = useState<Map<number, DoctorSignal>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searchParams] = useSearchParams()
  const query = (searchParams.get('q') ?? '').trim().toLowerCase()

  const signalsOnly = searchParams.get('view') === 'signals'

  function loadPatients() {
    setLoading(true)
    setError('')
    api.fetchSignals().then(({ items }) => {
      const latest = new Map<number, DoctorSignal>()
      for (const signal of items) {
        if (!latest.has(signal.patient_id)) latest.set(signal.patient_id, signal)
      }
      setLatestSignals(latest)
    }).catch(() => setLatestSignals(new Map()))
    api.fetchPatients()
      .then((d) => setItems(d.items))
      .catch((e) => setError(e instanceof Error ? e.message : 'Не удалось загрузить пациентов'))
      .finally(() => setLoading(false))
  }

  useEffect(loadPatients, [])

  const needsAttention = (patient: PatientRow) => patient.requires_attention || patient.unread_signals > 0
  const matches = items.filter((patient) => [patient.name, patient.email].some((value) => value?.toLowerCase().includes(query)))
  const attention = matches.filter(needsAttention)
  const others = matches.filter((patient) => !needsAttention(patient))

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

  return (
    <div className="clinic-workspace flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-5">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <h1 className="page-title">{signalsOnly ? 'Сигналы пациентов' : 'Пациенты'}</h1>
          {user?.branch && <p className="text-[15px] text-ink-soft mt-2">Филиал · {user.branch.city}</p>}
        </div>
        {signalsOnly ? (
          <Link to="/patients" className="btn btn-ghost">Все пациенты</Link>
        ) : (
          <button className="btn btn-ghost" onClick={downloadCsv}><Icon name="download" size={15} /> Выгрузить CSV</button>
        )}
      </header>
      {query && <p className="clinic-meta [overflow-wrap:anywhere]">Поиск по «{query}» <Link className="quiet-link ml-2" to={signalsOnly ? '/patients?view=signals' : '/patients'}>Сбросить</Link></p>}
      {loading ? <SkeletonRows rows={6} /> : error ? (
        <div>
          <p className="text-sm text-coral-dark mb-3" role="alert">{error}</p>
          <button className="btn btn-ghost" onClick={loadPatients}>Повторить загрузку</button>
        </div>
      ) : (
        <>
          <section className="panel">
            <h2 className="clinic-section-title">Требуют внимания <span className="clinic-meta font-normal">· {attention.length}</span></h2>
            {attention.length ? <ul className="mt-3">{attention.map((patient) => <PatientListRow key={patient.id} patient={patient} signal={latestSignals.get(patient.id)} />)}</ul> : (
              <p className="clinic-meta mt-3">{query ? 'По этому запросу сигналов нет.' : 'Нет пациентов с тревожными замерами, тревожными ответами или новыми сигналами.'}</p>
            )}
          </section>
          {!signalsOnly && (
            <section className="panel">
              <h2 className="clinic-section-title">Остальные пациенты <span className="clinic-meta font-normal">· {others.length}</span></h2>
              {others.length ? <ul className="mt-3">{others.map((patient) => <PatientListRow key={patient.id} patient={patient} />)}</ul> : (
                <p className="clinic-meta mt-3">{query ? 'Других пациентов по этому запросу нет.' : items.length ? 'Все пациенты показаны выше.' : 'Пациенты появятся после регистрации в филиале.'}</p>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}
