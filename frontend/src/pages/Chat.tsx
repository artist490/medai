import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as api from '../api';
import type {
  ChatAction,
  ChatAttachment,
  ChatChart,
  ChatConversation,
  ChatHistoryItem,
  ChatMode,
  ChatSuggestion,
} from '../api';
import { useAuth } from '../auth';
import { Icon, type IconName } from '../components/Icon';
import agentLogo from '../assets/ai-agent.png';
import '../styles/clinic-workspaces.css';
import '../styles/chat.css';

const PATIENT_SUGGESTIONS = [
  { text: 'Сравни мои последние замеры давления.' },
  { text: 'Объясни, что отмечено в последнем разборе замера.' },
  { text: 'Объясни показатели из моего последнего распознанного бланка.' },
];
const DOCTOR_SUGGESTIONS = [
  { text: 'Покажи последние тревожные сигналы по замерам в моём филиале.' },
  { text: 'Сколько пациентов в моём филиале и у скольких есть замеры?' },
  { text: 'Покажи распознанный текст бланка № … пациента № …' },
];
const DOCUMENT_NOTICE =
  'Если чтение документов включено, модель может запросить распознанный текст бланка. Перед отправкой сервер пытается удалить персональные поля из этого текста.';

const SOURCE_LABELS: Record<string, string> = {
  get_profile: 'профиль',
  get_recent_measurements: 'замеры',
  search_measurements: 'замеры',
  get_patient_measurements: 'замеры',
  get_last_analysis: 'разборы замеров',
  list_my_analyses: 'разборы замеров',
  get_patient_last_analysis: 'разборы замеров',
  get_patient_analyses: 'разборы замеров',
  get_risk_history: 'история рисков',
  get_stats_summary: 'статистика замеров',
  get_my_medcard: 'медкарта',
  get_patient_medcard: 'медкарта',
  get_my_documents: 'документы',
  list_documents: 'документы',
  get_document_text: 'текст бланка',
  get_my_lab_values: 'показатели бланков',
  get_patient_lab_values: 'показатели бланков',
  get_patients_needing_attention: 'тревожные сигналы',
  get_branch_summary: 'сводка филиала',
  show_chart: 'график',
  propose_symptom_note: 'дневник',
  propose_measurement: 'замер',
};

type Message = ChatHistoryItem & { pending?: boolean };

function messageDate(value: string) {
  const date = new Date(value.replace(' ', 'T'));
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
}

// Короткая дата для списка диалогов: время сегодня, дата раньше.
function listDate(value: string) {
  const date = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) return '';
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

function shortDay(value: string) {
  const date = new Date(value.replace(' ', 'T'));
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

function formatNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function errorMessage(e: unknown, fallback: string) {
  return e instanceof Error && e.message ? e.message : fallback;
}

// Жирный текст через **…**; React экранирует содержимое — вставки HTML из ответа модели исключены.
function inline(text: string) {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, j) =>
      part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
        <strong key={j}>{part.slice(2, -2)}</strong>
      ) : (
        <span key={j}>{part}</span>
      )
    );
}

// Безопасный рендер ответа модели: абзацы, маркированные списки, жирный текст.
/** Режимы ассистента в меню «+»; id совпадают с CHAT_MODES в chat_agent.py. */
const CHAT_MODES: {
  id: ChatMode;
  label: string;
  hint: string;
  icon: IconName;
  patientOnly?: boolean;
}[] = [
  { id: 'trends', label: 'Динамика', hint: 'Тренды и графики за период', icon: 'chart' },
  { id: 'documents', label: 'Документы', hint: 'Разбор бланков и анализов', icon: 'doc' },
  {
    id: 'diary',
    label: 'Дневник',
    hint: 'Записать самочувствие или замер',
    icon: 'calendar',
    patientOnly: true,
  },
  { id: 'brief', label: 'Кратко', hint: 'Короткие ответы без списков', icon: 'bulb' },
];

const MAX_ATTACHMENTS = 5;
const ATTACH_ACCEPT = 'image/png,image/jpeg,image/webp,application/pdf';

interface PendingAttachment {
  key: string;
  name: string;
  preview?: string;
  status: 'uploading' | 'ready' | 'error';
  doc?: ChatAttachment;
  error?: string;
}

