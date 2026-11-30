// Каркас приложения: тонкая приборная полоса сверху (десктоп) и нижний бар
// (телефон). Постоянного рейла нет — контент занимает всю ширину, навигация
// это подписи-маркировки, а не колонка меню.
import { FormEvent, useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useFlowIndicatorStyle, useFlowRect } from './useFlowRect'
import * as api from '../api'
import { useAuth } from '../auth'
import { brand } from '../brand'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import type { NotificationItem } from '../types'
import AvatarDoctor from './AvatarDoctor'
import AvatarPatient from './AvatarPatient'

type NavItem = { to: string; label: string; icon: IconName }

// Иконка элемента колокольчика по типу уведомления (Б2)
const NOTIF_ICON: Record<NotificationItem['type'], IconName> = {
  note: 'doc',
  visit_done: 'check',
  visit_tomorrow: 'calendar',
  signal: 'alarm',
}

const patientNav: NavItem[] = [
  { to: '/', label: 'Обзор', icon: 'home' },
  { to: '/medcard', label: 'Медкарта', icon: 'care' },
  { to: '/chat', label: 'Ассистент', icon: 'sparkle' },
  { to: '/profile', label: 'Профиль', icon: 'profile' },
]

const doctorNav: NavItem[] = [
  { to: '/patients', label: 'Пациенты', icon: 'stethoscope' },
  { to: '/analytics', label: 'Аналитика', icon: 'chart' },
  { to: '/chat', label: 'Ассистент', icon: 'sparkle' },
  { to: '/profile', label: 'Профиль', icon: 'profile' },
]

function BrandMark() {
  return <span className="brand-mark" aria-hidden />
}

// Пункт нижней панели: подложка — общий перетекающий индикатор
function BarLink({ to, label, icon, end }: {
  to: string; label: string; icon: IconName; end?: boolean
}) {
  return (
    <NavLink
      to={to}
      end={end}
      aria-label={label}
      className={({ isActive }) =>
        `bar-link flex flex-col items-center justify-center gap-1 h-full w-full transition-quick text-[10px] font-medium tracking-[0.06em] uppercase ${
          isActive ? 'active text-ink' : 'text-ink-soft'
        }`
      }
    >
      <Icon name={icon} size={19} />
      <span className="whitespace-nowrap">{label}</span>
    </NavLink>
  )
}

