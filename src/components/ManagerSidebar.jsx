import { Link, useLocation } from 'react-router-dom';
import AccountMenu from './AccountMenu';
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

const mobileNavigationItems = [
  {
    key: 'home',
    label: 'Início',
    to: '/gerenciamento',
    icon: <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1V10Z" />,
  },
  {
    key: 'passengers',
    label: 'Passageiros',
    to: '/gerenciamento/passageiros',
    icon: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1m2-11a3 3 0 0 1 0 6m1 2a5 5 0 0 1 3 4" /></>,
  },
  {
    key: 'dashboard',
    label: 'Dashboard',
    to: '/gerenciamento/dashboard',
    icon: <><path d="M4 19V5m0 14h17" /><path d="m7 15 4-4 3 2 5-6" /><circle cx="7" cy="15" r="1" /><circle cx="11" cy="11" r="1" /><circle cx="14" cy="13" r="1" /><circle cx="19" cy="7" r="1" /></>,
  },
  {
    key: 'more',
    label: 'Mais',
    to: '/gerenciamento?section=more',
    icon: <path d="M12 5v14M5 12h14" />,
  },
];

const mobileMoreItems = navigationItems.filter((item) => (
  ['calendar', 'reservations']
    .includes(item.key)
));

const whatsappSettingsItem = {
  key: 'whatsapp',
  label: 'WhatsApp',
  to: '/gerenciamento?section=whatsapp',
  icon: <><path d="M20 11.5a8.5 8.5 0 0 1-12.5 7.5L4 20l.9-4A8.5 8.5 0 1 1 20 11.5Z" /><path d="M8.5 8.5c.3 2.5 2.5 4.7 5 5" /></>,
};

const configurationItems = [
  {
    ...navigationItems.find((item) => item.key === 'settings'),
    key: 'registration',
    activeKey: 'registration',
    label: 'Cadastro',
  },
  whatsappSettingsItem,
  {
    key: 'mercado-pago',
    activeKey: 'mercado-pago',
    label: 'Mercado Pago',
    to: '/gerenciamento?section=mercado-pago',
    icon: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h3" /></>,
  },
  {
    key: 'primary-color',
    activeKey: 'primary-color',
    label: 'Cor',
    to: '/gerenciamento?section=primary-color',
    icon: <><circle cx="12" cy="12" r="8" /><path d="M12 4v16" /></>,
  },
  {
    key: 'promotions',
    activeKey: 'promotions',
    label: 'Promoções e cupons',
    to: '/gerenciamento?section=promotions',
    icon: <><path d="M3 8V4h4l13 13-4 4L3 8Z" /><circle cx="6.5" cy="6.5" r=".7" /></>,
  },
  {
    key: 'cancellations',
    activeKey: 'cancellations',
    label: 'Cancelamentos e reembolsos',
    to: '/gerenciamento?section=cancellation',
    icon: <><path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.5" /><path d="M4 4v4.5h4.5m3.5-1v5l3 2" /></>,
  },
];

function ManagerSidebar({
  client,
  activeSection,
  onLogout,
  onProfile,
}) {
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
  const isMobileMorePage = location.pathname === '/gerenciamento'
    && new URLSearchParams(location.search).get('section') === 'more';
  const isSettingsPage = location.pathname === '/gerenciamento'
    && new URLSearchParams(location.search).get('section') === 'settings';
  const isMobileMoreActive = isMobileMorePage
    || isSettingsPage
    || [...mobileMoreItems, ...configurationItems].some(isActive);
  const activeMobileNavigationKey = isMobileMoreActive
    ? 'more'
    : ['passengers', 'search'].includes(activeSection)
      ? 'passengers'
      : location.pathname === '/gerenciamento/dashboard'
        ? 'dashboard'
        : location.pathname === '/gerenciamento'
          ? 'home'
          : '';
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
    <>
      <header className="topbar management-topbar manager-topbar--mobile">
        <div className="container topbar__inner management-topbar__inner">
          <Link className="brand" to="/gerenciamento">
            <span className="brand__mark">⚓</span>
            <span>Táxi Náutico</span>
          </Link>
          <nav className="nav management-nav" aria-label="Conta do gerente">
            <AccountMenu
              name={client.name}
              onSignOut={onLogout}
              closeOnAction
              signOutLabel="Sair da conta"
            >
              {onProfile ? (
                <button className="account-menu__action" type="button" onClick={onProfile}>
                  Trocar senha
                </button>
              ) : (
                <Link className="account-menu__action" to="/gerenciamento?section=profile">
                  Trocar senha
                </Link>
              )}
            </AccountMenu>
          </nav>
        </div>
      </header>

      <aside className="manager-sidebar" aria-label="Navegação do gerente">
        <nav className="manager-sidebar__nav">
          {navigationItems.map((item) => renderNavigationLink(item))}
        </nav>
      </aside>

      <nav
        className="management-shortcuts dashboard-bottom-nav manager-mobile-bottom-nav"
        aria-label="Navegação do gerente"
      >
        {mobileNavigationItems.map((item) => {
          const active = item.key === activeMobileNavigationKey;
          return (
            <Link
              className={`management-shortcut${active ? ' dashboard-bottom-nav__active' : ''}`}
              to={item.to}
              key={item.key}
              aria-current={active ? 'page' : undefined}
            >
              <span className="management-shortcut__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none">{item.icon}</svg>
              </span>
              <span className="management-shortcut__title">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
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
      <section
        className="manager-more-page__section"
        aria-labelledby="manager-more-settings-title"
      >
        <h2 id="manager-more-settings-title">Configurações</h2>
        <div className="management-settings-grid">
          {renderCard(
            navigationItems.find((item) => item.key === 'settings'),
            'Cadastro, WhatsApp, Mercado Pago, cor, promoções e reembolsos',
          )}
        </div>
      </section>
    </section>
  );
}

export default ManagerSidebar;
