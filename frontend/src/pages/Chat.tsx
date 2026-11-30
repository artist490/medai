import { useEffect, useRef, useState } from 'react'
import * as api from '../api'
import { useAuth } from '../auth'
import { Icon } from '../components/Icon'
import { Skeleton } from '../components/Skeleton'
import type { ChatMessage } from '../types'
import '../styles/clinic-workspaces.css'

const PATIENT_SUGGESTIONS = [
  { text: 'Сравни мои последние замеры давления.' },
  { text: 'Объясни, что отмечено в последнем разборе замера.' },
  { text: 'Объясни показатели из моего последнего распознанного бланка.', document: true },
]
const DOCTOR_SUGGESTIONS = [
  { text: 'Покажи последние тревожные сигналы по замерам в моём филиале.' },
  { text: 'Сколько пациентов в моём филиале и у скольких есть замеры?' },
  { text: 'Покажи распознанный текст бланка № … пациента № …', document: true },
]

const SOURCE_LABELS: Record<string, string> = {
  get_profile: 'профиль',
  get_recent_measurements: 'замеры', search_measurements: 'замеры', get_patient_measurements: 'замеры',
  get_last_analysis: 'разборы замеров', list_my_analyses: 'разборы замеров', get_patient_last_analysis: 'разборы замеров',
  get_patient_analyses: 'разборы замеров', get_risk_history: 'история рисков', get_stats_summary: 'статистика замеров',
  get_my_medcard: 'медкарта', get_patient_medcard: 'медкарта',
  get_my_visits: 'приёмы', get_patient_visits: 'приёмы', get_doctor_notes: 'заметки врача', get_my_goals: 'цели',
  list_my_documents: 'список документов', get_patient_documents: 'список документов',
  read_my_document: 'распознанный текст бланка', get_patient_document: 'распознанный текст бланка',
  get_my_lab_values: 'показатели из бланков', compare_my_lab_documents: 'сравнение бланков',
  get_patients_overview: 'пациенты филиала', get_patients_needing_attention: 'тревожные сигналы',
}

const DOCUMENT_NOTICE = 'Если чтение документов включено, модель может запросить распознанный текст бланка. Перед отправкой сервер пытается удалить персональные поля из этого текста.'

type Message = ChatMessage & { tools?: string[]; documentPrompt?: boolean; pending?: boolean }

function messageDate(value: string) {
  const date = new Date(value.replace(' ', 'T'))
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })
}

// Безопасный рендер markdown-ответа модели (только жирный и пункты;
// React экранирует текст — XSS от содержимого модели исключён).
function Md({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <>
      {lines.map((line, i) => {
        if (line.trim() === "") return <div key={i} className="h-2" />;
        const bullet = /^-\s/.test(line);
        const clean = line.replace(/^\s*-\s/, "");
        const parts = clean.split(/\*\*([^*]+)\*\*/g);
        const body = parts.map((seg, j) =>
          j % 2 === 1 ? <strong key={j} className="font-medium">{seg}</strong> : seg,
        );
        return (
          <div key={i} className={bullet ? "flex gap-2 items-start" : ""}>
            {bullet && <span className="text-ink-soft" aria-hidden>•</span>}
            <span>{body}</span>
          </div>
        );
      })}
    </>
  );
}

