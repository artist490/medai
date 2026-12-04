import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import * as api from '../api'
import { useAuth } from '../auth'
import BrandLockup from '../components/BrandLockup'
import type { QrLoginInfo } from '../api'

const NO_CODE = 'В ссылке нет кода. Отсканируйте QR-код на компьютере ещё раз'

// Экран на телефоне: подтверждение входа на компьютер по QR.
export default function QrApprove() {
  const [params] = useSearchParams()
  const code = params.get('code') ?? ''
  const { user } = useAuth()
  const navigate = useNavigate()
  const [info, setInfo] = useState<QrLoginInfo | null>(null)
  const [error, setError] = useState(code ? '' : NO_CODE)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (!code) return
    let cancelled = false
    api
      .qrLoginInfo(code)
      .then((data) => !cancelled && setInfo(data))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : 'Код не найден'))
    return () => {
      cancelled = true
    }
  }, [code])

  async function approve() {
    setError('')
    setBusy(true)
    try {
      await api.qrLoginApprove(code)
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось подтвердить вход')
    } finally {
      setBusy(false)
    }
  }

  const time = info
    ? new Date(info.created_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    : ''

  return (
    <main className="access-page access-page--login" aria-labelledby="qr-approve-title">
      <div className="access-layout">
        <section className="access-card">
          <BrandLockup />

          <header className="access-heading">
            <h1 id="qr-approve-title">Вход на компьютер</h1>
            {user && <p>Аккаунт: {user.name}</p>}
          </header>

          {done ? (
            <p role="status">Вход подтверждён. Компьютер войдёт в течение нескольких секунд.</p>
          ) : info ? (
            <div className="access-form">
              <p>
                Устройство: <strong>{info.device}</strong>
                <br />
                IP-адрес: {info.ip}, запрос в {time}
              </p>
              <p className="access-switch">
                Подтверждайте, только если вход открыли вы сами. Иначе нажмите «Отмена».
              </p>
              <button type="button" className="btn btn-primary access-submit" onClick={approve} disabled={busy}>
                {busy ? 'Подтверждаем…' : 'Подтвердить вход'}
              </button>
              <button type="button" className="btn access-submit" onClick={() => navigate('/')} disabled={busy}>
                Отмена
              </button>
            </div>
          ) : (
            !error && <p role="status">Проверяем код…</p>
          )}

          {error && <p role="alert" className="access-error">{error}</p>}

          {done && (
            <p className="access-switch">
              <Link to="/">Вернуться в кабинет</Link>
            </p>
          )}

          <footer className="access-footer">
            <p>Сервис не заменяет консультацию врача.</p>
          </footer>
        </section>
      </div>
    </main>
  )
}
