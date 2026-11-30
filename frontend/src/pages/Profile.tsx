import { FormEvent, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import * as api from '../api'
import BranchMap from '../components/BranchMap'
import type { Branch, User } from '../types'
import '../styles/clinic-workspaces.css'

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '··'
  return parts.slice(0, 2).map((p) => p[0]!.toUpperCase()).join('')
}

// Секция «Безопасность» (Г3): смена пароля и email с подтверждением текущим
// паролем. Сервер отзывает прочие сессии после смены пароля.
function SecuritySection({ user, onEmailChanged }: {
  user: User
  onEmailChanged: (user: User) => void
}) {
  const [curPassword, setCurPassword] = useState('')
  const [emailPassword, setEmailPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [pwMsg, setPwMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [emMsg, setEmMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [pwBusy, setPwBusy] = useState(false)
  const [emBusy, setEmBusy] = useState(false)

  async function submitPassword(e: FormEvent) {
    e.preventDefault()
    if (newPassword !== repeat) {
      setPwMsg({ kind: 'err', text: 'Пароли не совпадают' })
      return
    }
    setPwBusy(true)
    setPwMsg(null)
    try {
      await api.changePassword(curPassword, newPassword)
      setPwMsg({ kind: 'ok', text: 'Пароль изменён. Другие сессии завершены.' })
      setCurPassword(''); setNewPassword(''); setRepeat('')
    } catch (err) {
      setPwMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось сменить пароль' })
    } finally {
      setPwBusy(false)
    }
  }

  async function submitEmail(e: FormEvent) {
    e.preventDefault()
    setEmBusy(true)
    setEmMsg(null)
    try {
      const updated = await api.changeEmail(emailPassword, newEmail.trim())
      onEmailChanged(updated)
      setEmMsg({ kind: 'ok', text: 'Email обновлён' })
      setNewEmail('')
      setEmailPassword('')
    } catch (err) {
      setEmMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось сменить email' })
    } finally {
      setEmBusy(false)
    }
  }

  return (
    <section className="panel">
      <div className="flex items-baseline justify-between gap-3 mb-1">
        <h2 className="clinic-section-title">Безопасность</h2>
      </div>

      <form onSubmit={submitPassword} className="flex flex-col gap-3 mt-4 max-w-md">
        <div className="text-[13px] font-medium text-ink">Пароль</div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="flip-label" htmlFor="sec-cur">Текущий пароль</label>
            <input id="sec-cur" className="flip-input" type="password" autoComplete="current-password"
                   required value={curPassword} onChange={(e) => setCurPassword(e.target.value)} />
          </div>
          <div>
            <label className="flip-label" htmlFor="sec-new">Новый пароль</label>
            <input id="sec-new" className="flip-input" type="password" autoComplete="new-password"
                   required minLength={12} placeholder="Не короче 12 символов"
                   value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </div>
        </div>
        <div className="max-w-[240px]">
          <label className="flip-label" htmlFor="sec-repeat">Повторите новый</label>
          <input id="sec-repeat" className="flip-input" type="password" autoComplete="new-password"
                 required value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </div>
        {pwMsg && (
          <div className={`text-[12.5px] ${pwMsg.kind === 'ok' ? 'text-teal-dark' : 'text-coral-dark'}`}>
            {pwMsg.text}
          </div>
        )}
        <button className="btn btn-ghost w-fit" disabled={pwBusy}>
          {pwBusy ? 'Сохраняем…' : 'Сменить пароль'}
        </button>
      </form>

      <form onSubmit={submitEmail} className="flex flex-col gap-3 mt-6 pt-6 border-t border-line max-w-md">
        <div className="text-[13px] font-medium text-ink">Email</div>
        <p className="clinic-meta [overflow-wrap:anywhere]">Сейчас: {user.email}</p>
        <div>
          <label className="flip-label" htmlFor="sec-email-password">Текущий пароль</label>
          <input id="sec-email-password" className="flip-input" type="password" autoComplete="current-password"
                 required value={emailPassword} onChange={(e) => setEmailPassword(e.target.value)} />
        </div>
        <div>
          <label className="flip-label" htmlFor="sec-email">Новый email</label>
          <input id="sec-email" className="flip-input" type="email" autoComplete="email" required
                 placeholder="you@example.com" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
        </div>
        {emMsg && (
          <div className={`text-[12.5px] ${emMsg.kind === 'ok' ? 'text-teal-dark' : 'text-coral-dark'}`}>
            {emMsg.text}
          </div>
        )}
        <button className="btn btn-ghost w-fit" disabled={emBusy || !newEmail.trim()}>
          {emBusy ? 'Сохраняем…' : 'Сменить email'}
        </button>
        <p className="flip-hint">Восстановление доступа по почте пока не подключено —
          запомните новый email. Потеряли доступ: обратитесь в клинику.</p>
      </form>
    </section>
  )
}

// Координаты филиалов — по фактическим адресам клиник (geocoded 2026-11-15)
const CITY_COORDS: Record<string, [number, number]> = {
  'Белая Калитва': [48.1707, 40.7903],   // ул. Заводская, 8А
  'Белгород': [50.6036, 36.5918],        // ул. Попова, 56Б
  'Брянск': [53.2427, 34.3413],          // ул. Красноармейская, 91
  'Бутурлиновка': [50.8164, 40.6030],    // ул. Дорожная, 69
  'Воронеж': [51.6863, 39.2677],         // Ленинский пр-т, 156
  'Вязьма': [55.2152, 34.3032],          // ул. Ленина, 57
  'Калининград': [54.7249, 20.5428],     // ул. Куйбышева, 78
  'Калуга': [54.5240, 36.2718],          // ул. Карла Либкнехта, 18
  'Каменск-Шахтинский': [48.3198, 40.2594], // ул. Степинь, 2А
  'Клинцы': [52.7546, 32.2339],          // ул. Пушкина, 22
  'Михайловка': [50.0797, 43.2342],      // центр города
  'Россошь': [50.1963, 39.5793],         // пр-т Труда, 1Г
  'Сочи': [43.5991, 39.7402],            // ул. Дагомысская, 47
  'Таганрог': [47.2536, 38.9188],        // ул. Дзержинского, 156
  'Тамбов': [52.7299, 41.4423],          // ул. Базарная, 130
}

// Адреса филиалов для списка (Михайловка — адрес не опубликован)
const CITY_ADDR: Record<string, string> = {
  'Белая Калитва': 'ул. Заводская, 8А',
  'Белгород': 'ул. Попова, 56Б',
  'Брянск': 'ул. Красноармейская, 91',
  'Бутурлиновка': 'ул. Дорожная, 69',
  'Воронеж': 'Ленинский пр-т, 156',
  'Вязьма': 'ул. Ленина, 57',
  'Калининград': 'ул. Куйбышева, 78',
  'Калуга': 'ул. Карла Либкнехта, 18',
  'Каменск-Шахтинский': 'ул. Степинь, 2А',
  'Клинцы': 'ул. Пушкина, 22',
  'Россошь': 'пр-т Труда, 1Г',
  'Сочи': 'ул. Дагомысская, 47',
  'Таганрог': 'ул. Дзержинского, 156',
  'Тамбов': 'ул. Базарная, 130',
}

// Slug города = папка тайлов (генерируются tools/make_tiles.py)
const CITY_SLUG: Record<string, string> = {
  'Белая Калитва': 'belaya-kalitva',
  'Белгород': 'belgorod',
  'Брянск': 'bryansk',
  'Бутурлиновка': 'buturlinovka',
  'Воронеж': 'voronezh',
  'Вязьма': 'vyazma',
  'Калининград': 'kaliningrad',
  'Калуга': 'kaluga',
  'Каменск-Шахтинский': 'kamensk-shakhtinsky',
  'Клинцы': 'klintsy',
  'Михайловка': 'mihaylovka',
  'Россошь': 'rossosh',
  'Сочи': 'sochi',
  'Таганрог': 'taganrog',
  'Тамбов': 'tambov',
}

export default function Profile() {
  const { user, setUser, logout } = useAuth()
  const navigate = useNavigate()
  const [lastName, setLastName] = useState(user?.last_name ?? '')
  const [firstName, setFirstName] = useState(user?.first_name ?? '')
  const [middleName, setMiddleName] = useState(user?.middle_name ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [sex, setSex] = useState<'male' | 'female' | ''>(user?.sex ?? '')
  const [age, setAge] = useState(user?.age ?? 0)
  const [height, setHeight] = useState(user?.height_cm ?? 0)
  const [branches, setBranches] = useState<Branch[]>([])
  const [branchId, setBranchId] = useState(user?.branch?.id ? String(user.branch.id) : '')
  const [currentPassword, setCurrentPassword] = useState('')
  const [branchBusy, setBranchBusy] = useState(false)
  const [branchMessage, setBranchMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [branchLoad, setBranchLoad] = useState<'loading' | 'ready' | 'error'>('loading')
  const [lastWeight, setLastWeight] = useState<number | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function loadBranches() {
    setBranchLoad('loading')
    api.fetchBranches()
      .then((d) => { setBranches(d.items); setBranchLoad('ready') })
      .catch(() => setBranchLoad('error'))
  }

  useEffect(() => {
    loadBranches()
    // вес для ИМТ — из последнего замера (в профиле он не хранится)
    api.listMeasurements(1)
      .then((d) => setLastWeight(d.items[0]?.weight_kg ?? null))
      .catch(() => {})
  }, [])

  const branchCity = branches.find((b) => String(b.id) === branchId)?.city ?? user?.branch?.city
  const switchingBranch = user?.role === 'patient' && branchId !== '' && Number(branchId) !== user.branch?.id
  const displayName = user?.name || user?.email || ''
  const bmi = lastWeight && height >= 50 && height <= 250 ? lastWeight / (height / 100) ** 2 : null
  const bmiRef = age >= 65 ? { min: 22, max: 28, label: '22–27,9' } : { min: 18.5, max: 25, label: '18,5–24,9' }

  async function handleLogout() {
    if (!window.confirm('Выйти из аккаунта?')) return
    await logout()
    navigate('/login')
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || branchBusy) return
    setBusy(true)
    setError('')
    setSaved(false)
    try {
      const updated = await api.updateProfile({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        middle_name: middleName.trim(),
        phone: phone.trim(),
        age: age > 0 ? age : null,
        sex: sex || null,
        height_cm: height > 0 ? height : null,
      })
      setUser(updated)
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить')
    } finally {
      setBusy(false)
    }
  }

  async function submitBranch(e: FormEvent) {
    e.preventDefault()
    if (!switchingBranch || !currentPassword || branchBusy || busy) return
    setBranchBusy(true)
    setBranchMessage(null)
    try {
      setUser(await api.changeBranch(Number(branchId), currentPassword))
      setCurrentPassword('')
      setBranchMessage({ kind: 'ok', text: 'Филиал изменён.' })
    } catch (err) {
      setBranchMessage({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось сменить филиал' })
    } finally {
      setBranchBusy(false)
    }
  }

  return (
    <div className="clinic-workspace flex flex-col gap-6 pb-2 max-w-5xl">
      <header className="pb-6 border-b border-line">
        <h1 className="page-title">Профиль</h1>
        <p className="text-[15px] text-ink-soft mt-2">Личные данные, филиал и настройки входа.</p>
      </header>

      {/* Идентичность: строка, а не цветная панель */}
      <section className="flex flex-wrap items-center gap-x-8 gap-y-4 pb-5 border-b border-line">
        <div className="flex items-center gap-3 min-w-0">
          <span
            className="w-11 h-11 rounded-full grid place-items-center text-[13px] font-bold shrink-0"
            style={{ background: 'var(--color-teal-bg)', color: 'var(--color-teal-deep)' }}
            aria-hidden
          >
            {initials(displayName || user?.email || '')}
          </span>
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium text-ink [overflow-wrap:anywhere]">{displayName || user?.email}</div>
            <div className="text-[12px] text-ink-soft [overflow-wrap:anywhere]">{user?.name ? user.email : ''}</div>
          </div>
        </div>

      </section>

      <form className="panel flex flex-col gap-5" onSubmit={submit} onChange={() => setSaved(false)}>
        <h2 className="clinic-section-title">Личные данные</h2>
        <div className="grid gap-6 lg:grid-cols-2 items-start">
          <div className="flex flex-col gap-5">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="flip-label" htmlFor="p-last-name">Фамилия</label>
                <input
                  id="p-last-name"
                  className="flip-input"
                  autoComplete="family-name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                />
              </div>
              <div>
                <label className="flip-label" htmlFor="p-first-name">Имя</label>
                <input
                  id="p-first-name"
                  className="flip-input"
                  autoComplete="given-name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="flip-label" htmlFor="p-middle-name">
                Отчество <span className="text-ink-soft font-normal">(если есть)</span>
              </label>
              <input
                id="p-middle-name"
                className="flip-input"
                autoComplete="additional-name"
                value={middleName}
                onChange={(e) => setMiddleName(e.target.value)}
              />
            </div>

            <div>
              <label className="flip-label" htmlFor="p-phone">Контактный телефон</label>
              <input
                id="p-phone"
                className="flip-input"
                type="tel"
                autoComplete="tel"
                placeholder="+7 (___) ___-__-__"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              <p className="flip-hint">Контакт для связи с клиникой по результатам.</p>
            </div>

            <div>
              <label className="flip-label" htmlFor="p-sex">Пол</label>
              <select id="p-sex" className="flip-input" value={sex}
                      onChange={(e) => setSex(e.target.value as typeof sex)}>
                <option value="">Не указан</option>
                <option value="male">Мужской</option>
                <option value="female">Женский</option>
              </select>
            </div>
          </div>
          <div className="flex flex-col gap-5">
            <div>
              <label className="flip-label" htmlFor="p-age">Возраст, лет</label>
              <input id="p-age" type="number" min={1} max={120} className="flip-input max-w-[10rem]"
                     aria-describedby="p-age-help" value={age || ''} onChange={(e) => setAge(Number(e.target.value))} />
              <p id="p-age-help" className="clinic-meta mt-1.5">Возраст влияет на референсы пульса и ИМТ при оценке замеров.</p>
            </div>
            <div>
              <label className="flip-label" htmlFor="p-height">Рост, см</label>
              <input id="p-height" type="number" min={50} max={250} step="any" className="flip-input max-w-[10rem]"
                     aria-describedby="p-height-help" value={height || ''} onChange={(e) => setHeight(Number(e.target.value))} />
              <p id="p-height-help" className="clinic-meta mt-1.5">Рост и вес из последнего замера нужны для расчёта ИМТ.</p>
            </div>
            <div className="border-t border-line pt-4">
              <h3 className="text-[15px] font-medium">Индекс массы тела</h3>
              {bmi !== null ? (
                <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <strong className="text-2xl tabular-nums text-ink">{bmi.toFixed(1).replace('.', ',')}</strong>
                  <span className="clinic-meta">кг/м² · вес {lastWeight} кг</span>
                  {age >= 18 && <p className="clinic-meta w-full">
                    {bmi < bmiRef.min ? 'Ниже референса' : bmi >= bmiRef.max ? 'Выше референса' : 'В пределах референса'} · {bmiRef.label} кг/м²
                  </p>}
                </div>
              ) : (
                <p className="clinic-meta mt-2">Укажите рост и добавьте вес в новый замер, если в последнем замере его нет.</p>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <button className="btn btn-primary" disabled={busy || branchBusy}>
            {busy ? 'Сохраняем…' : 'Сохранить профиль'}
          </button>
          {error && <p role="alert" className="text-sm text-coral-dark">{error}</p>}
          {saved && <p role="status" className="text-sm text-teal-dark">Профиль обновлён</p>}
        </div>
      </form>

      <section className="panel">
        <h2 className="clinic-section-title">Филиал</h2>
        <p className="clinic-meta mt-2 mb-4">Текущий филиал: {user?.branch?.city ?? 'не указан'}</p>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] items-stretch">
          <div className="relative rounded-md overflow-hidden border border-line z-0">
            {branchCity && CITY_COORDS[branchCity] && CITY_SLUG[branchCity] ? (
              <BranchMap slug={CITY_SLUG[branchCity]} lat={CITY_COORDS[branchCity][0]}
                         lon={CITY_COORDS[branchCity][1]} city={branchCity} />
            ) : (
              <div className="h-[260px] lg:h-[340px] grid place-items-center bg-[#e9eef2]">
                <p className="text-[13px] text-ink-soft px-6 text-center">
                  Выберите филиал — покажем его на карте
                </p>
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            {branchLoad === 'loading' && <p role="status" className="clinic-meta">Загружаем филиалы…</p>}
            {branchLoad === 'error' && (
              <div>
                <p role="alert" className="text-sm text-coral-dark">Не удалось загрузить филиалы.</p>
                <button type="button" className="btn btn-ghost mt-2" onClick={loadBranches}>Повторить</button>
              </div>
            )}
            {branchLoad === 'ready' && branches.length === 0 && <p className="clinic-meta">Нет доступных филиалов.</p>}
            {branches.length > 0 && (
              <div>
                <label htmlFor="branch-preview" className="flip-label">Филиал на карте</label>
                <select id="branch-preview" className="flip-input" value={branchId} disabled={branchBusy}
                        onChange={(e) => { setBranchId(e.target.value); setBranchMessage(null); setCurrentPassword('') }}>
                  {!branches.some((branch) => String(branch.id) === branchId) && <option value="">Выберите филиал</option>}
                  {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.city}</option>)}
                </select>
              </div>
            )}
            {branchCity && (
              <div className="clinic-meta">
                <p>{CITY_ADDR[branchCity] ?? 'Адрес не указан'}</p>
                {CITY_COORDS[branchCity] && CITY_ADDR[branchCity] && (
                  <a href={`https://yandex.ru/maps/?rtext=~${CITY_COORDS[branchCity].join(',')}`}
                     target="_blank" rel="noopener noreferrer" className="quiet-link mt-1">
                    Построить маршрут в Яндекс Картах
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        {switchingBranch && (
          <form className="mt-5 border-t border-line pt-4 max-w-xl flex flex-col gap-3" onSubmit={submitBranch}>
            <h3 className="text-[15px] font-medium">Смена филиала</h3>
            <p className="clinic-meta" id="branch-help">
              Запланированные приёмы будут закреплены за новым филиалом. Даты приёмов сохранятся.
              Врачам прежнего филиала карточка пациента больше не будет доступна через кабинет врача.
            </p>
            <div>
              <label className="flip-label" htmlFor="branch-password">Текущий пароль</label>
              <input id="branch-password" className="flip-input max-w-xs" type="password" autoComplete="current-password"
                     required maxLength={128} aria-describedby="branch-help" value={currentPassword}
                     onChange={(e) => setCurrentPassword(e.target.value)} />
            </div>
            <button className="btn btn-ghost w-fit" disabled={branchBusy || busy || !currentPassword}>
              {branchBusy ? 'Меняем филиал…' : `Сменить филиал на «${branchCity}»`}
            </button>
          </form>
        )}
        {branchMessage && (
          <p role={branchMessage.kind === 'err' ? 'alert' : 'status'} className={`mt-3 text-sm ${branchMessage.kind === 'err' ? 'text-coral-dark' : 'text-teal-dark'}`}>
            {branchMessage.text}
          </p>
        )}
        {user?.role === 'doctor' && <p className="clinic-meta mt-4">Филиал врача меняет администратор клиники.</p>}
      </section>

      {/* Безопасность (Г3): пароль и email */}
      {user && <SecuritySection user={user} onEmailChanged={setUser} />}

      <button className="btn btn-ghost w-fit" onClick={handleLogout}>
        Выйти из аккаунта
      </button>
    </div>
  )
}
