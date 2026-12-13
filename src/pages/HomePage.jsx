import { useState } from 'react';
import { Link } from 'react-router-dom';
import BrandFooter from '../components/BrandFooter';
import HomeBottomNav from '../components/HomeBottomNav';
import ManagementError from '../components/ManagementError';
import SectionHeading from '../components/SectionHeading';
import homePromoImage from '../assets/home-promo.webp';
import passengerBoatImage from '../assets/passenger-boat.webp';

const salesWhatsapp = '447380668154';
const salesMessage = encodeURIComponent(
  'Olá! Tenho uma empresa de táxi náutico e quero conhecer a plataforma para levar minhas reservas ao digital.',
);

function HomePage({ clients, clientsError = '' }) {
  const [activeTab, setActiveTab] = useState('home');
  const [revealedPromotionImages, setRevealedPromotionImages] = useState({});
  const salesWhatsappUrl = `https://wa.me/${salesWhatsapp}?text=${salesMessage}`;
  const revealPromotionImage = (imageKey) => {
    setRevealedPromotionImages((current) => ({ ...current, [imageKey]: true }));
  };

  return (
    <div className="app-shell app-shell--customer app-shell--home">
      <header className="topbar">
        <div className="container topbar__inner">
          <div className="brand">
            <div className="brand__mark">⚓︎</div>
            <span>Táxi Náutico</span>
          </div>
          <nav className="nav">
            <Link to="/" onClick={() => setActiveTab('home')}>Início</Link>
            {clients.map((client) => (
              <Link to={`/${client.slug}`} key={client.slug}>{client.name}</Link>
            ))}
            <Link className="button button--secondary home-management-link" to="/login">
              Gerenciamento
            </Link>
          </nav>
        </div>
      </header>

      <main className="home-page">
        {activeTab === 'home' ? (
          <section className="operator-promotion">
            <div className="container operator-promotion__layout">
              <div className="operator-promotion__heading">
                <div className="operator-promotion__eyebrow">
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M12 2v20M5 7h14M5 17h14M7 7l-4 5 4 5m10-10 4 5-4 5" />
                  </svg>
                  Tecnologia para táxi náutico
                </div>
                <h1 className="operator-promotion__title">
                  Fature{' '}
                  <span>24h por dia!</span>
                </h1>
              </div>
              <div className="operator-promotion__content">
                <img
                  className={`operator-promotion__subtitle-image${revealedPromotionImages.subtitle ? ' operator-promotion__image--revealed' : ''}`}
                  src={homePromoImage}
                  alt="Passageira usando o aplicativo para agendar uma viagem de barco"
                  onLoad={() => revealPromotionImage('subtitle')}
                  onError={() => revealPromotionImage('subtitle')}
                />
                <div className="operator-promotion__action">
                  <a
                    className="button operator-promotion__cta"
                    href={salesWhatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Quero aumentar meu faturamento
                    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path d="M5 12h14m-6-6 6 6-6 6" />
                    </svg>
                  </a>
                  <span>Leve sua empresa para o digital. Fale com a nossa equipe.</span>
                </div>

                <div className="operator-promotion__benefits">
                  <article className="operator-promotion__benefit">
                    <span className="operator-promotion__benefit-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="none">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 7v5l3 2" />
                      </svg>
                    </span>
                    <span>
                      <strong>Disponível 24 horas</strong>
                      <small>Deixe seus horários acessíveis a qualquer momento.</small>
                    </span>
                  </article>
                  <article className="operator-promotion__benefit">
                    <span className="operator-promotion__benefit-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="none">
                        <path d="M4 5h16v15H4zM8 3v4m8-4v4M4 9h16m-12 4h3m-3 3h7" />
                      </svg>
                    </span>
                    <span>
                      <strong>3 meses grátis</strong>
                      <small>Use a plataforma gratuitamente durante os 3 primeiros meses.</small>
                    </span>
                  </article>
                  <article className="operator-promotion__benefit">
                    <span className="operator-promotion__benefit-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="none">
                        <path d="M3 16h18l-2-6H5l-2 6Zm3-6 2-4h8l2 4M2 19c1.2 1 2.4 1 3.6 0 1.2 1 2.4 1 3.6 0 1.2 1 2.4 1 3.6 0 1.2 1 2.4 1 3.6 0 1.2 1 2.4 1 3.6 0" />
                      </svg>
                    </span>
                    <span>
                      <strong>Especializado em táxi náutico</strong>
                      <small>Recursos pensados para a rotina e as reservas da sua operação.</small>
                    </span>
                  </article>
                  <article className="operator-promotion__benefit">
                    <span className="operator-promotion__benefit-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="none">
                        <rect x="3" y="5" width="18" height="14" rx="2" />
                        <path d="M3 10h18m-14 5h4" />
                      </svg>
                    </span>
                    <span>
                      <strong>Pix e cartão</strong>
                      <small>Ofereça Pix e cartão de crédito ou débito no checkout.</small>
                    </span>
                  </article>
                </div>

              </div>

              <div className="operator-promotion__visual">
                <img
                  className={`operator-promotion__image${revealedPromotionImages.boat ? ' operator-promotion__image--revealed' : ''}`}
                  src={passengerBoatImage}
                  alt="Barco de passageiros navegando no mar"
                  onLoad={() => revealPromotionImage('boat')}
                  onError={() => revealPromotionImage('boat')}
                />
                <div className="operator-promotion__visual-tag">
                  <span aria-hidden="true" />
                  Sua empresa sempre acessível
                </div>
                <div className="operator-promotion__visual-card">
                  <span className="operator-promotion__visual-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none">
                      <path d="M4 18h16l-2.2-6H6.2L4 18Zm2.2-6L9 6h6l2.8 6M2 20c1.2 1 2.4 1 3.6 0 1.2 1 2.4 1 3.6 0 1.2 1 2.4 1 3.6 0 1.2 1 2.4 1 3.6 0 1.2 1 2.4 1 3.6 0" />
                    </svg>
                  </span>
                  <span className="operator-promotion__visual-copy">
                    <small>RESERVAS ONLINE</small>
                    <strong>Seu negócio aberto para novas oportunidades</strong>
                  </span>
                </div>
              </div>
            </div>
          </section>
        ) : (
          <section className="section" id="taxis-nauticos">
            <div className="container">
              <div className="section-head">
                <SectionHeading
                  label="Táxis náuticos disponíveis"
                  info="Escolha uma empresa para consultar rotas, horários e tarifas."
                >
                  Táxis náuticos disponíveis
                </SectionHeading>
              </div>

              {clientsError && (
                <ManagementError message={`Não foi possível carregar os táxis náuticos: ${clientsError}`} />
              )}

              {clients.length === 0 ? (
                <div className="empty-state">
                  <p>Nenhuma empresa de táxi náutico disponível no momento.</p>
                </div>
              ) : (
                <div className="client-grid">
                  {clients.map((client) => (
                    <article key={client.slug} className="client-card">
                      <div
                        className="client-card__image"
                        style={{ backgroundImage: `url('${client.image}')` }}
                      />

                      <div className="client-card__body">
                        {client.subtitle ? (
                          <SectionHeading
                            as="h3"
                            label={client.name}
                            info={client.subtitle}
                          >
                            {client.name}
                          </SectionHeading>
                        ) : (
                          <h3>{client.name}</h3>
                        )}
                        <Link className="button button--primary" to={`/${client.slug}`}>
                          Ver horários
                        </Link>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
      </main>
      <BrandFooter above="customer" />
      <HomeBottomNav activeTab={activeTab} onSelect={setActiveTab} />
    </div>
  );
}

export default HomePage;
