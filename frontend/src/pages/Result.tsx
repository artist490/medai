import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import * as api from '../api'
import Disclaimer from '../components/Disclaimer'
import { Icon } from '../components/Icon'
import { SkeletonCard } from '../components/Skeleton'
import { brand } from '../brand'
import { useAuth } from '../auth'
import type { Finding, Measurement, Status } from '../types'
import '../styles/result.css'

const findingStatus: Record<Status, { label: string; order: number }> = {
  alarm: { label: 'Тревожный показатель', order: 0 },
  warn: { label: 'Требует внимания', order: 1 },
  ok: { label: 'В пределах референса', order: 2 },
}

const recordedFields = [
  ['systolic', 'Верхнее давление', 'мм рт. ст.'],
  ['diastolic', 'Нижнее давление', 'мм рт. ст.'],
  ['pulse', 'Пульс', 'уд/мин'],
  ['temperature', 'Температура', '°C'],
  ['spo2', 'Сатурация', '%'],
  ['sleep_hours', 'Сон', 'ч'],
  ['steps', 'Шаги', ''],
  ['water_ml', 'Вода', 'мл'],
  ['weight_kg', 'Вес', 'кг'],
] as const

function DateTime({ value }: { value: string }) {
  const [date, time] = value.slice(0, 16).split(/[ T]/)
  return <time dateTime={value.replace(' ', 'T')}>{date.split('-').reverse().join('.')}{time ? `, ${time}` : ''}</time>
}

function FindingRow({ finding, lead }: { finding: Finding; lead: boolean }) {
  return (
    <li className={`result-finding${lead ? ' result-finding--lead' : ''}`}>
      <div className="result-finding__main">
        <h3>{finding.label}</h3>
        <span className={`result-status result-status--${finding.status}`}>{findingStatus[finding.status].label}</span>
      </div>
      <div className="result-finding__reading">
        <div className="result-finding__value">{finding.value} <span>{finding.unit}</span></div>
        {finding.norm && <p className="result-detail">Референс: {finding.norm}</p>}
      </div>
      {finding.message && <p className="result-detail result-finding__message">{finding.message}</p>}
    </li>
  )
}

export default function Result() {
  const { id } = useParams()
  const { user } = useAuth()
  const [response, setResponse] = useState<{ id: string; measurement: Measurement } | { id: string; error: string } | null>(null)

  useEffect(() => {
    if (!id) return
    let active = true
    api.getMeasurement(id)
      .then((measurement) => { if (active) setResponse({ id, measurement }) })
      .catch((error: unknown) => {
        if (active) setResponse({ id, error: error instanceof Error ? error.message : 'Не удалось загрузить замер' })
      })
    return () => { active = false }
  }, [id])

  if (!response || response.id !== id) return <div aria-busy="true"><SkeletonCard lines={4} /></div>
  if ('error' in response) {
    return (
      <div className="result-page">
        <h1 className="page-title">Разбор замера</h1>
        <p role="alert" className="text-coral-dark">{response.error}</p>
        <Link to="/medcard?tab=meas" className="btn btn-ghost w-fit">К истории замеров</Link>
      </div>
    )
  }

  const m = response.measurement
  const analysis = m.analysis
  const findings = (analysis?.findings ?? []).slice().sort((a, b) => findingStatus[a.status].order - findingStatus[b.status].order)
  const needsCare = analysis?.risk_level === 'red' || analysis?.urgent === true
  const evaluated = findings.length > 0 || needsCare
  const tone = needsCare ? 'alarm' : !evaluated ? 'neutral' : analysis?.risk_level === 'yellow' ? 'warn' : 'ok'
  const statusText = {
    alarm: analysis?.urgent === true ? 'Требуется срочное обращение' : 'Нужен врач',
    warn: 'Есть показатели, требующие внимания',
    ok: 'Оценённые показатели в пределах референсов',
    neutral: 'Замер сохранён · оценка недоступна',
  }[tone]
  const clinicPhone = user?.branch?.phone || brand.phone
  const phoneHref = `tel:${clinicPhone.replace(/[^+\d]/g, '')}`

  return (
    <div className="result-page">
      <header className="result-page__header">
        <h1 className="page-title">Разбор замера</h1>
        <p className="result-detail">Время замера: <DateTime value={m.recorded_at} /></p>
      </header>

      <section aria-labelledby="result-status-title" className={`result-overview result-overview--${tone}`}>
        <h2 id="result-status-title" className={`result-status result-status--${tone}`}>{statusText}</h2>
        {needsCare && (
          <div className="result-overview__action">
            <p>Обратитесь к врачу. При критических значениях звоните <a href="tel:103">103</a>.</p>
            <a href={phoneHref} className="btn btn-ghost w-fit">Позвонить в клинику</a>
          </div>
        )}
        {!evaluated && <p className="result-detail">Для этого замера нет рассчитанной оценки. Сохранённые значения указаны ниже.</p>}
      </section>

      <section aria-labelledby="result-values-title">
        <h2 id="result-values-title" className="result-section-title">{findings.length ? 'Показатели' : 'Записанные значения'}</h2>
        {findings.length ? (
          <ul>
            {findings.map((finding, index) => <FindingRow key={finding.key} finding={finding} lead={index === 0} />)}
          </ul>
        ) : (
          <dl>
            {recordedFields.map(([field, label, unit]) => m[field] != null && (
              <div key={field} className="result-finding result-finding--recorded">
                <dt>{label}</dt>
                <dd className="result-finding__value">{m[field]} <span>{unit}</span></dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {analysis && evaluated && analysis.recommendations.length > 0 && (
        <section aria-labelledby="result-rules-title">
          <h2 id="result-rules-title" className="result-section-title">Рекомендации по правилам</h2>
          <ul className="result-notes">
            {analysis.recommendations.map((item, index) => <li key={index}>{item}</li>)}
          </ul>
        </section>
      )}

      {!!analysis?.notes?.length && (
        <section aria-labelledby="result-doctor-title">
          <h2 id="result-doctor-title" className="result-section-title">Комментарии врача</h2>
          <ul className="result-notes">
            {analysis.notes.map((note) => (
              <li key={note.id}>
                <p className="result-detail">{note.doctor_name} · <DateTime value={note.created_at} /></p>
                <p className="mt-1 whitespace-pre-wrap">{note.text}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis && evaluated && (analysis.llm_summary || !!analysis.llm_items?.length) && (
        <details className="result-explainer">
          <summary className="result-section-title">Пояснение ИИ</summary>
          {analysis.llm_summary && <p className="mt-3">{analysis.llm_summary}</p>}
          {!!analysis.llm_items?.length && (
            <ul className="result-notes">
              {analysis.llm_items.map((item, index) => <li key={index}>{item}</li>)}
            </ul>
          )}
        </details>
      )}

      <Disclaimer />
      <nav aria-label="Действия с замером" className="result-actions">
        <Link to="/new" className="btn btn-primary"><Icon name="pressure" size={16} /> Новый замер</Link>
        <Link to="/medcard?tab=meas" className="btn btn-ghost">История замеров</Link>
        <Link to="/chat" className="quiet-link">Спросить ассистента</Link>
      </nav>
    </div>
  )
}