export default function Layout() {
  const { user, logout } = useAuth()
  // Колокольчик (Б1): у пациента — заметки врача, завершённые приёмы, приём
  // завтра; у врача — непрочитанные сигналы, как раньше. Один эндпоинт.
  const [notif, setNotif] = useState<{ unread: number; items: NotificationItem[] }>({ unread: 0, items: [] })
  const [notifOpen, setNotifOpen] = useState(false)
  const notifButtonRef = useRef<HTMLButtonElement>(null)
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const userMenuButtonRef = useRef<HTMLButtonElement>(null)
  // Поиск раскрывается по запросу: в полосе живёт иконка, а не постоянное поле
  const [searchOpen, setSearchOpen] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!user) return
    const load = () => api.fetchNotifications().then(setNotif).catch(() => {})
    load()
    // Обновляется само: новая заметка врача или красный замер — без перезагрузки
    const timer = setInterval(load, 60_000)
    return () => clearInterval(timer)
  }, [user])
  const navigate = useNavigate()
  const location = useLocation()
  const [query, setQuery] = useState('')
  // Меню аватара, колокольчик и поиск закрываются при смене маршрута
  useEffect(() => { setUserMenuOpen(false); setNotifOpen(false); setSearchOpen(false) }, [location.pathname])
  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus()
  }, [searchOpen])
  useEffect(() => {
    if (!userMenuOpen && !notifOpen && !searchOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setUserMenuOpen(false)
      setNotifOpen(false)
      setSearchOpen(false)
      userMenuButtonRef.current?.focus()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [userMenuOpen, notifOpen, searchOpen])
  // Перетекающий индикатор активного пункта нижнего бара
  const barRef = useRef<HTMLDivElement>(null)
  const barRect = useFlowRect(barRef, '.bar-link.active', location.pathname)
  const barIndicator = useFlowIndicatorStyle(barRect)
  const isDoctor = user?.role === 'doctor'
  const navItems = isDoctor ? doctorNav : patientNav

  async function handleLogout() {
    if (!window.confirm('Выйти из аккаунта?')) return
    await logout()
    navigate('/login')
  }

  function openNotifs() {
    const next = !notifOpen
    setNotifOpen(next)
    // Открыл список → просмотрено. У пациента счётчик сбросится сразу;
    // у врача сигналы закрываются разбором красного замера, «как сейчас».
    if (next && notif.unread > 0) {
      api.markNotificationsSeen().catch(() => {})
        .finally(() => { api.fetchNotifications().then(setNotif).catch(() => {}) })
    }
  }

  function submitSearch(e: FormEvent) {
    e.preventDefault()
    const q = query.trim()
    setSearchOpen(false)
    navigate(q ? `${isDoctor ? '/patients' : '/medcard?tab=meas'}${isDoctor ? '?' : '&'}q=${encodeURIComponent(q)}` : (isDoctor ? '/patients' : '/medcard?tab=meas'))
  }

  return (
    <div className="min-h-screen flex flex-col app-shell">
      <a href="#main-content" className="skip-link">Перейти к основному содержимому</a>

      {/* ---- Верхняя полоса (desktop) ---- */}
      <header className="app-topbar sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-line">
        <div className="max-w-[1240px] w-full mx-auto px-5 sm:px-10 h-16 flex items-center gap-7">
          <NavLink to="/" className="flex items-center gap-2.5 shrink-0" aria-label={brand.name}>
            <BrandMark />
            <span className="text-[14px] font-bold tracking-[-0.01em] text-ink">Спектр</span>
          </NavLink>

          {/* Сервисы с подписями под иконкой — как в lk.sberhealth.ru */}
          <nav className="hidden lg:flex items-center gap-1 ml-2 relative">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/' || item.to === '/patients'}
                className={({ isActive }) => `svc-link ${isActive ? 'is-active' : ''}`}
              >
                <Icon name={item.icon} size={18} />
                <span className="svc-label">{item.label}</span>
                {item.to === '/patients' && notif.unread > 0 && (
                  <span className="svc-badge">{notif.unread > 9 ? '9+' : notif.unread}</span>
                )}
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-1">
            <button
              className="topbar-icon"
              onClick={() => setSearchOpen((v) => !v)}
              title="Поиск"
              aria-label="Поиск"
              aria-expanded={searchOpen}
            >
              <Icon name="search" size={18} />
            </button>
            {/* Колокольчик (Б2): бейдж с числом и выпадающий список, клик ведёт к цели */}
            <div className="relative">
              <button
                className="topbar-icon"
                ref={notifButtonRef}
                title="Уведомления"
                aria-label="Уведомления"
                aria-haspopup="menu"
                aria-expanded={notifOpen}
                onClick={openNotifs}
              >
                <Icon name="bell" size={18} />
                {notif.unread > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-coral text-white text-[9.5px] font-medium leading-[15px] tabular-nums text-center" aria-hidden>
                    {notif.unread > 9 ? '9+' : notif.unread}
                  </span>
                )}
              </button>
              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-40 cursor-default" onClick={() => setNotifOpen(false)} aria-hidden />
                  <div
                    role="menu"
                    aria-label="Уведомления"
                    className="absolute right-0 top-[40px] z-50 w-[320px] max-w-[calc(100vw-24px)] bg-white border border-line rounded-2xl p-1 flex flex-col shadow-float"
                  >
                    <div className="eyebrow px-3 pt-2.5 pb-1.5">Уведомления</div>
                    {notif.items.length === 0 ? (
                      <p className="text-[13px] text-ink-soft px-3 py-4">Пока ничего нового</p>
                    ) : (
                      notif.items.map((item) => (
                        <button
                          key={item.id}
                          role="menuitem"
                          className="text-left px-3 py-2.5 rounded-md hover:bg-teal-bg transition-quick flex items-start gap-2.5"
                          onClick={() => { setNotifOpen(false); navigate(item.target) }}
                        >
                          <Icon name={NOTIF_ICON[item.type] ?? 'bell'} size={15} className="mt-0.5 text-teal-dark shrink-0" />
                          <span className="min-w-0">
                            <span className="block text-[13px] text-ink leading-snug">{item.text}</span>
                            <span className="block text-[11px] text-ink-soft tabular-nums mt-0.5">
                              {item.created_at.slice(0, 16).replace('T', ' ')}
                            </span>
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
            {/* Аватар: меню профиля (профиль / выход) вместо мгновенного logout */}
            <div className="relative">
              {isDoctor ? (
                <button
                  className="cursor-pointer bg-transparent border-none p-0 flex"
                  ref={userMenuButtonRef}
                  id="profile-menu-button"
                  onClick={() => setUserMenuOpen((v) => !v)}
                  aria-label="Меню профиля"
                  aria-haspopup="menu"
                  aria-controls="profile-menu"
                  aria-expanded={userMenuOpen}
                >
                  <AvatarDoctor size={30} />
                </button>
              ) : (
                <button
                  className="doctor-avatar text-ink cursor-pointer border-none p-0"
                  style={{ width: 30, height: 30 }}
                  ref={userMenuButtonRef}
                  id="profile-menu-button"
                  onClick={() => setUserMenuOpen((v) => !v)}
                  aria-label="Меню профиля"
                  aria-haspopup="menu"
                  aria-controls="profile-menu"
                  aria-expanded={userMenuOpen}
                >
                  <AvatarPatient size={24} />
                </button>
              )}
              {userMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40 cursor-default" onClick={() => setUserMenuOpen(false)} aria-hidden />
                  <div
                    id="profile-menu"
                    role="menu"
                    aria-labelledby="profile-menu-button"
                    className="absolute right-0 top-[40px] z-50 w-56 bg-white border border-line rounded-2xl p-1 flex flex-col shadow-float"
                  >
                    <div className="px-3 pt-2.5 pb-2 border-b border-line mb-1">
                      <div className="text-[13px] font-medium text-ink truncate">{user?.name || user?.email}</div>
                      <div className="text-[11.5px] text-ink-soft truncate">
                        {isDoctor ? 'врач клиники' : 'пациент'}
                      </div>
                    </div>
                    <button
                      role="menuitem"
                      className="text-left text-[13px] text-ink px-3 py-2 rounded-md hover:bg-teal-bg transition-quick"
                      onClick={() => { setUserMenuOpen(false); navigate('/profile') }}
                    >
                      Профиль
                    </button>
                    <button
                      role="menuitem"
                      className="text-left text-[13px] text-ink px-3 py-2 rounded-md hover:bg-teal-bg transition-quick"
                      onClick={handleLogout}
                    >
                      Выйти
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Контекстная полоса: действия раздела + контакты (СберЗдоровье) */}
        <div className="border-t border-line/70 bg-kelp">
          {searchOpen ? (
            <form className="max-w-[1240px] w-full mx-auto px-5 sm:px-10 py-2.5" onSubmit={submitSearch}>
              <div className="search-row">
                <Icon name="search" size={17} className="opacity-45" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder={isDoctor ? 'Имя или email пациента…' : 'Поиск по замерам…'}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Поиск"
                />
                <button type="submit" className="btn btn-ghost btn-sm">Найти</button>
              </div>
            </form>
          ) : (
            <div className="max-w-[1240px] w-full mx-auto px-5 sm:px-10 h-11 flex items-center gap-6 ctx-bar">
              <div className="hidden md:flex items-center gap-6">
                {isDoctor ? (
                  <>
                    <NavLink to="/patients" className="ctx-link"><Icon name="alarm" size={14} /> Сигналы пациентов</NavLink>
                    <NavLink to="/analytics" className="ctx-link"><Icon name="chart" size={14} /> Аналитика филиала</NavLink>
                  </>
                ) : (
                  <>
                    <NavLink to="/new" className="ctx-link"><Icon name="pressure" size={14} /> Новый замер</NavLink>
                    <NavLink to="/medcard?tab=overview" className="ctx-link"><Icon name="calendar" size={14} /> Записаться на приём</NavLink>
                    <NavLink to="/medcard?tab=docs" className="ctx-link"><Icon name="doc" size={14} /> Загрузить документ</NavLink>
                  </>
                )}
              </div>
              <div className="ml-auto hidden sm:flex items-center gap-5 text-ink-soft">
                <a href={`tel:${brand.phone.replace(/[^0-9+]/g, '')}`} className="ctx-link tabular-nums">{brand.phone}</a>
              </div>
            </div>
          )}
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 w-full max-w-[1240px] mx-auto px-5 sm:px-10 pt-10 pb-28 lg:pb-16"
      >
        <div key={location.pathname} className="page-enter">
          <Outlet />
        </div>
      </main>

      <footer className="hidden lg:flex w-full max-w-[1240px] mx-auto px-10 py-8 mt-6 border-t border-line flex-wrap items-center justify-between gap-2">
        <span className="text-[11.5px] text-ink-soft">
          © 2026 {brand.name} · не заменяет консультацию врача
        </span>
        <span className="text-[11.5px] text-ink-soft">
          {brand.site} · {brand.phone}
        </span>
      </footer>

      {/* ---- Мобильная нижняя навигация ---- */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-line shadow-[0_-4px_18px_rgba(11,43,69,0.06)]">
        <div ref={barRef} className="relative grid grid-cols-5 h-[58px] flow-box">
          <span className="flow-indicator flow-indicator--bar" style={barIndicator} aria-hidden />
          {isDoctor ? (
            <>
              <BarLink to="/patients" label="Пациенты" icon="stethoscope" end />
              <BarLink to="/analytics" label="Аналитика" icon="chart" />
              <BarLink to="/chat" label="Ассистент" icon="sparkle" />
              <BarLink to="/profile" label="Профиль" icon="profile" />
              <button
                className="bar-link flex flex-col items-center justify-center gap-1 h-full w-full transition-quick text-[10px] font-medium tracking-[0.06em] uppercase text-ink-soft"
                onClick={() => navigate('/patients')}
                aria-label="Сигналы пациентов"
              >
                <span className="relative">
                  <Icon name="alarm" size={19} />
                  {notif.unread > 0 && (
                    <span className="absolute -top-1 -right-1.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-coral text-white text-[9px] font-semibold leading-[14px] tabular-nums text-center" aria-hidden>
                      {notif.unread > 9 ? '9+' : notif.unread}
                    </span>
                  )}
                </span>
                <span className="whitespace-nowrap">Сигналы</span>
              </button>
            </>
          ) : (
            <>
              <BarLink to="/" label="Обзор" icon="home" end />
              <BarLink to="/medcard" label="Медкарта" icon="care" />
              <BarLink to="/chat" label="Ассистент" icon="sparkle" />
              <BarLink to="/profile" label="Профиль" icon="profile" />
              <button
                className="bar-link flex flex-col items-center justify-center gap-1 h-full w-full transition-quick text-[10px] font-medium tracking-[0.06em] uppercase text-ink-soft"
                onClick={() => navigate('/new')}
                aria-label="Новый замер"
              >
                <Icon name="pressure" size={19} />
                <span className="whitespace-nowrap">Замер</span>
              </button>
            </>
          )}
        </div>
      </nav>
    </div>
  )
}

