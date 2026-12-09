import { Link } from 'react-router-dom';

function HomeBottomNav({ activeTab, onSelect }) {
  return (
    <nav className="customer-bottom-nav customer-bottom-nav--home" aria-label="Navegação inicial">
      <button
        className={`customer-bottom-nav__link${activeTab === 'home' ? ' customer-bottom-nav__link--active' : ''}`}
        type="button"
        aria-pressed={activeTab === 'home'}
        onClick={() => onSelect('home')}
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="m3 10 9-7 9 7M5.5 8.5V21h13V8.5M9 21v-7h6v7" />
        </svg>
        <span>Início</span>
      </button>
      <button
        className={`customer-bottom-nav__link${activeTab === 'taxis' ? ' customer-bottom-nav__link--active' : ''}`}
        type="button"
        aria-pressed={activeTab === 'taxis'}
        onClick={() => onSelect('taxis')}
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3 16 5.2 20h13.6l2.2-4-9-5-9 5ZM12 11V4m-3 3 3-3 3 3M5 16h14" />
        </svg>
        <span>Táxis náuticos</span>
      </button>
      <Link className="customer-bottom-nav__link" to="/login">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="4" y="3" width="16" height="18" rx="2" />
          <path d="M8 8h8M8 12h5M8 16h3M16 14l3 2-3 2" />
        </svg>
        <span>Gerenciamento</span>
      </Link>
    </nav>
  );
}

export default HomeBottomNav;