function Md({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (!list.length) return;
    blocks.push(
      <ul key={`ul-${blocks.length}`}>
        {list.map((item, j) => (
          <li key={j}>{inline(item)}</li>
        ))}
      </ul>
    );
    list = [];
  };
  text.split('\n').forEach((raw, i) => {
    const line = raw.trimEnd();
    if (/^\s*-\s/.test(line)) {
      list.push(line.replace(/^\s*-\s/, ''));
      return;
    }
    flush();
    if (line.trim() === '') return;
    const heading = /^#{1,6}\s+/.test(line);
    const clean = line.replace(/^#{1,6}\s+/, '');
    blocks.push(<p key={i}>{heading ? <strong>{inline(clean)}</strong> : inline(clean)}</p>);
  });
  flush();
  return <div className="gpt-md">{blocks}</div>;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // буфер обмена недоступен — ничего не делаем
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      className="gpt-icon-btn"
      aria-label={copied ? 'Скопировано' : 'Копировать ответ'}
      title={copied ? 'Скопировано' : 'Копировать'}
    >
      <Icon name={copied ? 'check' : 'copy'} size={15} />
    </button>
  );
}

// Линейный график замеров. Подпись и единицы приходят с сервера (label).
function ChartCard({ chart }: { chart: ChatChart }) {
  const points = chart.points;
  if (points.length === 0) {
    return <p className="gpt-note">За период {chart.days} дн. замеров по этому показателю нет.</p>;
  }
  const values = points.map(p => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const last = values[values.length - 1];
  const W = 320;
  const H = 120;
  const PAD = 10;
  const span = max - min || 1;
  const x = (i: number) =>
    points.length === 1 ? W / 2 : PAD + (i * (W - PAD * 2)) / (points.length - 1);
  const y = (v: number) => H - PAD - ((v - min) / span) * (H - PAD * 2);
  const path = points
    .map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`)
    .join(' ');

  return (
    <figure className="gpt-chart">
      <figcaption>
        <span className="gpt-chart-title">{chart.label}</span>
        <span className="gpt-chart-count">
          {points.length} зам. · {chart.days} дн.
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`График: ${chart.label}`}>
        <path
          d={path}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {points.map((p, i) => (
          <circle key={`${p.at}-${i}`} cx={x(i)} cy={y(p.value)} r={2.5} fill="currentColor" />
        ))}
      </svg>
      <div className="gpt-chart-meta">
        <span>мин {formatNumber(min)}</span>
        <span>макс {formatNumber(max)}</span>
        <span>последнее {formatNumber(last)}</span>
        <time>
          {shortDay(points[0].at)} — {shortDay(points[points.length - 1].at)}
        </time>
      </div>
    </figure>
  );
}

const ACTION_STATUS: Record<ChatAction['status'], string> = {
  pending: 'Ждёт подтверждения',
  confirmed: 'Сохранено',
  cancelled: 'Отменено',
  expired: 'Срок истёк',
};

// Предложение записи. Сохраняется только после нажатия «Подтвердить».
function ActionCard({
  action,
  onChange,
}: {
  action: ChatAction;
  onChange: (next: ChatAction) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (action.status !== 'pending') return;
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [action.status]);

  const expiresAt = new Date(action.expires_at.replace(' ', 'T')).getTime();
  const status: ChatAction['status'] =
    action.status === 'pending' && !Number.isNaN(expiresAt) && expiresAt < now
      ? 'expired'
      : action.status;

  async function confirm() {
    setBusy(true);
    setNote(null);
    try {
      await api.confirmChatAction(action.id);
      onChange({ ...action, status: 'confirmed' });
    } catch (e) {
      const err = e as { status?: number };
      if (err.status === 410) onChange({ ...action, status: 'expired' });
      setNote(errorMessage(e, 'Не удалось сохранить. Попробуйте ещё раз.'));
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    setNote(null);
    try {
      await api.cancelChatAction(action.id);
      onChange({ ...action, status: 'cancelled' });
    } catch (e) {
      setNote(errorMessage(e, 'Не удалось отменить.'));
    } finally {
      setBusy(false);
    }
  }

  const until = Number.isNaN(expiresAt)
    ? ''
    : new Date(expiresAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

  return (
    <div className={`gpt-action gpt-action--${status}`}>
      <div className="gpt-action-head">
        <Icon name={action.kind === 'measurement' ? 'pulse' : 'edit'} size={15} />
        <span className="gpt-action-label">{action.label}</span>
        <span className="gpt-action-status">{ACTION_STATUS[status]}</span>
      </div>
      {action.text && <p className="gpt-action-text">{action.text}</p>}
      {status === 'pending' && (
        <div className="gpt-action-foot">
          <span className="gpt-action-until">Подтвердите до {until}</span>
          <div className="gpt-action-buttons">
            <button type="button" className="gpt-action-cancel" onClick={cancel} disabled={busy}>
              Отмена
            </button>
            <button type="button" className="gpt-action-confirm" onClick={confirm} disabled={busy}>
              {busy ? 'Сохраняем…' : 'Подтвердить'}
            </button>
          </div>
        </div>
      )}
      {note && (
        <p className="gpt-action-note" role="alert">
          {note}
        </p>
      )}
    </div>
  );
}

function MessageRow({
  message,
  showSuggestions,
  loading,
  onSend,
  onActionChange,
}: {
  message: Message;
  showSuggestions: boolean;
  loading: boolean;
  onSend: (text: string) => void;
  onActionChange: (action: ChatAction) => void;
}) {
  if (message.role === 'user') {
    return (
      <div className="gpt-row gpt-row--user">
        <div className="gpt-bubble-user">
          {message.attachments && message.attachments.length > 0 && (
            <div className="gpt-msg-files">
              {message.attachments.map(a => (
                <span key={a.id} className="gpt-msg-file">
                  <Icon name="doc" size={13} />
                  {a.title}
                </span>
              ))}
            </div>
          )}
          {message.content}
        </div>
      </div>
    );
  }

  const sources = Array.from(
    new Set((message.tools_used ?? []).map(t => SOURCE_LABELS[t]).filter(Boolean))
  );
  const suggestions: ChatSuggestion[] = message.suggestions ?? [];

  return (
    <div className="gpt-row">
      <div className="gpt-avatar" aria-hidden="true">
        <img className="gpt-avatar-mark" src={agentLogo} alt="" width={22} height={22} />
      </div>
      <div className="gpt-body">
        {message.pending ? (
          <div className="gpt-typing" role="status" aria-label="Ассистент печатает">
            <span />
            <span />
            <span />
          </div>
        ) : (
          <>
            <Md text={message.content} />
            {(message.charts ?? []).map((chart, i) => (
              <ChartCard key={`${chart.metric}-${i}`} chart={chart} />
            ))}
            {(message.actions ?? []).map(action => (
              <ActionCard key={action.id} action={action} onChange={onActionChange} />
            ))}
            {showSuggestions && suggestions.length > 0 && (
              <div className="gpt-chips" role="list" aria-label="Что сделать дальше">
                {suggestions.map(s =>
                  s.href ? (
                    <Link key={s.label} to={s.href} role="listitem" className="gpt-chip">
                      {s.label}
                    </Link>
                  ) : (
                    <button
                      key={s.label}
                      type="button"
                      role="listitem"
                      className="gpt-chip"
                      disabled={loading}
                      onClick={() => onSend(s.send || s.label)}
                    >
                      {s.label}
                    </button>
                  )
                )}
              </div>
            )}
            <div className="gpt-foot">
              {sources.length > 0 && (
                <span className="gpt-sources">
                  <Icon name="sparkle" size={12} />
                  Источники: {sources.join(', ')}
                </span>
              )}
              <time>{messageDate(message.created_at)}</time>
              <CopyButton text={message.content} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ConversationList({
  items,
  activeId,
  query,
  disabled,
  onQuery,
  onOpen,
  onRename,
  onDelete,
}: {
  items: ChatConversation[];
  activeId: number | null;
  query: string;
  disabled: boolean;
  onQuery: (value: string) => void;
  onOpen: (id: number) => void;
  onRename: (id: number, title: string) => Promise<void>;
  onDelete: (id: number) => void;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const cancelled = useRef(false);

  async function commitRename(id: number) {
    const title = draft.trim();
    setEditingId(null);
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    if (title) await onRename(id, title);
  }

  return (
    <>
      <label className="gpt-search">
        <Icon name="search" size={14} />
        <input
          type="search"
          value={query}
          onChange={e => onQuery(e.target.value)}
          placeholder="Поиск по диалогам"
          aria-label="Поиск по диалогам"
        />
      </label>
      {items.length === 0 ? (
        <p className="gpt-side-empty">{query ? 'Ничего не найдено' : 'Диалогов пока нет'}</p>
      ) : (
        <ul className="gpt-conv-list" aria-label="Диалоги">
          {items.map(c => (
            <li key={c.id} className={`gpt-conv${c.id === activeId ? ' is-active' : ''}`}>
              {editingId === c.id ? (
                <input
                  className="gpt-conv-edit"
                  autoFocus
                  value={draft}
                  maxLength={120}
                  aria-label="Название диалога"
                  onChange={e => setDraft(e.target.value)}
                  onBlur={() => commitRename(c.id)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') {
                      cancelled.current = true;
                      e.currentTarget.blur();
                    }
                  }}
                />
              ) : (
                <>
                  <button
                    type="button"
                    className="gpt-conv-open"
                    disabled={disabled}
                    onClick={() => onOpen(c.id)}
                    aria-current={c.id === activeId ? 'true' : undefined}
                  >
                    <span className="gpt-conv-title">{c.title}</span>
                    <span className="gpt-conv-meta">{listDate(c.updated_at)}</span>
                  </button>
                  <div className="gpt-conv-actions">
                    <button
                      type="button"
                      className="gpt-icon-btn"
                      aria-label="Переименовать диалог"
                      title="Переименовать"
                      disabled={disabled}
                      onClick={() => {
                        setDraft(c.title);
                        setEditingId(c.id);
                      }}
                    >
                      <Icon name="edit" size={13} />
                    </button>
                    <button
                      type="button"
                      className="gpt-icon-btn"
                      aria-label="Удалить диалог"
                      title="Удалить"
                      disabled={disabled}
                      onClick={() => onDelete(c.id)}
                    >
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function Chat() {
  const { user } = useAuth();
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [query, setQuery] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<ChatMode>('default');
  const [menuOpen, setMenuOpen] = useState(false);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const plusRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const isDoctor = user?.role === 'doctor';
  const modeOptions = CHAT_MODES.filter(m => !m.patientOnly || !isDoctor);
  const activeMode = CHAT_MODES.find(m => m.id === mode);
  const uploading = attachments.some(a => a.status === 'uploading');
  const hasReady = attachments.some(a => a.status === 'ready');

  // Меню «+» закрывается по клику вне его и по Escape
  useEffect(() => {
    if (!menuOpen) return;
    function onPointer(e: MouseEvent) {
      if (!plusRef.current?.contains(e.target as Node)) setMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);
  const endRef = useRef<HTMLDivElement>(null);
  const booted = useRef(false);

  const suggestions = user?.role === 'doctor' ? DOCTOR_SUGGESTIONS : PATIENT_SUGGESTIONS;
  const activeTitle = conversations.find(c => c.id === activeId)?.title ?? 'Новый диалог';

  // Поле растёт вместе с текстом до 200px
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [input]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  const openConversation = useCallback(async (id: number) => {
    setDrawerOpen(false);
    try {
      const res = await api.getChatConversation(id);
      setActiveId(id);
      setMessages(res.items);
      setError(null);
    } catch (e) {
      const err = e as { status?: number };
      if (err.status !== 401) setError(errorMessage(e, 'Не удалось открыть диалог'));
    }
  }, []);

  // Список диалогов: при первой загрузке открываем последний; поиск — с задержкой.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const timer = setTimeout(
      async () => {
        try {
          const res = await api.listChatConversations(query);
          if (cancelled) return;
          setConversations(res.items);
          if (!booted.current) {
            booted.current = true;
            if (res.items[0]) await openConversation(res.items[0].id);
          }
        } catch (e) {
          const err = e as { status?: number };
          if (!cancelled && err.status !== 401)
            setError(errorMessage(e, 'Не удалось загрузить диалоги'));
        }
      },
      query ? 250 : 0
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, user, openConversation]);

  function refreshList() {
    api
      .listChatConversations(query)
      .then(res => setConversations(res.items))
      .catch(() => {
        /* список обновится при следующем действии */
      });
  }

  function releasePreviews(items: PendingAttachment[]) {
    items.forEach(a => {
      if (a.preview) URL.revokeObjectURL(a.preview);
    });
  }

  function removeAttachment(key: string) {
    releasePreviews(attachments.filter(a => a.key === key));
    setAttachments(prev => prev.filter(a => a.key !== key));
  }

  // Файлы грузятся сразу тем же эндпоинтом, что и медкарта; в сообщение уходят их id
  function addFiles(files: File[]) {
    const room = Math.max(MAX_ATTACHMENTS - attachments.length, 0);
    if (files.length > room) setError(`К сообщению можно прикрепить до ${MAX_ATTACHMENTS} файлов`);
    const picked = files.slice(0, room);
    const items: PendingAttachment[] = picked.map(file => ({
      key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      name: file.name,
      preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
      status: 'uploading',
    }));
    setAttachments(prev => [...prev, ...items]);
    picked.forEach((file, i) => {
      const key = items[i].key;
      api
        .uploadDocuments([file], '')
        .then(([doc]) =>
          setAttachments(prev =>
            prev.map((a): PendingAttachment =>
              a.key === key
                ? { ...a, status: 'ready', doc: { id: doc.id, title: doc.title, mime: doc.mime } }
                : a
            )
          )
        )
        .catch((e: unknown) =>
          setAttachments(prev =>
            prev.map((a): PendingAttachment =>
              a.key === key
                ? { ...a, status: 'error', error: errorMessage(e, 'Не удалось загрузить') }
                : a
            )
          )
        );
    });
  }

  function newChat() {
    if (loading) return;
    setActiveId(null);
    setMessages([]);
    setInput('');
    releasePreviews(attachments);
    setAttachments([]);
    setError(null);
    setDrawerOpen(false);
    inputRef.current?.focus();
  }

  async function send(override?: string) {
    const typed = (override ?? input).trim();
    const sent = attachments.filter(a => a.status === 'ready' && a.doc);
    if (loading || uploading || (!typed && sent.length === 0)) return;
    if (attachments.some(a => a.status === 'error')) {
      setError('Уберите файл, который не загрузился, и попробуйте снова');
      return;
    }
    const text = typed || 'Посмотри прикреплённые файлы';
    const docs = sent.flatMap(a => (a.doc ? [a.doc] : []));
    setInput('');
    setError(null);

    const now = new Date().toISOString();
    setMessages(prev => [
      ...prev,
      { id: Date.now(), role: 'user', content: text, created_at: now, attachments: docs },
      { id: Date.now() + 1, role: 'assistant', content: '', created_at: now, pending: true },
    ]);
    setLoading(true);

    try {
      const reply = await api.sendChat(text, activeId, {
        mode,
        attachmentIds: docs.map(d => d.id),
      });
      setActiveId(reply.conversation.id);
      setMessages(prev =>
        prev.map(m =>
          m.pending
            ? {
                id: reply.message_id,
                role: 'assistant' as const,
                content: reply.reply,
                created_at: new Date().toISOString(),
                tools_used: reply.tools_used,
                charts: reply.charts,
                suggestions: reply.suggestions,
                actions: reply.actions,
              }
            : m
        )
      );
      releasePreviews(sent);
      setAttachments(prev => prev.filter(a => !sent.some(s => s.key === a.key)));
      refreshList();
    } catch (e: unknown) {
      setError(errorMessage(e, 'Ошибка отправки'));
      setMessages(prev => prev.filter(m => !m.pending));
      setInput(prev => prev || text);
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  }

  function updateAction(action: ChatAction) {
    setMessages(prev =>
      prev.map(m =>
        m.actions?.some(a => a.id === action.id)
          ? { ...m, actions: m.actions.map(a => (a.id === action.id ? action : a)) }
          : m
      )
    );
  }

  async function rename(id: number, title: string) {
    try {
      const updated = await api.renameChatConversation(id, title);
      setConversations(prev => prev.map(c => (c.id === id ? { ...c, title: updated.title } : c)));
    } catch (e) {
      setError(errorMessage(e, 'Не удалось переименовать диалог'));
    }
  }

  async function remove(id: number) {
    if (!window.confirm('Удалить этот диалог вместе с перепиской?')) return;
    try {
      await api.deleteChatConversation(id);
      setConversations(prev => prev.filter(c => c.id !== id));
      if (id === activeId) newChat();
    } catch (e) {
      setError(errorMessage(e, 'Не удалось удалить диалог'));
    }
  }

  async function clearAll() {
    if (!window.confirm('Удалить все диалоги? Это действие нельзя отменить.')) return;
    try {
      await api.clearChat();
      setConversations([]);
      newChat();
    } catch (e) {
      setError(errorMessage(e, 'Не удалось очистить диалоги'));
    }
  }

  return (
    <div className={`clinic-workspace gpt-chat${drawerOpen ? ' is-drawer-open' : ''}`}>
      <aside className="gpt-side" aria-label="Список диалогов">
        <div className="gpt-side-head">
          <button type="button" className="gpt-new" onClick={newChat} disabled={loading}>
            <Icon name="plus" size={15} />
            <span>Новый диалог</span>
          </button>
        </div>
        <ConversationList
          items={conversations}
          activeId={activeId}
          query={query}
          disabled={loading}
          onQuery={setQuery}
          onOpen={openConversation}
          onRename={rename}
          onDelete={remove}
        />
        {conversations.length > 0 && (
          <button type="button" className="gpt-side-clear" onClick={clearAll} disabled={loading}>
            <Icon name="trash" size={13} />
            <span>Удалить все диалоги</span>
          </button>
        )}
      </aside>
      {drawerOpen && (
        <button
          type="button"
          className="gpt-scrim"
          aria-label="Закрыть список диалогов"
          onClick={() => setDrawerOpen(false)}
        />
      )}

      <section className="gpt-main">
        <div className="gpt-toolbar">
          <button
            type="button"
            className="gpt-icon-btn gpt-drawer-toggle"
            onClick={() => setDrawerOpen(v => !v)}
            aria-label="Открыть список диалогов"
            aria-expanded={drawerOpen}
          >
            <Icon name="message" size={16} />
          </button>
          <span className="gpt-title-logo" aria-hidden="true">
            <img src={agentLogo} alt="" width={18} height={18} />
          </span>
          <h1 className="gpt-title">{activeTitle}</h1>
          <button
            type="button"
            className="gpt-icon-btn gpt-new-mobile"
            onClick={newChat}
            disabled={loading}
            aria-label="Новый диалог"
          >
            <Icon name="plus" size={16} />
          </button>
        </div>

        <div className="gpt-scroll">
          {messages.length === 0 ? (
            <div className="gpt-welcome">
              <div className="gpt-welcome-mark" aria-hidden="true">
                <img className="gpt-welcome-logo" src={agentLogo} alt="" width={44} height={44} />
              </div>
              <h2>Чем могу помочь?</h2>
              <p>Отвечу по вашим замерам, медкарте и распознанным бланкам.</p>
              <div className="gpt-suggestions" role="list" aria-label="Предлагаемые вопросы">
                {suggestions.map(s => (
                  <button
                    key={s.text}
                    type="button"
                    role="listitem"
                    className="gpt-suggestion"
                    onClick={() => send(s.text)}
                  >
                    {s.text}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="gpt-thread" role="log" aria-live="polite">
              {messages.map((msg, idx) => (
                <MessageRow
                  key={`${msg.role}-${msg.id}-${idx}`}
                  message={msg}
                  showSuggestions={idx === messages.length - 1}
                  loading={loading}
                  onSend={send}
                  onActionChange={updateAction}
                />
              ))}
              <div ref={endRef} />
            </div>
          )}
        </div>

        <div className="gpt-dock">
          {error && (
            <div className="gpt-error" role="alert">
              <Icon name="warning" size={16} />
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="gpt-icon-btn"
                aria-label="Закрыть"
              >
                <Icon name="close" size={14} />
              </button>
            </div>
          )}

          <form
            className="gpt-composer"
            onSubmit={e => {
              e.preventDefault();
              send();
            }}
          >
            {(mode !== 'default' || attachments.length > 0) && (
              <div className="gpt-composer-top">
                {activeMode && (
                  <span className="gpt-mode-pill">
                    <Icon name={activeMode.icon} size={14} />
                    {activeMode.label}
                    <button
                      type="button"
                      onClick={() => setMode('default')}
                      aria-label={`Выключить режим «${activeMode.label}»`}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </span>
                )}
                {attachments.map(a => (
                  <span key={a.key} className={`gpt-attachment gpt-attachment--${a.status}`}>
                    {a.preview ? (
                      <img className="gpt-attachment-thumb" src={a.preview} alt="" />
                    ) : (
                      <span className="gpt-attachment-thumb gpt-attachment-doc">
                        <Icon name="doc" size={16} />
                      </span>
                    )}
                    <span className="gpt-attachment-text">
                      <span className="gpt-attachment-name">{a.name}</span>
                      <span className="gpt-attachment-state">
                        {a.status === 'uploading'
                          ? 'Загружается…'
                          : a.status === 'error'
                            ? a.error
                            : 'Готово'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => removeAttachment(a.key)}
                      aria-label={`Убрать ${a.name}`}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="gpt-plus" ref={plusRef}>
              <button
                type="button"
                id="gpt-lens-plus"
                className="gpt-plus-btn glass-lens glass-lens--round"
                data-open={menuOpen || undefined}
                onClick={() => setMenuOpen(v => !v)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Файлы и режимы ассистента"
              >
                <Icon name="plus" size={18} />
              </button>
              {menuOpen && (
                <div className="gpt-plus-menu" role="menu">
                  {!isDoctor && (
                    <button
                      type="button"
                      role="menuitem"
                      className="gpt-menu-item"
                      onClick={() => {
                        setMenuOpen(false);
                        fileRef.current?.click();
                      }}
                    >
                      <span className="gpt-menu-icon">
                        <Icon name="paperclip" size={16} />
                      </span>
                      <span className="gpt-menu-text">
                        <b>Фото или файл</b>
                        <small>PDF, PNG, JPG, WebP · до 8 МБ</small>
                      </span>
                    </button>
                  )}
                  <div className="gpt-menu-title">Режим ассистента</div>
                  {modeOptions.map(m => (
                    <button
                      key={m.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={mode === m.id}
                      className="gpt-menu-item"
                      onClick={() => {
                        setMode(prev => (prev === m.id ? 'default' : m.id));
                        setMenuOpen(false);
                      }}
                    >
                      <span className="gpt-menu-icon">
                        <Icon name={m.icon} size={16} />
                      </span>
                      <span className="gpt-menu-text">
                        <b>{m.label}</b>
                        <small>{m.hint}</small>
                      </span>
                      {mode === m.id && <Icon name="check" size={16} className="gpt-menu-check" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <input
              ref={fileRef}
              type="file"
              accept={ATTACH_ACCEPT}
              multiple
              hidden
              onChange={e => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = '';
                addFiles(files);
              }}
            />

            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Спросите о замерах, медкарте или бланке…"
              aria-label="Сообщение ассистенту"
            />
            <button
              type="submit"
              className="gpt-send"
              disabled={(!input.trim() && !hasReady) || loading || uploading}
              aria-label="Отправить"
            >
              <Icon name="send" size={16} />
            </button>
          </form>

          <p className="gpt-disclaimer">
            Ассистент может ошибаться и не заменяет консультацию врача.
          </p>

          <details className="gpt-details">
            <summary>Как обрабатывается переписка</summary>
            <div>
              <p>Каждый диалог хранится в кабинете отдельно и виден только вам.</p>
              <p>{DOCUMENT_NOTICE}</p>
              <p>
                Записи в дневник и замеры создаются только после вашего подтверждения; срок
                подтверждения — 10 минут.
              </p>
              <p>Диалоги можно удалить по отдельности или все сразу.</p>
            </div>
          </details>
        </div>
      </section>
    </div>
  );
}
