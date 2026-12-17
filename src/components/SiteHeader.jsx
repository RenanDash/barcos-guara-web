import { Link } from 'react-router-dom';

function SiteHeader({
  brandTo = '/',
  brandExtras,
  actions,
  className = '',
  innerClassName = '',
}) {
  return (
    <header className={`topbar ${className}`.trim()}>
      <div className={`container topbar__inner ${innerClassName}`.trim()}>
        <Link className="brand" to={brandTo}>
          <span className="brand__mark">⚓︎</span>
          <span>Táxi Náutico</span>
          {brandExtras}
        </Link>
        {actions}
      </div>
    </header>
  );
}

export default SiteHeader;
