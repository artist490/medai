import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import * as api from '../api'
import { useAuth } from '../auth'

const POLL_MS = 2000

// Компьютер показывает QR-код, телефон его сканирует и подтверждает вход.
export default function QrLogin({ to }: { to: string }) {
  const { setUser } = useAuth()
  const navigate = useNavigate()
  const [attempt, setAttempt] = useState(0)
  const [svg, setSvg] = useState<string | null>(null)
  const [status, setStatus] = useState<'loading' | 'pending' | 'expired' | 'error'>('loading')
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    let timer: number | undefined

    async function poll(pollToken: string) {
      try {
        const res = await api.qrLoginPoll(pollToken)
        if (res.status === 'approved') {
          setUser(res.user)
          navigate(to, { replace: true })
          return
        }
        if (cancelled) return
        if (res.status === 'expired') {
          setStatus('expired')
          return
        }
        timer = window.setTimeout(() => poll(pollToken), POLL_MS)
      } catch (err) {
        if (cancelled) return
        setStatus('error')
        setError(err instanceof Error ? err.message : 'Не удалось проверить вход')
      }
    }

    setStatus('loading')
    setSvg(null)
    api
      .qrLoginStart()
      .then((start) => {
        if (cancelled) return
        setSvg(start.qr_svg)
        setStatus('pending')
        timer = window.setTimeout(() => poll(start.poll_token), POLL_MS)
      })
      .catch((err) => {
        if (cancelled) return
        setStatus('error')
        setError(err instanceof Error ? err.message : 'Не удалось получить QR-код')
      })

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [attempt, to, setUser, navigate])

  return (
    <div className="access-form" aria-live="polite">
      {status === 'loading' && <p role="status">Готовим QR-код…</p>}
      {status === 'pending' && svg && (
        <figure style={{ margin: 0, textAlign: 'center' }}>
          <img
            alt="QR-код для входа на компьютер"
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
            style={{ width: 220, height: 220, padding: 12, borderRadius: 12, background: '#fff', boxSizing: 'border-box' }}
          />
          <figcaption className="access-switch">
            Откройте камеру телефона, наведите на код и подтвердите вход. Код действует 2 минуты.
          </figcaption>
        </figure>
      )}
      {status === 'expired' && <p className="access-switch">Код истёк.</p>}
      {status === 'error' && <p role="alert" className="access-error">{error}</p>}
      {(status === 'expired' || status === 'error') && (
        <button type="button" className="btn btn-primary access-submit" onClick={() => setAttempt((n) => n + 1)}>
          Получить новый код
        </button>
      )}
    </div>
  )
}
