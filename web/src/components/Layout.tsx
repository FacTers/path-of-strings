import { NavLink, Outlet, Link } from 'react-router-dom';
import { useApp } from '../store';
import { Icon, Logo, SyncDot } from './ui';

const NAV = [
  { to: '/', label: 'Путь', icon: 'path', end: true },
  { to: '/basics', label: 'Основы', icon: 'book', end: false },
  { to: '/tuner', label: 'Тюнер', icon: 'tuner', end: false },
  { to: '/profile', label: 'Профиль', icon: 'user', end: false },
];

export function Layout() {
  const app = useApp();
  return (
    <div className="shell">
      <aside className="sidebar">
        <Link to="/" className="brand">
          <Logo size={38} />
          <span className="brand-text">
            <b>Path of Strings</b>
            <i>гитара по песням</i>
          </span>
        </Link>

        <nav className="side-nav" aria-label="Основная навигация">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => 'side-link' + (isActive ? ' active' : '')}>
              <Icon name={n.icon} size={21} />
              <span>{n.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="side-spacer" />

        <Link to="/profile" className="side-account">
          <span className="side-account-avatar">{app.user ? app.user.name.slice(0, 1).toUpperCase() : <Icon name="user" size={18} />}</span>
          <span className="side-account-text">
            <b>{app.user ? app.user.name : 'Гостевой режим'}</b>
            <i>
              <SyncDot size={15} />
              {app.user
                ? app.syncStatus === 'synced'
                  ? 'Прогресс в облаке'
                  : app.syncStatus === 'syncing'
                    ? 'Сохраняем…'
                    : app.syncStatus === 'offline'
                      ? 'Офлайн'
                      : app.syncStatus === 'error'
                        ? 'Ошибка синхронизации'
                        : 'Есть изменения'
                : 'Войдите, чтобы сохранить'}
            </i>
          </span>
        </Link>
        <Link to="/rights" className="side-rights">
          Правообладателям
        </Link>
      </aside>

      <header className="topbar">
        <Link to="/" className="brand brand-mobile">
          <Logo size={30} />
          <b>Path of Strings</b>
        </Link>
        <Link to="/profile" className="topbar-sync" aria-label="Профиль и синхронизация">
          <SyncDot size={20} />
        </Link>
      </header>

      <main className="main">
        <Outlet />
      </main>

      <nav className="bottom-nav" aria-label="Нижняя навигация">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => 'bottom-link' + (isActive ? ' active' : '')}>
            <Icon name={n.icon} size={22} />
            <span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
