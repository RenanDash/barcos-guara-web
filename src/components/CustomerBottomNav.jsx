import { NavLink } from 'react-router-dom';

function getLinkClassName({ isActive }) {
  return `customer-bottom-nav__link${isActive ? ' customer-bottom-nav__link--active' : ''}`;
}

function CustomerBottomNav({ clientSlug }) {
  return (
    <nav className="customer-bottom-nav" aria-label="Navegação do cliente">
      <NavLink className={getLinkClassName} to={`/${clientSlug}`} end>
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="m3 16 2.2 4h13.6l2.2-4-9-5-9 5ZM12 11V4m-3 3 3-3 3 3M5 16h14" />
        </svg>
        <span>Agendar</span>
      </NavLink>
      <NavLink
        className={getLinkClassName}
        to={`/minhas-passagens?client=${encodeURIComponent(clientSlug)}`}
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="5" y="3" width="14" height="18" rx="2" />
          <path d="M9 7h6M9 11h6M9 15h4" />
        </svg>
        <span>Minhas passagens</span>
      </NavLink>
    </nav>
  );
}

export default CustomerBottomNav;
