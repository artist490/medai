import { FormEvent, useEffect, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import * as api from '../api'
import { useAuth } from '../auth'
import { brand } from '../brand'
import { Icon } from '../components/Icon'
import BrandLockup from '../components/BrandLockup'
import type { Branch } from '../types'

type RegisterField = 'first-name' | 'last-name' | 'email' | 'branch' | 'invite'
type RegisterError = { message: string; field?: RegisterField }

export default function Register() {
  const [lastName, setLastName] = useState('')
  const [firstName, setFirstName] = useState('')
  const [middleName, setMiddleName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [branches, setBranches] = useState<Branch[]>([])
  const [branchId, setBranchId] = useState('')
  const [branchesLoading, setBranchesLoading] = useState(true)
  const [branchesError, setBranchesError] = useState('')
  const [branchRequest, setBranchRequest] = useState(0)
  const [error, setError] = useState<RegisterError | null>(null)
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const { user, loading, setUser } = useAuth()

  useEffect(() => {
    let active = true
    api.fetchBranches()
      .then(({ items }) => {
        if (!active) return
        setBranches(items)
        if (!items.length) setBranchesError('Список филиалов пока пуст.')
      })
      .catch(() => {
        if (active) setBranchesError('Не удалось загрузить список филиалов.')
      })
      .finally(() => {
        if (active) setBranchesLoading(false)
      })
    return () => {
      active = false
    }
  }, [branchRequest])

  if (loading) {
    return (
      <main className="access-loading">
        <p role="status">Загрузка…</p>
      </main>
    )
  }
  if (user) return <Navigate to="/" replace />

  function retryBranches() {
    setBranchesLoading(true)
    setBranchesError('')
    setBranchRequest((request) => request + 1)
  }

  function clearFieldError(field: RegisterField) {
    if (error?.field === field) setError(null)
  }

  function fieldError(field: RegisterField) {
    return error?.field === field ? `${field}-error` : undefined
  }

  function renderFieldError(field: RegisterField) {
    return error?.field === field && (
      <p id={`${field}-error`} role="alert" className="access-error">{error.message}</p>
    )
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    if (branchesLoading || branchesError) return
    let missing: (RegisterError & { field: RegisterField }) | undefined
    if (!lastName.trim()) missing = { field: 'last-name', message: 'Укажите фамилию.' }
    else if (!firstName.trim()) missing = { field: 'first-name', message: 'Укажите имя.' }
    else if (!branchId) missing = { field: 'branch', message: 'Выберите филиал клиники.' }
    if (missing) {
      setError(missing)
      const field = e.currentTarget.elements.namedItem(missing.field)
      if (field instanceof HTMLElement) field.focus()
      return
    }
    setBusy(true)
    try {
      const user = await api.register(
        email.trim(), password,
        firstName.trim(), lastName.trim(), middleName.trim(),
        (inviteOpen && inviteCode.trim()) || undefined, Number(branchId), phone.trim() || undefined,
      )
      setUser(user)
      navigate('/')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ошибка регистрации'
      const status = err instanceof Error && 'status' in err ? err.status : undefined
      let field: RegisterField | undefined
      if (status === 409) field = 'email'
      if (status === 422 && message.includes('кода приглашения')) field = 'invite'
      if (status === 422 && message.includes('Код приглашения')) field = 'invite'
      if (status === 422 && message === 'Филиал не найден') field = 'branch'
      if (field === 'invite') setInviteOpen(true)
      setError({ message, field })
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="access-page access-page--register" aria-labelledby="access-title">
      <section className="access-card">
        <BrandLockup />

        <header className="access-heading">
          <h1 id="access-title">Создать аккаунт</h1>
        </header>

        <form onSubmit={submit} className="access-form access-form--register">
          <fieldset className="access-group">
            <legend>Личные данные</legend>
            <div className="access-fields access-fields--paired">
              <div className="access-field">
                <label htmlFor="last-name">Фамилия</label>
                <input
                  id="last-name"
                  name="last-name"
                  className="flip-input"
                  required
                  autoComplete="family-name"
                  aria-invalid={Boolean(fieldError('last-name')) || undefined}
                  aria-describedby={fieldError('last-name')}
                  value={lastName}
                  onChange={(e) => {
                    setLastName(e.target.value)
                    clearFieldError('last-name')
                  }}
                />
                {renderFieldError('last-name')}
              </div>
              <div className="access-field">
                <label htmlFor="first-name">Имя</label>
                <input
                  id="first-name"
                  name="first-name"
                  className="flip-input"
                  required
                  autoComplete="given-name"
                  aria-invalid={Boolean(fieldError('first-name')) || undefined}
                  aria-describedby={fieldError('first-name')}
                  value={firstName}
                  onChange={(e) => {
                    setFirstName(e.target.value)
                    clearFieldError('first-name')
                  }}
                />
                {renderFieldError('first-name')}
              </div>
              <div className="access-field">
                <label htmlFor="middle-name">
                  Отчество <span className="access-optional">(если есть)</span>
                </label>
                <input
                  id="middle-name"
                  name="middle-name"
                  className="flip-input"
                  autoComplete="additional-name"
                  value={middleName}
                  onChange={(e) => setMiddleName(e.target.value)}
                />
              </div>
              <div className="access-field">
                <label htmlFor="phone">
                  Телефон <span className="access-optional">(необязательно)</span>
                </label>
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  className="flip-input"
                  aria-describedby="phone-hint"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <p id="phone-hint" className="access-hint">Чтобы филиал мог с вами связаться.</p>
              </div>
            </div>
          </fieldset>

          <fieldset className="access-group">
            <legend>Данные для входа</legend>
            <div className="access-fields access-fields--paired">
              <div className="access-field">
                <label htmlFor="email">Электронная почта</label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  className="flip-input"
                  aria-invalid={Boolean(fieldError('email')) || undefined}
                  aria-describedby={fieldError('email')}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    clearFieldError('email')
                  }}
                />
                {renderFieldError('email')}
              </div>
              <div className="access-field">
                <label htmlFor="password">Пароль</label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  minLength={12}
                  autoComplete="new-password"
                  className="flip-input"
                  aria-describedby="password-hint"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <p id="password-hint" className="access-hint">Минимум 12 символов.</p>
              </div>
            </div>
          </fieldset>

          <fieldset className="access-group">
            <legend>Филиал</legend>
            <div className="access-fields">
              <div className="access-field">
                <label htmlFor="branch">Город филиала</label>
                <select
                  id="branch"
                  name="branch"
                  required
                  disabled={branchesLoading || Boolean(branchesError)}
                  className="flip-input"
                  aria-invalid={Boolean(fieldError('branch')) || undefined}
                  aria-describedby={['branch-hint', branchesError && 'branch-load-error', fieldError('branch')].filter(Boolean).join(' ')}
                  value={branchId}
                  onChange={(e) => {
                    setBranchId(e.target.value)
                    clearFieldError('branch')
                  }}
                >
                  <option value="">
                    {branchesLoading ? 'Загружаем…' : branchesError ? 'Список недоступен' : 'Выберите город'}
                  </option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.city}</option>
                  ))}
                </select>
                <p id="branch-hint" className="access-hint">
                  Выберите филиал, в котором обслуживаетесь. В кабинете появятся его контакты для записи на приём.
                </p>
                {branchesLoading && (
                  <p role="status" className="access-hint">Загружаем список филиалов…</p>
                )}
                {branchesError && (
                  <div className="access-retry">
                    <p id="branch-load-error" role="alert" className="access-error">{branchesError}</p>
                    <button type="button" className="btn btn-ghost" onClick={retryBranches}>Повторить</button>
                  </div>
                )}
                {renderFieldError('branch')}
              </div>
            </div>
          </fieldset>

          <div className="access-disclosure">
            <button
              type="button"
              className="access-disclosure-toggle"
              aria-expanded={inviteOpen}
              aria-controls="employee-code"
              onClick={() => {
                setInviteOpen(!inviteOpen)
                if (inviteOpen) clearFieldError('invite')
              }}
            >
              <Icon name="chevron" size={16} />
              У меня есть код сотрудника
            </button>
            <div id="employee-code" hidden={!inviteOpen}>
              <div className="access-field">
                <label htmlFor="invite">Код приглашения</label>
                <input
                  id="invite"
                  name="invite-code"
                  className="flip-input"
                  disabled={!inviteOpen}
                  aria-invalid={Boolean(fieldError('invite')) || undefined}
                  aria-describedby={fieldError('invite') ? 'invite-hint invite-error' : 'invite-hint'}
                  value={inviteCode}
                  onChange={(e) => {
                    setInviteCode(e.target.value)
                    clearFieldError('invite')
                  }}
                />
                <p id="invite-hint" className="access-hint">
                  Клиника выдаёт этот код для регистрации кабинета врача.
                </p>
                {renderFieldError('invite')}
              </div>
            </div>
          </div>

          {error && !error.field && <p role="alert" className="access-error">{error.message}</p>}

          <button
            type="submit"
            className="btn btn-primary access-submit"
            disabled={busy || branchesLoading || Boolean(branchesError)}
          >
            {busy ? 'Создаём…' : 'Создать аккаунт'}
          </button>
        </form>

        <p className="access-switch">
          Уже есть аккаунт? <Link to="/login">Войти</Link>
        </p>

        <footer className="access-footer">
          <p>
            Телефон клиники{' '}
            <a href={`tel:${brand.phone.replace(/[^0-9+]/g, '')}`}>{brand.phone}</a>
          </p>
        </footer>
      </section>
    </main>
  )
}
