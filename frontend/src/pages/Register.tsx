import { FormEvent, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import * as api from '../api'
import { useAuth } from '../auth'
import { brand } from '../brand'
import { Icon } from '../components/Icon'
import BrandLockup from '../components/BrandLockup'
import type { Branch } from '../types'

type RegisterField = 'first-name' | 'last-name' | 'email' | 'password' | 'branch' | 'invite'
type RegisterError = { message: string; field?: RegisterField }

const PASSWORD_MIN = 12
const STEPS = [
  { title: 'Как к вам обращаться', label: 'Имя' },
  { title: 'Данные для входа', label: 'Вход' },
  { title: 'Ваш филиал', label: 'Филиал' },
  { title: 'Проверьте данные', label: 'Готово' },
] as const
const LAST_STEP = STEPS.length - 1
const FIELD_STEP: Record<RegisterField, number> = {
  'last-name': 0,
  'first-name': 0,
  email: 1,
  password: 1,
  branch: 2,
  invite: 2,
}

export default function Register() {
  const [step, setStep] = useState(0)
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
  const stepRef = useRef<HTMLFieldSetElement>(null)
  const stepMounted = useRef(false)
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

  // Фокус на первое поле нового шага (первый рендер не трогаем).
  useEffect(() => {
    if (!stepMounted.current) {
      stepMounted.current = true
      return
    }
    stepRef.current?.querySelector<HTMLElement>('input, select')?.focus()
  }, [step])

  // Фокус на поле с ошибкой, включая поля другого шага после ответа сервера.
  useEffect(() => {
    if (error?.field) document.getElementById(error.field)?.focus()
  }, [error])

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

  function goTo(target: number) {
    setError(null)
    setStep(target)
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

  function stepError(index: number): RegisterError | undefined {
    if (index === 0) {
      if (!lastName.trim()) return { field: 'last-name', message: 'Укажите фамилию.' }
      if (!firstName.trim()) return { field: 'first-name', message: 'Укажите имя.' }
    }
    if (index === 1) {
      if (!email.trim()) return { field: 'email', message: 'Укажите электронную почту.' }
      if (password.length < PASSWORD_MIN) {
        return { field: 'password', message: `Пароль — не меньше ${PASSWORD_MIN} символов.` }
      }
    }
    if (index === 2 && !branchId) return { field: 'branch', message: 'Выберите филиал клиники.' }
    return undefined
  }

  function firstInvalidStep(): { step: number; error: RegisterError } | undefined {
    for (let index = 0; index < LAST_STEP; index += 1) {
      const found = stepError(index)
      if (found) return { step: index, error: found }
    }
    return undefined
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setError(null)
    if (step < LAST_STEP) {
      if (branchesLoading || branchesError) return
      const found = stepError(step)
      if (found) {
        setError(found)
        return
      }
      setStep(step + 1)
      return
    }
    if (branchesLoading || branchesError) return
    const invalid = firstInvalidStep()
    if (invalid) {
      setStep(invalid.step)
      setError(invalid.error)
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
      if (field) setStep(FIELD_STEP[field])
      setError({ message, field })
    } finally {
      setBusy(false)
    }
  }

  const branchName = branches.find((b) => String(b.id) === branchId)?.city ?? '—'
  const fullName = [lastName, firstName, middleName].map((part) => part.trim()).filter(Boolean).join(' ')
  const passwordReady = password.length >= PASSWORD_MIN
  const branchBlocked = branchesLoading || Boolean(branchesError)

  return (
    <main className="access-page access-page--register" aria-labelledby="access-title">
      <section className="access-card">
        <BrandLockup />

        <header className="access-heading">
          <h1 id="access-title">Создать аккаунт</h1>
        </header>

        <ol className="access-steps" aria-label="Шаги регистрации">
          {STEPS.map((item, index) => {
            const state = index < step ? 'done' : index === step ? 'current' : 'todo'
            return (
              <li key={item.label} className="access-step-item" data-state={state} aria-current={index === step ? 'step' : undefined}>
                <button
                  type="button"
                  className="access-step-dot"
                  disabled={index > step}
                  onClick={() => goTo(index)}
                  aria-label={`Шаг ${index + 1}: ${item.label}`}
                >
                  {index < step ? <Icon name="check" size={14} /> : index + 1}
                </button>
                <span className="access-step-label">{item.label}</span>
              </li>
            )
          })}
        </ol>

        <form onSubmit={submit} className="access-form access-form--register">
          <fieldset ref={stepRef} key={step} className="access-step">
            <legend className="access-step-title">{STEPS[step].title}</legend>

            {step === 0 && (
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
            )}

            {step === 1 && (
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
                    minLength={PASSWORD_MIN}
                    autoComplete="new-password"
                    className="flip-input"
                    aria-invalid={Boolean(fieldError('password')) || undefined}
                    aria-describedby={['password-hint', fieldError('password')].filter(Boolean).join(' ')}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value)
                      clearFieldError('password')
                    }}
                  />
                  <p
                    id="password-hint"
                    aria-live="polite"
                    className={passwordReady ? 'access-hint access-hint--ok' : 'access-hint'}
                  >
                    {passwordReady
                      ? 'Пароль подходит.'
                      : `Ещё ${PASSWORD_MIN - password.length} симв. — минимум ${PASSWORD_MIN}.`}
                  </p>
                  {renderFieldError('password')}
                </div>
              </div>
            )}

            {step === 2 && (
              <>
                <div className="access-fields">
                  <div className="access-field">
                    <label htmlFor="branch">Город филиала</label>
                    <select
                      id="branch"
                      name="branch"
                      required
                      disabled={branchBlocked}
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
              </>
            )}

            {step === 3 && (
              <div className="access-summary">
                <SummaryRow label="Имя" value={fullName || '—'} onEdit={() => goTo(0)} />
                <SummaryRow label="Телефон" value={phone.trim() || 'Не указан'} onEdit={() => goTo(0)} />
                <SummaryRow label="Почта" value={email.trim() || '—'} onEdit={() => goTo(1)} />
                <SummaryRow label="Пароль" value={'•'.repeat(password.length)} onEdit={() => goTo(1)} />
                <SummaryRow label="Филиал" value={branchName} onEdit={() => goTo(2)} />
                {inviteOpen && inviteCode.trim() && (
                  <SummaryRow label="Код сотрудника" value="Указан" onEdit={() => goTo(2)} />
                )}
                <p className="access-hint">После регистрации откроется ваш кабинет.</p>
              </div>
            )}
          </fieldset>

          {error && !error.field && <p role="alert" className="access-error">{error.message}</p>}

          <div className="access-nav">
            {step > 0 ? (
              <button type="button" className="btn btn-ghost" onClick={() => goTo(step - 1)} disabled={busy}>
                Назад
              </button>
            ) : (
              <span />
            )}
            {step < LAST_STEP ? (
              <button type="submit" className="btn btn-primary" disabled={step === 2 && branchBlocked}>
                Далее
              </button>
            ) : (
              <button type="submit" className="btn btn-primary" disabled={busy || branchBlocked}>
                {busy ? 'Создаём…' : 'Создать аккаунт'}
              </button>
            )}
          </div>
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

function SummaryRow({ label, value, onEdit }: { label: string; value: string; onEdit: () => void }) {
  return (
    <div className="access-summary-row">
      <span className="access-summary-key">{label}</span>
      <span className="access-summary-value">{value}</span>
      <button type="button" className="access-edit" onClick={onEdit} aria-label={`Изменить: ${label}`}>
        Изменить
      </button>
    </div>
  )
}
