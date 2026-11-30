import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../../api'
import { Icon } from '../../components/Icon'
import EmptyArt from '../../components/EmptyArt'
import OcrText from '../../components/OcrText'
import { SkeletonRows } from '../../components/Skeleton'
import { DOC_CATEGORIES, fmtDate } from './shared'
import type { DocumentItem, LabValues, LabValue, OcrResult } from '../../types'

const LAB_STATUS: Record<LabValue['status'], { dot: string; text: string }> = {
  normal: { dot: '#17a673', text: 'В пределах референса' },
  high: { dot: '#e39a2e', text: 'Выше референса' },
  low: { dot: '#e39a2e', text: 'Ниже референса' },
  unknown: { dot: '#9fa4b0', text: 'Недостаточно данных для оценки' },
}

function LabValuesList({ lab }: { lab: LabValues }) {
  return (
    <div className="mt-3 min-w-0">
      <p className="mb-2 text-[13px] text-ink-soft">Распознано из документа. Сверьте значения и референсы с оригиналом.</p>
      <ul className="divide-y divide-line border-t border-line">
        {lab.items.map((v) => {
          const status = LAB_STATUS[v.status] ?? LAB_STATUS.unknown
          return (
            <li key={v.key} className="grid min-w-0 gap-x-4 gap-y-1.5 py-3 text-[13px] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="min-w-0 wrap-anywhere font-medium text-ink">{v.label}</span>
                <span className="min-w-0 wrap-anywhere tabular-nums text-ink">{v.value}{v.unit ? ` ${v.unit}` : ''}</span>
              </div>
              <div className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-ink-soft">
                <span className="min-w-0 wrap-anywhere tabular-nums">Референс: {v.norm_text || 'не указан'}</span>
                <span className="inline-flex min-w-0 items-baseline gap-1.5">
                  <span className="inline-block size-1.5 shrink-0 rounded-full" style={{ background: status.dot }} aria-hidden />
                  {status.text}
                </span>
              </div>
            </li>
          )
        })}
      </ul>
      {lab.unparsed > 0 && <p className="mt-2 text-[13px] text-ink-soft">Строки, которые не удалось распознать: {lab.unparsed}.</p>}
    </div>
  )
}

function groupsFor(docs: DocumentItem[], sortMode: 'cats' | 'date') {
  if (sortMode === 'date') return [{ key: 'all', label: 'Все документы', docs }]
  return DOC_CATEGORIES.map(({ key, label }) => ({
    key,
    label,
    docs: docs.filter((doc) => (DOC_CATEGORIES.some((category) => category.key === doc.category) ? doc.category : 'other') === key),
  })).filter((group) => group.docs.length)
}

function isProcessing({ status }: OcrResult) {
  return status === 'pending' || status === 'processing'
}

function recognitionStatus(ocr: OcrResult) {
  switch (ocr.status) {
    case 'ready': return 'Готово'
    case 'failed': return 'Не удалось распознать'
    case 'pending': return 'Обрабатывается · в очереди'
    case 'processing': return 'Обрабатывается'
    default: return ocr.enabled ? 'Не распознано' : 'Распознавание недоступно'
  }
}

