import { FormEvent, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import * as api from '../api'
import { useAuth } from '../auth'
import { brand } from '../brand'
import BrandLockup from '../components/BrandLockup'
import QrLogin from '../components/QrLogin'

// После входа возвращаем на экран подтверждения QR (RequireAuth передаёт from); иначе на главную.
function returnPathFrom(state: unknown): string {
  const from = (state as { from?: { pathname?: string; search?: string } } | null)?.from
  if (from?.pathname === '/qr-approve') return `${from.pathname}${from.search ?? ''}`
  return '/'
}

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<{ message: string; credentials: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [qrMode, setQrMode] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()
  const returnTo = returnPathFrom(location.state)
  const { user, loading, setUser } = useAuth()

  if (loading) {
    return (
      <main className="access-loading">
        <p role="status">Загрузка…</p>
      </main>
    )
  }
  if (user) return <Navigate to={returnTo} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const user = await api.login(email.trim(), password)
      setUser(user)
      navigate(returnTo)
    } catch (err) {
      setError({
        message: err instanceof Error ? err.message : 'Ошибка входа',
        credentials: err instanceof Error && 'status' in err && err.status === 401,
      })
    } finally {
      setBusy(false)
    }
  }

  function clearCredentialError() {
    if (error?.credentials) setError(null)
  }

  return (
    <main className="access-page access-page--login" aria-labelledby="access-title">
      <div className="access-layout">
        <section className="access-card">
          <BrandLockup />

          <header className="access-heading">
            <h1 id="access-title">Вход в личный кабинет</h1>
            <p>Дневник показателей и медкарта клиники.</p>
          </header>

          {qrMode ? (
            <QrLogin to={returnTo} />
          ) : (
          <form onSubmit={submit} className="access-form">
            <div className="access-field">
              <label htmlFor="email">Электронная почта</label>
              <input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="username"
                className="flip-input"
                aria-invalid={error?.credentials || undefined}
                aria-describedby={error?.credentials ? 'login-error' : undefined}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value)
                  clearCredentialError()
                }}
              />
            </div>

            <div className="access-field">
              <label htmlFor="password">Пароль</label>
              <input
                id="password"
                name="password"
                type="password"
                required
                autoComplete="current-password"
                className="flip-input"
                aria-invalid={error?.credentials || undefined}
                aria-describedby={error?.credentials ? 'login-error' : undefined}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  clearCredentialError()
                }}
              />
              {error && <p id="login-error" role="alert" className="access-error">{error.message}</p>}
            </div>

            <button type="submit" className="btn btn-primary access-submit" disabled={busy}>
              {busy ? 'Входим…' : 'Войти'}
            </button>
            <button type="button" className="btn access-submit" onClick={() => setQrMode(true)}>
              Войти по QR-коду с телефона
            </button>
          </form>
          )}

          {qrMode && (
            <button type="button" className="btn access-submit" onClick={() => setQrMode(false)}>
              Войти по паролю
            </button>
          )}

          <p className="access-switch">
            Нет аккаунта? <Link to="/register">Зарегистрироваться</Link>
          </p>

          <footer className="access-footer">
            <p>
              Телефон клиники{' '}
              <a href={`tel:${brand.phone.replace(/[^0-9+]/g, '')}`}>{brand.phone}</a>
            </p>
            <p>Сервис не заменяет консультацию врача.</p>
          </footer>
        </section>
      </div>
    </main>
  )
}
