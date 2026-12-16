import { Link, useLocation } from 'react-router-dom';
import useAdminTheme from '../hooks/useAdminTheme';

const navigationItems = [
  {
    key: 'overview',
    label: 'Visão geral',
    to: '/gerenciamento/dashboard',
    icon: <><rect x="3" y="3" width="8" height="8" rx="1" /><rect x="13" y="3" width="8" height="5" rx="1" /><rect x="13" y="10" width="8" height="11" rx="1" /><rect x="3" y="13" width="8" height="8" rx="1" /></>,
  },
  {
    key: 'trips',
    label: 'Viagens',
    to: '/gerenciamento?section=trips',
    icon: <><path d="M3 16h18l-2 4H5l-2-4Z" /><path d="M12 16V4l7 7h-7" /><path d="M5 13h3" /></>,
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
    label: 'Passageiros',
    to: '/gerenciamento/passageiros',
    icon: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1m2-11a3 3 0 0 1 0 6m1 2a5 5 0 0 1 3 4" /></>,
  },
  {
    key: 'search',
    label: 'Pesquisar passageiros',
    to: '/gerenciamento/passageiros?focus=search',
    icon: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></>,
  },
  {
    key: 'finance',
    label: 'Financeiro',
    to: '/gerenciamento/dashboard#dashboard-finance',
    icon: <><path d="M12 2v20m5-15c0-1.4-2.2-2.5-5-2.5S7 5.6 7 7s2.2 2.2 5 2.8 5 1.4 5 2.8-2.2 2.5-5 2.5-5-1.1-5-2.5" /></>,
  },
  {
    key: 'cancellations',
    label: 'Cancelamentos e reembolsos',
    to: '/gerenciamento?section=cancellation',
    icon: <><path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.5" /><path d="M4 4v4.5h4.5m3.5-1v5l3 2" /></>,
  },
  {
    key: 'promotions',
    label: 'Promoções e cupons',
    to: '/gerenciamento?section=promotions',
    icon: <><path d="M3 8V4h4l13 13-4 4L3 8Z" /><circle cx="6.5" cy="6.5" r=".7" /></>,
  },
  {
    key: 'whatsapp',
    label: 'WhatsApp',
    to: '/gerenciamento?section=whatsapp',
    icon: <><path d="M20 11.5a8.5 8.5 0 0 1-12.5 7.5L4 20l.9-4A8.5 8.5 0 1 1 20 11.5Z" /><path d="M8.5 8.5c.3 2.5 2.5 4.7 5 5" /></>,
  },
  {
    key: 'reports',
    label: 'Relatórios',
    to: '/gerenciamento/dashboard#dashboard-reports',
    icon: <><path d="M4 19V5m0 14h17" /><path d="m7 15 4-4 3 2 5-6" /></>,
  },
  {
    key: 'settings',
    label: 'Configurações',
    to: '/gerenciamento?section=registration',
    icon: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.6.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.6-.9l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.9l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.6-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.6.9l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 1.9Z" /></>,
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
    if (activeSection) return activeSection === item.key;
    if (item.key === 'overview') {
      return location.pathname === '/gerenciamento/dashboard' && !location.hash;
    }
    if (item.key === 'finance' || item.key === 'reports') {
      return location.pathname === '/gerenciamento/dashboard'
        && location.hash === item.to.slice(item.to.indexOf('#'));
    }
    return false;
  };

  return (
    <aside className="manager-sidebar" aria-label="Navegação do gerente">
      <Link className="manager-sidebar__brand" to="/gerenciamento/dashboard">
        <span className="manager-sidebar__brand-mark" aria-hidden="true">⚓</span>
        <span>Táxi Náutico</span>
      </Link>

      <div className="manager-sidebar__group-label">GESTÃO DA EMPRESA</div>
      <nav className="manager-sidebar__nav">
        {navigationItems.map((item) => (
          <Link
            className={`manager-sidebar__link${isActive(item) ? ' is-active' : ''}`}
            to={item.to}
            key={item.key}
            aria-current={isActive(item) ? 'page' : undefined}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              {item.icon}
            </svg>
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>

      <div className="manager-sidebar__footer">
        <div className="manager-sidebar__company">
          <span className="manager-sidebar__avatar" aria-hidden="true">
            {(client.name || 'T').trim().slice(0, 1).toUpperCase()}
          </span>
          <span>
            <strong>{client.name}</strong>
            <small>Minha empresa</small>
          </span>
        </div>
        <Link className="manager-sidebar__utility" to="/gerenciamento">
          <span aria-hidden="true">▣</span>
          Minha empresa
        </Link>
        {onProfile ? (
          <button className="manager-sidebar__utility" type="button" onClick={onProfile}>
            <span aria-hidden="true">◉</span>
            Perfil do gerente
          </button>
        ) : (
          <Link className="manager-sidebar__utility" to="/gerenciamento?section=profile">
            <span aria-hidden="true">◉</span>
            Perfil do gerente
          </Link>
        )}
        <button className="manager-sidebar__utility" type="button" onClick={onLogout}>
          <span aria-hidden="true">↪</span>
          Sair da conta
        </button>
      </div>
    </aside>
  );
}

export default ManagerSidebar;
