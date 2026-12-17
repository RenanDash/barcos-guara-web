import { Link, useLocation } from 'react-router-dom';
import useAdminTheme from '../hooks/useAdminTheme';

const navigationItems = [
  {
    key: 'home',
    activeKeys: ['home', 'trips'],
    label: 'Início',
    to: '/gerenciamento',
    icon: <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1V10Z" />,
  },
  {
    key: 'dashboard',
    label: 'Dashboard',
    to: '/gerenciamento/dashboard',
    icon: <><rect x="3" y="3" width="8" height="8" rx="1" /><rect x="13" y="3" width="8" height="5" rx="1" /><rect x="13" y="10" width="8" height="11" rx="1" /><rect x="3" y="13" width="8" height="8" rx="1" /></>,
  },
  {
    key: 'calendar',
    label: 'Calendário',
    to: '/gerenciamento/calendario',
    icon: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /><path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01" /></>,
  },
  {
    key: 'reservations',
    label: 'Reservas',
    to: '/gerenciamento/reservas',
    icon: <><rect x="4" y="4" width="16" height="17" rx="2" /><path d="M8 2v4m8-4v4M4 9h16M8 13h3m-3 4h8" /></>,
  },
  {
    key: 'passengers',
    activeKeys: ['passengers', 'search'],
    label: 'Passageiros',
    to: '/gerenciamento/passageiros',
    icon: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1m2-11a3 3 0 0 1 0 6m1 2a5 5 0 0 1 3 4" /></>,
  },
  {
    key: 'settings',
    activeKeys: [
      'settings',
      'registration',
      'whatsapp',
      'mercado-pago',
      'primary-color',
      'promotions',
      'cancellations',
    ],
    label: 'Configurações',
    to: '/gerenciamento?section=settings',
    icon: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.6.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.6-.9l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.9l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.6-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.6.9l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 1.9Z" /></>,
  },
];

const mobileMoreItems = navigationItems.filter((item) => (
  ['calendar', 'reservations']
    .includes(item.key)
));

function ManagerSidebar({ activeSection }) {
  const location = useLocation();
  useAdminTheme();

  const isActive = (item) => {
    if (activeSection) {
      return (item.activeKeys ?? [item.activeKey ?? item.key]).includes(activeSection);
    }
    if (item.key === 'dashboard') return location.pathname === '/gerenciamento/dashboard';
    if (item.key === 'home') {
      return location.pathname === '/gerenciamento'
        && !new URLSearchParams(location.search).has('section');
    }
    return false;
  };
  const renderNavigationLink = (item) => {
    const active = isActive(item);
    return (
      <Link
        className={`manager-sidebar__link${active ? ' is-active' : ''}`}
        to={item.to}
        key={item.key}
        aria-current={active ? 'page' : undefined}
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          {item.icon}
        </svg>
        <span>{item.label}</span>
      </Link>
    );
  };

  return (
    <aside className="manager-sidebar" aria-label="Navegação do gerente">
      <nav className="manager-sidebar__nav">
        {navigationItems.map((item) => renderNavigationLink(item))}
      </nav>
    </aside>
  );
}

export function ManagerMoreContent() {
  const renderCard = (item, description) => (
    <Link className="management-shortcut" to={item.to} key={item.key}>
      <span className="management-shortcut__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">{item.icon}</svg>
      </span>
      <span className="management-shortcut__title">{item.label}</span>
      <span>{description}</span>
    </Link>
  );

  return (
    <section className="manager-more-page" aria-labelledby="manager-more-page-title">
      <header className="manager-more-page__header">
        <span className="dashboard-eyebrow">GERENCIAMENTO</span>
        <h1 id="manager-more-page-title">Mais funcionalidades</h1>
        <p>Acesse as outras áreas do gerenciamento.</p>
      </header>
      <section className="manager-more-page__section" aria-labelledby="manager-more-areas-title">
        <h2 id="manager-more-areas-title">Outras áreas</h2>
        <div className="management-settings-grid">
          {mobileMoreItems.map((item) => renderCard(item, `Acessar ${item.label.toLowerCase()}`))}
        </div>
      </section>
    </section>
  );
}

export default ManagerSidebar;
