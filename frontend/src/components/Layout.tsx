import { FormEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import * as api from '../api';
import { useAuth } from '../auth';
import { brand } from '../brand';
import { Icon } from './Icon';
import { GlassLensDefs } from './GlassLens';
import { GlassFilterDefs, LiquidSwitcher } from './LiquidSwitcher';
import type { IconName } from './Icon';
import type { NotificationItem } from '../types';
import AvatarDoctor from './AvatarDoctor';
import AvatarPatient from './AvatarPatient';
import '../styles/clinic-workspaces.css';

type NavItem = { to: string; label: string; icon: IconName; badge?: boolean };

// Иконка элемента колокольчика по типу уведомления (Б2)
const NOTIF_ICON: Record<NotificationItem['type'], IconName> = {
  note: 'doc',
  visit_done: 'check',
  visit_tomorrow: 'calendar',
  signal: 'alarm',
};

// Один набор разделов для шапки и нижней панели телефона
const patientNav: NavItem[] = [
  { to: '/', label: 'Обзор', icon: 'home' },
  { to: '/new', label: 'Замер', icon: 'pressure' },
  { to: '/medcard', label: 'Медкарта', icon: 'care' },
  { to: '/chat', label: 'Ассистент', icon: 'sparkle' },
  { to: '/profile', label: 'Профиль', icon: 'profile' },
];

const doctorNav: NavItem[] = [
  { to: '/patients', label: 'Пациенты', icon: 'stethoscope' },
  { to: '/patients?view=signals', label: 'Сигналы', icon: 'alarm', badge: true },
  { to: '/analytics', label: 'Аналитика', icon: 'chart' },
  { to: '/chat', label: 'Ассистент', icon: 'sparkle' },
  { to: '/profile', label: 'Профиль', icon: 'profile' },
];

// Активный раздел: «Пациенты» не подсвечиваются на сигналах и наоборот
function isNavActive(to: string, pathname: string, search: string) {
  const [path, query] = to.split('?');
  const onSignals =
    pathname === '/patients' && new URLSearchParams(search).get('view') === 'signals';
  if (path === '/patients')
    return query ? onSignals : pathname.startsWith('/patients') && !onSignals;
  if (path === '/new') return pathname === '/new' || pathname.startsWith('/result/');
  return pathname === path;
}

function BrandMark() {
  return <span className="brand-mark" aria-hidden />;
}

// Телефон: выпадающие меню превращаются в шторки снизу, как в нативном приложении
function useIsMobile() {
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 1023px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 1023px)');
    const onChange = (event: MediaQueryListEvent) => setMobile(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return mobile;
}

function NavigationLink({
  item,
  mobile = false,
  unread = 0,
}: {
  item: NavItem;
  mobile?: boolean;
  unread?: number;
}) {
  const location = useLocation();
  const active = isNavActive(item.to, location.pathname, location.search);
  return (
    <Link
      to={item.to}
      aria-current={active ? 'page' : undefined}
      className={`clinic-nav-link${mobile ? ' clinic-nav-link--mobile' : ''}${active ? ' is-active' : ''}`}
    >
      <span className="relative lg-switcher__icon" aria-hidden="true">
        <Icon name={item.icon} size={18} />
        {unread > 0 && <span className="clinic-nav-count">{unread > 9 ? '9+' : unread}</span>}
      </span>
      <span>{item.label}</span>
      {unread > 0 && <span className="sr-only"> · непрочитанных сигналов {unread}</span>}
    </Link>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  // Колокольчик (Б1): у пациента — заметки врача, завершённые приёмы, приём
  // завтра; у врача — непрочитанные сигналы, как раньше. Один эндпоинт.
  const [notif, setNotif] = useState<{ unread: number; items: NotificationItem[] }>({
    unread: 0,
    items: [],
  });
  const [notifOpen, setNotifOpen] = useState(false);
  const notifButtonRef = useRef<HTMLButtonElement>(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuButtonRef = useRef<HTMLButtonElement>(null);
  // Поиск раскрывается по запросу: в полосе живёт иконка, а не постоянное поле
  const [searchOpen, setSearchOpen] = useState(false);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) return;
    const load = () =>
      api
        .fetchNotifications()
        .then(setNotif)
        .catch(() => {});
    load();
    // Обновляется само: новая заметка врача или красный замер — без перезагрузки
    const timer = setInterval(load, 60_000);
    return () => clearInterval(timer);
  }, [user]);
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState('');
  // Меню аватара, колокольчик и поиск закрываются при смене маршрута
  useEffect(() => {
    setUserMenuOpen(false);
    setNotifOpen(false);
    setSearchOpen(false);
  }, [location.pathname]);
  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);
  useEffect(() => {
    if (!userMenuOpen && !notifOpen && !searchOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setUserMenuOpen(false);
      setNotifOpen(false);
      setSearchOpen(false);
      const trigger = searchOpen ? searchButtonRef : notifOpen ? notifButtonRef : userMenuButtonRef;
      trigger.current?.focus();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [userMenuOpen, notifOpen, searchOpen]);
  const isDoctor = user?.role === 'doctor';
  const isMobile = useIsMobile();
  const navItems = isDoctor ? doctorNav : patientNav;
  const signalsView =
    isDoctor &&
    location.pathname === '/patients' &&
    new URLSearchParams(location.search).get('view') === 'signals';
  const searchPath = isDoctor
    ? signalsView
      ? '/patients?view=signals'
      : '/patients'
    : '/medcard?tab=meas';

  async function handleLogout() {
    if (!window.confirm('Выйти из аккаунта?')) return;
    await logout();
    navigate('/login');
  }

  function openNotifs() {
    const next = !notifOpen;
    setNotifOpen(next);
    setUserMenuOpen(false);
    setSearchOpen(false);
    // Открыл список → просмотрено. У пациента счётчик сбросится сразу;
    // у врача сигналы закрываются разбором красного замера, «как сейчас».
    if (next && notif.unread > 0) {
      api
        .markNotificationsSeen()
        .catch(() => {})
        .finally(() => {
          api
            .fetchNotifications()
            .then(setNotif)
            .catch(() => {});
        });
    }
  }

  function submitSearch(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    setSearchOpen(false);
    navigate(
      q
        ? `${searchPath}${searchPath.includes('?') ? '&' : '?'}q=${encodeURIComponent(q)}`
        : searchPath
    );
  }

  // Содержимое меню: на десктопе — выпадающий список, на телефоне — шторка
  const notifContent = (
    <>
      <div className="text-sm font-semibold text-ink px-3 pt-2.5 pb-1.5">Уведомления</div>
      {notif.items.length === 0 ? (
        <p className="text-[13px] text-ink-soft px-3 py-4">Пока ничего нового</p>
      ) : (
        notif.items.map(item => (
          <button
            key={item.id}
            className="text-left px-3 py-2.5 rounded-md hover:bg-teal-bg transition-quick flex items-start gap-2.5"
            onClick={() => {
              setNotifOpen(false);
              navigate(item.target);
            }}
          >
            <Icon
              name={NOTIF_ICON[item.type] ?? 'bell'}
              size={15}
              className="mt-0.5 text-teal-dark shrink-0"
            />
            <span className="min-w-0">
              <span className="block text-[13px] text-ink leading-snug">{item.text}</span>
              <span className="block text-[11px] text-ink-soft tabular-nums mt-0.5">
                {item.created_at.slice(0, 16).replace('T', ' ')}
              </span>
            </span>
          </button>
        ))
      )}
    </>
  );

  const userMenuContent = (
    <>
      <div className="px-3 pt-2.5 pb-2 border-b border-line mb-1">
        <div className="text-[13px] font-medium text-ink [overflow-wrap:anywhere]">
          {user?.name || user?.email}
        </div>
        <div className="text-[11.5px] text-ink-soft truncate">
          {isDoctor ? 'врач клиники' : 'пациент'}
        </div>
      </div>
      <button
        className="text-left text-[13px] text-ink px-3 py-2 rounded-md hover:bg-teal-bg transition-quick"
        onClick={() => {
          setUserMenuOpen(false);
          navigate('/profile');
        }}
      >
        Профиль
      </button>
      <button
        className="text-left text-[13px] text-ink px-3 py-2 rounded-md hover:bg-teal-bg transition-quick"
        onClick={handleLogout}
      >
        Выйти
      </button>
    </>
  );

  return (
    <div className="min-h-screen flex flex-col app-shell">
      <GlassFilterDefs />
      <GlassLensDefs />
      <a href="#main-content" className="skip-link">
        Перейти к основному содержимому
      </a>

      {/* ---- Верхняя полоса (desktop) ---- */}
      <header className="app-topbar clinic-topbar sticky top-0 z-40 bg-white border-b border-line">
        <div className="max-w-[1240px] w-full mx-auto px-4 sm:px-10 min-h-16 flex items-center gap-4 lg:gap-6">
          <NavLink
            to={isDoctor ? '/patients' : '/'}
            end
            className="flex items-center gap-2 shrink-0"
            aria-label={brand.name}
          >
            <BrandMark />
            <span className="text-[14px] font-bold tracking-[-0.01em] text-ink">Спектр</span>
          </NavLink>

          <nav className="hidden lg:flex items-center" aria-label="Основная навигация">
            <LiquidSwitcher>
              {navItems.map(item => (
                <NavigationLink key={item.to} item={item} unread={item.badge ? notif.unread : 0} />
              ))}
            </LiquidSwitcher>
          </nav>

          <div className="ml-auto flex items-center gap-1">
            <button
              className="topbar-icon glass-lens glass-lens--round"
              ref={searchButtonRef}
              onClick={() => {
                setSearchOpen(v => !v);
                setNotifOpen(false);
                setUserMenuOpen(false);
              }}
              title="Поиск"
              aria-label="Поиск"
              aria-expanded={searchOpen}
            >
              <Icon name="search" size={18} />
            </button>
            {/* Колокольчик (Б2): бейдж с числом и выпадающий список, клик ведёт к цели */}
            <div className="relative">
              <button
                className="topbar-icon glass-lens glass-lens--round"
                ref={notifButtonRef}
                title="Уведомления"
                aria-label={
                  notif.unread ? `Уведомления · непрочитанных ${notif.unread}` : 'Уведомления'
                }
                aria-expanded={notifOpen}
                onClick={openNotifs}
              >
                <Icon name="bell" size={18} />
                {notif.unread > 0 && (
                  <span
                    className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-coral text-white text-[9.5px] font-medium leading-[15px] tabular-nums text-center"
                    aria-hidden
                  >
                    {notif.unread > 9 ? '9+' : notif.unread}
                  </span>
                )}
              </button>
              {notifOpen && (
                <>
                  {!isMobile && (
                    <div
                      className="fixed inset-0 z-40 cursor-default"
                      onClick={() => setNotifOpen(false)}
                      aria-hidden
                    />
                  )}
                  {isMobile ? (
                    createPortal(
                      <>
                        <div
                          className="sheet-scrim"
                          onClick={() => setNotifOpen(false)}
                          aria-hidden
                        />
                        <div
                          className="sheet"
                          role="dialog"
                          aria-modal="true"
                          aria-label="Уведомления"
                        >
                          <div className="sheet-grip" aria-hidden />
                          <div className="sheet-panel">{notifContent}</div>
                        </div>
                      </>,
                      document.body
                    )
                  ) : (
                    <div
                      role="region"
                      aria-label="Уведомления"
                      className="clinic-notifications absolute right-0 top-full z-50 w-80 bg-white border border-line rounded-lg p-1 flex flex-col shadow-float"
                    >
                      {notifContent}
                    </div>
                  )}
                </>
              )}
            </div>
            {/* Аватар: меню профиля (профиль / выход) вместо мгновенного logout */}
            <div className="relative">
              {isDoctor ? (
                <button
                  className="topbar-icon glass-lens glass-lens--round"
                  ref={userMenuButtonRef}
                  id="profile-menu-button"
                  onClick={() => {
                    setUserMenuOpen(v => !v);
                    setNotifOpen(false);
                    setSearchOpen(false);
                  }}
                  aria-label="Меню профиля"
                  aria-controls="profile-menu"
                  aria-expanded={userMenuOpen}
                >
                  <AvatarDoctor size={30} />
                </button>
              ) : (
                <button
                  className="topbar-icon glass-lens glass-lens--round"
                  ref={userMenuButtonRef}
                  id="profile-menu-button"
                  onClick={() => {
                    setUserMenuOpen(v => !v);
                    setNotifOpen(false);
                    setSearchOpen(false);
                  }}
                  aria-label="Меню профиля"
                  aria-controls="profile-menu"
                  aria-expanded={userMenuOpen}
                >
                  <AvatarPatient size={24} />
                </button>
              )}
              {userMenuOpen && (
                <>
                  {!isMobile && (
                    <div
                      className="fixed inset-0 z-40 cursor-default"
                      onClick={() => setUserMenuOpen(false)}
                      aria-hidden
                    />
                  )}
                  {isMobile ? (
                    createPortal(
                      <>
                        <div
                          className="sheet-scrim"
                          onClick={() => setUserMenuOpen(false)}
                          aria-hidden
                        />
                        <div
                          className="sheet"
                          role="dialog"
                          aria-modal="true"
                          aria-label="Меню профиля"
                        >
                          <div className="sheet-grip" aria-hidden />
                          <div className="sheet-panel">{userMenuContent}</div>
                        </div>
                      </>,
                      document.body
                    )
                  ) : (
                    <div
                      id="profile-menu"
                      role="region"
                      aria-labelledby="profile-menu-button"
                      className="absolute right-0 top-[40px] z-50 w-56 bg-white border border-line rounded-2xl p-1 flex flex-col shadow-float"
                    >
                      {userMenuContent}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {searchOpen && (
          <div className="border-t border-line/70 bg-kelp">
            <form
              className="max-w-[1240px] w-full mx-auto px-5 sm:px-10 py-2.5"
              onSubmit={submitSearch}
            >
              <div className="search-row">
                <Icon name="search" size={17} className="opacity-45" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder={isDoctor ? 'Имя или email пациента…' : 'Поиск по замерам…'}
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  aria-label="Поиск"
                />
                <button type="submit" className="btn btn-primary btn-sm">
                  Найти
                </button>
              </div>
            </form>
          </div>
        )}
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="clinic-main flex-1 w-full max-w-[1240px] mx-auto px-4 sm:px-10 pt-6 sm:pt-8 lg:pb-16"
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

      <nav
        className="clinic-mobile-nav lg:hidden fixed bottom-0 left-0 right-0 z-40"
        aria-label="Основная навигация"
      >
        <LiquidSwitcher className="lg-switcher--mobile">
          {navItems.map(item => (
            <NavigationLink
              key={item.to}
              item={item}
              mobile
              unread={item.badge ? notif.unread : 0}
            />
          ))}
        </LiquidSwitcher>
      </nav>
    </div>
  );
}