function fmtSize(n: number) {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} МБ` : `${Math.max(1, Math.round(n / 1024))} КБ`
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? `${fallback} ${error.message}` : fallback
}

export default function DocumentsTab({ onCountChange }: { onCountChange?: (count: number) => void }) {
  const [docs, setDocs] = useState<DocumentItem[] | null>(null)
  const [listError, setListError] = useState(false)
  const [title, setTitle] = useState('')
  const [uploadBusy, setUploadBusy] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [failedUpload, setFailedUpload] = useState<{ files: File[]; title: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const uploadInFlight = useRef(false)
  const listRequest = useRef(0)
  const [textId, setTextId] = useState<number | null>(null)
  const [labId, setLabId] = useState<number | null>(null)
  const [ocrText, setOcrText] = useState<Record<number, OcrResult>>({})
  const [busyId, setBusyId] = useState<number | null>(null)
  const [rowError, setRowError] = useState<{ id: number; message: string } | null>(null)
  const [editing, setEditing] = useState<{ id: number; title: string; category: string } | null>(null)
  const [sortMode, setSortMode] = useState<'cats' | 'date'>('cats')

  const loadDocs = useCallback(async () => {
    const request = ++listRequest.current
    setListError(false)
    try {
      const { items } = await api.fetchDocuments()
      if (request === listRequest.current) setDocs(items)
    } catch {
      if (request === listRequest.current) setListError(true)
    }
  }, [])

  useEffect(() => {
    void loadDocs()
    return () => { listRequest.current += 1 }
  }, [loadDocs])

  const pending = docs?.some((doc) => isProcessing(doc.ocr)) ?? false
  useEffect(() => {
    if (!pending || listError) return
    const timer = window.setTimeout(loadDocs, 2500)
    return () => window.clearTimeout(timer)
  }, [docs, listError, loadDocs, pending])

  const count = docs?.length
  useEffect(() => {
    if (count !== undefined) onCountChange?.(count)
  }, [count, onCountChange])

  const uploadFiles = useCallback(async (files: File[], uploadTitle: string, fromInput = false) => {
    if (files.length === 0 || uploadInFlight.current) return
    uploadInFlight.current = true
    setUploadBusy(true)
    setUploadError('')
    setFailedUpload(null)
    try {
      const created = await api.uploadDocuments(files, uploadTitle)
      listRequest.current += 1
      setDocs((previous) => [...created, ...(previous ?? [])])
      if (fromInput) {
        setTitle('')
        if (fileRef.current) fileRef.current.value = ''
      }
      await loadDocs()
    } catch (error) {
      setUploadError(errorText(error, 'Не удалось загрузить документ.'))
      if (!fromInput) setFailedUpload({ files, title: uploadTitle })
    } finally {
      uploadInFlight.current = false
      setUploadBusy(false)
    }
  }, [loadDocs])

  useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      if (uploadInFlight.current) return
      const files = Array.from(event.clipboardData?.files ?? []).filter((file) =>
        ['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
      if (!files.length) return
      event.preventDefault()
      void uploadFiles(files, '')
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [uploadFiles])

  async function runRowAction(doc: DocumentItem, fallback: string, action: () => Promise<void>) {
    if (busyId !== null) return
    setBusyId(doc.id)
    setRowError(null)
    try {
      await action()
    } catch (error) {
      setRowError({ id: doc.id, message: errorText(error, fallback) })
    } finally {
      setBusyId(null)
    }
  }

  function recognize(doc: DocumentItem) {
    void runRowAction(doc, 'Не удалось запустить распознавание.', async () => {
      const result = await api.startDocumentOcr(doc.id)
      listRequest.current += 1
      setDocs((previous) => previous?.map((item) => item.id === doc.id ? { ...item, ocr: result } : item) ?? null)
      await loadDocs()
    })
  }

  function showText(doc: DocumentItem) {
    if (textId === doc.id) {
      setTextId(null)
      return
    }
    if (ocrText[doc.id]) {
      setTextId(doc.id)
      return
    }
    void runRowAction(doc, 'Не удалось загрузить распознанный текст.', async () => {
      const result = await api.fetchDocumentOcr(doc.id)
      setOcrText((previous) => ({ ...previous, [doc.id]: result }))
      setTextId(doc.id)
    })
  }

  function openOriginal(doc: DocumentItem) {
    void runRowAction(doc, 'Не удалось получить оригинал.', async () => {
      const response = await fetch(`/api/documents/${doc.id}/download`, { credentials: 'same-origin' })
      if (!response.ok) throw new Error('Повторите попытку.')
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = doc.filename
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
  }

  function remove(doc: DocumentItem) {
    if (!window.confirm(`Удалить «${doc.title}»?`)) return
    void runRowAction(doc, 'Не удалось удалить документ. Документ оставлен в списке.', async () => {
      await api.deleteDocument(doc.id)
      listRequest.current += 1
      setDocs((previous) => previous?.filter((item) => item.id !== doc.id) ?? null)
      if (textId === doc.id) setTextId(null)
      if (labId === doc.id) setLabId(null)
      await loadDocs()
    })
  }

  function saveEdit(doc: DocumentItem) {
    if (!editing || !editing.title.trim()) return
    void runRowAction(doc, 'Не удалось сохранить изменения.', async () => {
      const updated = await api.editDocument(doc.id, { title: editing.title, category: editing.category })
      listRequest.current += 1
      setDocs((previous) => previous?.map((item) => item.id === doc.id ? updated : item) ?? null)
      setEditing(null)
      await loadDocs()
    })
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <form className="doc-block flex min-w-0 flex-col gap-3" onSubmit={(event) => {
        event.preventDefault()
        const files = Array.from(fileRef.current?.files ?? [])
        if (!files.length) { setUploadError('Выберите файл для загрузки.'); return }
        void uploadFiles(files, title, true)
      }}>
        <h3 className="text-[15px] font-medium text-ink">Загрузить результат исследования</h3>
        <label className="grid min-w-0 gap-1 text-[13px] text-ink">
          Файлы исследования
          <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" multiple
                 className="flip-input min-w-0 max-w-full !py-2" disabled={uploadBusy} />
        </label>
        <label className="grid min-w-0 gap-1 text-[13px] text-ink">
          Название (необязательно)
          <input className="flip-input min-w-0" maxLength={200} value={title} disabled={uploadBusy}
                 onChange={(event) => setTitle(event.target.value)} />
        </label>
        {uploadError && <p className="text-[13px] text-coral-dark wrap-anywhere" role="alert">{uploadError}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary min-h-11" disabled={uploadBusy}>
            {uploadBusy ? 'Загружаем…' : 'Загрузить документ'}
          </button>
          {failedUpload && <button type="button" className="btn btn-ghost min-h-11"
            onClick={() => uploadFiles(failedUpload.files, failedUpload.title)}>Повторить загрузку из буфера</button>}
        </div>
        <p className="text-[13px] text-ink-soft">
          PDF или фото до 8 МБ на файл. Можно выбрать несколько файлов или вставить скриншот из буфера (Ctrl+V).
          Документы видны вам и врачу вашего филиала.
        </p>
      </form>

      {listError && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-[13px] text-coral-dark" role="alert">Не удалось обновить документы.</p>
          <button className="btn btn-ghost min-h-11" onClick={loadDocs}>Повторить загрузку списка</button>
        </div>
      )}
      {docs === null ? (
        !listError && <div aria-busy><SkeletonRows rows={3} /></div>
      ) : docs.length === 0 ? (
        <div className="grid place-items-center py-8 text-center">
          <EmptyArt className="mx-auto mb-2" />
          <p className="text-[13px] font-medium text-ink">Документов пока нет</p>
          <p className="mt-1 text-[13px] text-ink-soft">Загрузите первый результат исследования.</p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Сортировка документов">
            {(['cats', 'date'] as const).map((mode) => (
              <button key={mode} className={`chip-btn min-h-11 ${sortMode === mode ? 'chip-btn--on' : ''}`}
                      aria-pressed={sortMode === mode} onClick={() => setSortMode(mode)}>
                {mode === 'cats' ? 'По категориям' : 'По дате'}
              </button>
            ))}
          </div>
          {groupsFor(docs, sortMode).map((group) => (
            <section key={group.key} className="min-w-0" aria-labelledby={`documents-${group.key}`}>
              <h3 id={`documents-${group.key}`} className="mb-2 text-[15px] font-medium text-ink">
                {group.label} <span className="text-[13px] font-normal text-ink-soft">· {group.docs.length}</span>
              </h3>
              <ul className="divide-y divide-line border-t border-line">
                {group.docs.map((doc) => (
                  <li key={doc.id} className="min-w-0 py-3">
                    <div className="grid min-w-0 gap-x-4 gap-y-2 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
                      <div className="min-w-0">
                        <h4 className="wrap-anywhere text-sm font-medium text-ink">{doc.title}</h4>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-ink-soft">
                          <span><time dateTime={doc.uploaded_at.replace(' ', 'T')}>{fmtDate(doc.uploaded_at)}</time> · {fmtSize(doc.size)}</span>
                          <span className={`font-medium ${doc.ocr.status === 'failed' ? 'text-coral-dark' : 'text-ink'}`}>
                            {recognitionStatus(doc.ocr)}
                          </span>
                        </div>
                        {doc.doctor_viewed_at && (
                          <p className="mt-1 text-[13px] text-ink-soft">Врач открывал: {fmtDate(doc.doctor_viewed_at)}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <button className="btn btn-ghost min-h-11" disabled={busyId !== null} onClick={() => openOriginal(doc)}>
                          <Icon name="download" size={15} /> Открыть оригинал
                        </button>
                        <details className="group relative">
                          <summary className="btn btn-ghost min-h-11 cursor-pointer list-none [&::-webkit-details-marker]:hidden"
                                   aria-label={`Ещё действия: ${doc.title}`}>Ещё</summary>
                          <div className="absolute right-0 z-10 mt-1 grid w-44 rounded-lg border border-line bg-white p-1 shadow-lg">
                            <button className="min-h-11 px-2 text-left text-[13px] text-ink hover:bg-slate-50" disabled={busyId !== null}
                                    onClick={(event) => {
                                      event.currentTarget.closest('details')?.removeAttribute('open')
                                      setRowError(null)
                                      setEditing({ id: doc.id, title: doc.title, category: doc.category || 'other' })
                                    }}>Переименовать</button>
                            <button className="min-h-11 px-2 text-left text-[13px] text-coral-dark hover:bg-slate-50" disabled={busyId !== null}
                                    onClick={(event) => {
                                      event.currentTarget.closest('details')?.removeAttribute('open')
                                      remove(doc)
                                    }}>Удалить документ</button>
                          </div>
                        </details>
                      </div>
                    </div>

                    {editing?.id === doc.id && (
                      <form className="mt-3 flex min-w-0 flex-col gap-2" onSubmit={(event) => { event.preventDefault(); saveEdit(doc) }}>
                        <label className="grid gap-1 text-[13px]">
                          Название документа
                          <input className="flip-input min-w-0" maxLength={200} value={editing.title}
                                 onChange={(event) => setEditing({ ...editing, title: event.target.value })} />
                        </label>
                        <label className="grid gap-1 text-[13px]">
                          Категория
                          <select className="flip-input min-w-0" value={editing.category}
                                  onChange={(event) => setEditing({ ...editing, category: event.target.value })}>
                            {DOC_CATEGORIES.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
                          </select>
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <button className="btn btn-primary min-h-11" disabled={busyId !== null || !editing.title.trim()}>
                            {busyId === doc.id ? 'Сохраняем…' : 'Сохранить'}
                          </button>
                          <button type="button" className="btn btn-ghost min-h-11" disabled={busyId !== null}
                                  onClick={() => { setEditing(null); setRowError(null) }}>Отмена</button>
                        </div>
                      </form>
                    )}
                    {rowError?.id === doc.id && <p className="mt-2 text-[13px] text-coral-dark wrap-anywhere" role="alert">{rowError.message}</p>}
                    {isProcessing(doc.ocr) && (
                      <p className="mt-2 text-[13px] text-ink-soft" role="status">
                        Список обновится автоматически. Оригинал уже доступен.
                      </p>
                    )}
                    {doc.ocr.status === 'failed' && (
                      <p className="mt-2 text-[13px] text-ink-soft wrap-anywhere">
                        {doc.ocr.error && <>{doc.ocr.error} </>}
                        Откройте оригинал{doc.ocr.enabled ? ' или повторите распознавание.' : '.'}
                      </p>
                    )}
                    {doc.ocr.status === 'ready' && (
                      <p className="mt-2 text-[13px] text-ink-soft">Откройте распознанный текст и сверьте его с оригиналом.</p>
                    )}
                    <div className="mt-1 flex flex-wrap gap-1">
                      {doc.ocr.status === 'ready' && (
                        <button className="btn btn-ghost min-h-11" disabled={busyId !== null} aria-expanded={textId === doc.id}
                                onClick={() => showText(doc)}>{textId === doc.id ? 'Скрыть текст' : 'Показать распознанный текст'}</button>
                      )}
                      {doc.lab_values && (
                        <button className="btn btn-ghost min-h-11" aria-expanded={labId === doc.id}
                                onClick={() => setLabId(labId === doc.id ? null : doc.id)}>
                          {labId === doc.id ? 'Скрыть показатели' : 'Показать показатели'}
                        </button>
                      )}
                      {doc.ocr.enabled && (doc.ocr.status === 'disabled' || doc.ocr.status === 'failed') && (
                        <button className="btn btn-ghost min-h-11" disabled={busyId !== null} onClick={() => recognize(doc)}>
                          {doc.ocr.status === 'failed' ? 'Повторить распознавание' : 'Распознать документ'}
                        </button>
                      )}
                    </div>
                    {labId === doc.id && doc.lab_values && <LabValuesList lab={doc.lab_values} />}
                    {textId === doc.id && ocrText[doc.id] && (
                      <section className="mt-3 min-w-0 border-t border-line pt-3">
                        <h5 className="text-sm font-medium text-ink">Распознанный текст</h5>
                        <p className="mt-1 text-[13px] text-ink-soft">Распознано из документа. Проверьте текст по оригиналу.</p>
                        <button className="btn btn-ghost mt-1 min-h-11" disabled={busyId !== null} onClick={() => openOriginal(doc)}>
                          <Icon name="download" size={15} /> Открыть оригинал
                        </button>
                        <OcrText key={doc.id} text={ocrText[doc.id].text ?? ''} raw={ocrText[doc.id].text_raw} />
                      </section>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  )
}
