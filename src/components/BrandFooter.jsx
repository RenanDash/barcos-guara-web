import logo from '../assets/renan-cordeiro-ramos.svg';

function BrandFooter({ above = '' }) {
  const className = [
    'brand-footer',
    above ? `brand-footer--above-${above}-nav` : 'brand-footer--flow',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <footer className={className}>
      <span className="brand-footer__credit">developed by</span>
      <a
        className="brand-footer__brand"
        href="https://www.instagram.com/renancramos?avpt=MWEwbWFsaWV2YXBjMw=="
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Instagram de Renan Cordeiro Ramos"
      >
        <svg className="brand-footer__icon" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle className="brand-footer__dot" cx="17.5" cy="6.5" r="1" />
        </svg>
        <img className="brand-footer__logo" src={logo} alt="" />
      </a>
    </footer>
  );
}

export default BrandFooter;