export default function Chat() {
  const { user } = useAuth()
  const isDoctor = user?.role === 'doctor'
  const [items, setItems] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [documentPrompt, setDocumentPrompt] = useState(false)
  const [busy, setBusy] = useState<'sending' | 'clearing' | null>(null)
  const [error, setError] = useState('')
  const [historyError, setHistoryError] = useState('')
  const [historyLoading, setHistoryLoading] = useState(true)
  const boxRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  function loadHistory() {
    setHistoryLoading(true)
    setHistoryError('')
    api.fetchChatHistory()
      .then((result) => setItems(result.items))
      .catch((err) => setHistoryError(err instanceof Error ? err.message : 'Не удалось загрузить историю'))
      .finally(() => setHistoryLoading(false))
  }

  useEffect(loadHistory, [])
  useEffect(() => {
    if (boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight
  }, [items, busy])

  async function send() {
    const message = input.trim()
    if (!message || busy || historyLoading || historyError) return
    setError('')
    setBusy('sending')
    const pendingId = -Date.now()
    setItems((prev) => [...prev, {
      id: pendingId, role: 'user', content: message, documentPrompt, pending: true,
      created_at: new Date().toISOString(),
    }])
    try {
      const reply = await api.sendChat(message)
      setItems((prev) => [...prev.map((item) => item.id === pendingId ? { ...item, pending: false } : item), {
        id: pendingId - 1, role: 'assistant', content: reply.reply, tools: reply.tools_used,
        created_at: new Date().toISOString(),
      }])
      setInput('')
      setDocumentPrompt(false)
    } catch (err) {
      setItems((prev) => prev.filter((item) => item.id !== pendingId))
      setError(err instanceof Error ? err.message : 'Не удалось отправить сообщение')
    } finally {
      setBusy(null)
    }
  }

  async function clear() {
    if (busy || !window.confirm('Удалить историю переписки из кабинета?')) return
    setError('')
    setBusy('clearing')
    try {
      await api.clearChat()
      setItems([])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось очистить переписку')
    } finally {
      setBusy(null)
    }
  }

  const suggestions = isDoctor ? DOCTOR_SUGGESTIONS : PATIENT_SUGGESTIONS

  return (
    <div className="clinic-workspace flex flex-col gap-5 w-full max-w-3xl">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Ассистент</h1>
          <p className="text-[15px] text-ink-soft mt-2">
            {isDoctor ? 'Вопросы о пациентах вашего филиала и их замерах.' : 'Вопросы о ваших замерах, разборах и результатах анализов.'}
          </p>
        </div>
        {items.length > 0 && (
          <button className="btn btn-ghost" onClick={clear} disabled={!!busy}>
            <Icon name="trash" size={15} /> {busy === 'clearing' ? 'Удаляем…' : 'Очистить историю'}
          </button>
        )}
      </header>
      <section className="panel flex min-w-0 flex-col gap-4" aria-label="Чат с ассистентом">
        {historyLoading && (
          <div className="flex flex-col gap-3 py-2" aria-busy="true" aria-label="Загружаем историю">
            <Skeleton w="35%" h={11} />
            <Skeleton w="68%" h={34} r={6} />
          </div>
        )}
        {historyError && (
          <div>
            <p className="text-sm text-coral-dark mb-3" role="alert">{historyError}</p>
            <button className="btn btn-ghost" onClick={loadHistory}>Повторить загрузку</button>
          </div>
        )}
        {!historyLoading && !historyError && items.length === 0 && (
          <div>
            <h2 className="clinic-section-title">Примеры вопросов</h2>
            <ul className="mt-2 divide-y divide-line">
              {suggestions.map((suggestion) => (
                <li key={suggestion.text}>
                  <button type="button" className="clinic-suggestion" disabled={!!busy}
                          onClick={() => {
                            setInput(suggestion.text)
                            setDocumentPrompt(!!suggestion.document)
                            inputRef.current?.focus()
                          }}>
                    <span>
                      {suggestion.text}
                      {suggestion.document && <span className="clinic-meta block">Запрос к распознанному бланку</span>}
                    </span>
                    <Icon name="chevron" size={16} className="shrink-0" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {items.length > 0 && (
          <div ref={boxRef} className="clinic-chat-history" role="log" aria-label="Переписка" tabIndex={0}>
            {items.map((message) => {
              const isUser = message.role === 'user'
              const sources = [...new Set(message.tools?.map((tool) => SOURCE_LABELS[tool]).filter(Boolean))]
              return (
                <article key={message.id} className={`clinic-message${isUser ? ' clinic-message--user' : ''}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-2">
                    <span className="text-sm font-semibold text-ink">{isUser ? 'Вы' : 'ИИ-ассистент'}</span>
                    <time className="clinic-meta tabular-nums" dateTime={message.created_at.replace(' ', 'T')}>{messageDate(message.created_at)}</time>
                  </div>
                  <Md text={message.content} />
                  {message.documentPrompt && <p className="clinic-meta mt-2">Запрос к распознанному бланку</p>}
                  {message.pending && <p className="clinic-meta mt-2">Отправляется…</p>}
                  {sources.length > 0 && <p className="clinic-meta border-t border-line mt-2 pt-2">Запросы к данным · {sources.join(', ')}</p>}
                </article>
              )
            })}
            {busy === 'sending' && <p className="clinic-meta" role="status">Ожидаем ответ…</p>}
          </div>
        )}
        {error && <p className="text-sm text-coral-dark" role="alert">{error}</p>}

        <form className="flex flex-col gap-2 border-t border-line pt-4" onSubmit={(e) => { e.preventDefault(); void send() }}>
          <label htmlFor="chat-input" className="flip-label">Сообщение ассистенту</label>
          <p className="clinic-meta" id="chat-notice">Ассистент не ставит диагнозы. Не вводите ФИО, контакты и номера личных документов.</p>
          <p className="clinic-meta" id="chat-transfer">Когда ИИ включён, недавние сообщения и запрошенные данные передаются настроенному провайдеру.</p>
          <p className="clinic-meta" id="chat-document-notice">
            {documentPrompt ? DOCUMENT_NOTICE : 'При включённом чтении документов модель может запросить распознанный текст бланка.'}
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <textarea id="chat-input" ref={inputRef} className="flip-input grow basis-56 min-w-0 resize-y"
                      rows={2} value={input} maxLength={2000} readOnly={!!busy}
                      aria-describedby="chat-notice chat-transfer chat-document-notice"
                      onChange={(e) => { setInput(e.target.value); if (!e.target.value.trim()) setDocumentPrompt(false) }} />
            <button className="btn btn-primary shrink-0" disabled={!!busy || historyLoading || !!historyError || !input.trim()}>
              <Icon name="send" size={15} /> Отправить
            </button>
          </div>
        </form>
        <details className="clinic-meta">
          <summary className="cursor-pointer text-teal-dark">Как обрабатывается переписка</summary>
          <p className="mt-2">Сообщения сохраняются в кабинете. По умолчанию используется DeepSeek через PlusVibe.</p>
          <p className="mt-2">{DOCUMENT_NOTICE} Модель также может получить названия документов и извлечённые показатели.</p>
          <p className="mt-2">Кнопка очистки удаляет историю из кабинета. Сроки хранения у провайдера здесь не подтверждены.</p>
        </details>
      </section>
    </div>
  )
}
