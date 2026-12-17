import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import LoadingScreen from '../components/LoadingScreen';
import ManagerTopBar from '../components/ManagerTopBar';
import ManagerSidebar from '../components/ManagerSidebar';
import ManagementError from '../components/ManagementError';
import SectionHeading from '../components/SectionHeading';
import { getBookings } from '../data/bookingStorage';
import { formatCountLabel } from '../data/countLabel';
import { getEffectivePaymentStatus } from '../data/paymentStatus';
import { MANAGER_SESSION_KEY } from '../data/managerAuth';
import { signOutManager } from '../data/supabaseData';
import { getWhatsAppContactUrl } from '../data/whatsapp';

const paymentStatusLabels = {
  paid: 'Confirmado',
  pending: 'Pendente',
  failed: 'Falhou',
  expired: 'Expirado',
  cancelled: 'Cancelado',
};

const paymentTypeLabels = {
  pix: 'Pix',
  credit_card: 'Crédito',
  debit_card: 'Débito',
  cash: 'Dinheiro',
  other: 'Outro',
  not_reported: 'Não informado',
};

function formatTravelDate(date) {
  if (!date) return 'Data não informada';
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
}

function formatCurrency(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return 'Valor não informado';
  }
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number(value));
}

function normalizeSearch(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLocaleLowerCase('pt-BR');
}

function normalizePhone(value) {
  return String(value ?? '').replace(/\D/g, '');
}

function makePassengerDirectory(bookings) {
  const passengers = new Map();
  bookings.forEach((booking) => {
    const phone = normalizePhone(booking.telefone);
    const name = String(booking.nome ?? '').trim();
    const nameKey = normalizeSearch(name);
    const key = phone ? `phone:${phone}` : nameKey ? `name:${nameKey}` : `booking:${booking.id}`;
    const passenger = passengers.get(key) ?? {
      key,
      name,
      phone: booking.telefone,
      bookings: [],
    };
    passenger.bookings.push(booking);
    if (!passenger.name && name) passenger.name = name;
    if (!passenger.phone && booking.telefone) passenger.phone = booking.telefone;
    passengers.set(key, passenger);
  });

  return [...passengers.values()].map((passenger) => ({
    ...passenger,
    bookings: passenger.bookings.sort((first, second) => (
      second.date.localeCompare(first.date)
      || second.departure.localeCompare(first.departure)
    )),
    tripCount: new Set(passenger.bookings.map((booking) => (
      `${booking.kind}|${booking.tripId}|${booking.date}|${booking.departure}`
    ))).size,
    passengerCount: passenger.bookings.reduce((total, booking) => total + Number(booking.passageiros || 0), 0),
  })).sort((first, second) => (
    (second.bookings[0]?.date ?? '').localeCompare(first.bookings[0]?.date ?? '')
    || first.name.localeCompare(second.name, 'pt-BR')
  ));
}

function ReservationDetails({ booking }) {
  return (
    <details className="manager-data-details">
      <summary>Detalhes</summary>
      <dl>
        <div><dt>Código</dt><dd>{booking.id}</dd></div>
        <div><dt>Pagamento</dt><dd>{formatCurrency(booking.paymentAmount ?? booking.price)}</dd></div>
        <div><dt>Forma</dt><dd>{paymentTypeLabels[booking.paymentType] ?? booking.paymentType ?? 'Não informado'}</dd></div>
        <div>
          <dt>Lugares</dt>
          <dd>
            {booking.seats.length
              ? booking.seats.map((seat) => String(seat.seatNumber).padStart(2, '0')).join(', ')
              : 'Não registrados'}
          </dd>
        </div>
        {booking.notes && <div><dt>Observações</dt><dd>{booking.notes}</dd></div>}
      </dl>
    </details>
  );
}

function PassengerHistory({ passenger, now }) {
  return (
    <details className="manager-data-details">
      <summary>Histórico ({passenger.bookings.length})</summary>
      <div className="manager-passenger-history">
        {passenger.bookings.map((booking) => (
          <div className="manager-passenger-history__item" key={booking.id}>
            <strong>{booking.route}</strong>
            <span>{formatTravelDate(booking.date)} · {booking.departure}</span>
            <span>
              {paymentStatusLabels[getEffectivePaymentStatus(
                booking.paymentStatus,
                booking.paymentExpiresAt,
                now,
              )] ?? booking.paymentStatus}
            </span>
          </div>
        ))}
      </div>
    </details>
  );
}

function ManagerDataPage({ client, mode, onLogout }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(mode !== 'passengers');
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [search, setSearch] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [searchRequestKey, setSearchRequestKey] = useState(0);
  const [hasSearched, setHasSearched] = useState(false);
  const [dateFilter, setDateFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const searchInputRef = useRef(null);
  const isPassengersPage = mode === 'passengers';
  const activeSection = isPassengersPage
    ? (new URLSearchParams(location.search).get('focus') === 'search' ? 'search' : 'passengers')
    : 'reservations';

  useEffect(() => {
    if (isPassengersPage && searchRequestKey === 0) return undefined;

    let active = true;
    setLoading(true);
    setError('');
    getBookings(client.slug)
      .then((items) => {
        if (active) {
          setBookings(items);
          setError('');
        }
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [client.slug, isPassengersPage, searchRequestKey]);

  useEffect(() => {
    if (!bookings.some((booking) => (
      booking.paymentStatus === 'pending' && booking.paymentExpiresAt
    ))) {
      return undefined;
    }

    const intervalId = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(intervalId);
  }, [bookings]);

  useEffect(() => {
    if (new URLSearchParams(location.search).get('focus') === 'search') {
      searchInputRef.current?.focus();
    }
  }, [location.search]);

  const appliedSearch = isPassengersPage ? submittedSearch : search;
  const filteredBookings = useMemo(() => {
    const normalized = normalizeSearch(appliedSearch);
    const digits = normalizePhone(appliedSearch);
    return bookings.filter((booking) => {
      const matchesText = !normalized
        || normalizeSearch([
          booking.nome,
          booking.telefone,
          booking.route,
          booking.id,
        ].join(' ')).includes(normalized)
        || (digits.length > 0 && normalizePhone(booking.telefone).includes(digits));
      const matchesDate = !dateFilter || booking.date === dateFilter;
      const paymentStatus = getEffectivePaymentStatus(
        booking.paymentStatus,
        booking.paymentExpiresAt,
        now,
      );
      const matchesPayment = paymentFilter === 'all' || paymentStatus === paymentFilter;
      return matchesText && matchesDate && matchesPayment;
    });
  }, [appliedSearch, bookings, dateFilter, now, paymentFilter]);

  const passengerDirectory = useMemo(() => (
    makePassengerDirectory(filteredBookings)
  ), [filteredBookings]);

  const handleLogout = async () => {
    try {
      await signOutManager();
      sessionStorage.removeItem(MANAGER_SESSION_KEY);
      await onLogout();
      navigate('/login', { replace: true });
    } catch (logoutError) {
      setError(logoutError.message);
    }
  };

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    if (isPassengersPage) {
      setSubmittedSearch(search);
      setHasSearched(true);
      setSearchRequestKey((current) => current + 1);
    }
  };

  const clearPassengerSearch = () => {
    setSearch('');
    setSubmittedSearch('');
  };

  if (loading) {
    return (
      <div className="app-shell manager-app-shell">
        <ManagerTopBar client={client} onLogout={handleLogout} />
        <div className="manager-shell">
          <ManagerSidebar activeSection={activeSection} />
          <main className="manager-content">
            <LoadingScreen message="Carregando dados da empresa..." inline />
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell manager-app-shell">
      <ManagerTopBar client={client} onLogout={handleLogout} />
      <div className="manager-shell">
        <ManagerSidebar activeSection={activeSection} />
        <main className="manager-content manager-data-page">
          <header className="manager-page-heading">
          <div>
            <span className="manager-eyebrow">{client.name}</span>
            <SectionHeading
              as="h1"
              label={isPassengersPage ? 'Passageiros da empresa' : 'Reservas da empresa'}
              info="Dados consultados somente para a empresa vinculada ao gerente autenticado."
            >
              {isPassengersPage ? 'Passageiros' : 'Reservas'}
            </SectionHeading>
            <p>
              {isPassengersPage
                ? 'Consulte contatos e o histórico de viagens registrados em reservas.'
                : 'Pesquise reservas e consulte seus detalhes sem alterar os dados financeiros.'}
            </p>
          </div>
          <Link className="button button--secondary" to="/gerenciamento?section=trips">
            Abrir operação de viagens
          </Link>
          </header>

        <form className="manager-data-panel" aria-label="Filtros" onSubmit={handleSearchSubmit}>
          <label>
            Pesquisar por nome, telefone, rota ou código
            <input
              ref={searchInputRef}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={isPassengersPage ? 'Digite e clique em Buscar' : 'Digite para filtrar'}
            />
          </label>
          {isPassengersPage && (
            <div className="manager-data-panel__actions">
              <button className="button button--primary" type="submit">Buscar</button>
              {(search || submittedSearch) && (
                <button
                  className="button button--secondary"
                  type="button"
                  onClick={clearPassengerSearch}
                >
                  Limpar
                </button>
              )}
            </div>
          )}
          {!isPassengersPage && (
            <>
              <label>
                Data da viagem
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(event) => setDateFilter(event.target.value)}
                />
              </label>
              <label>
                Pagamento
                <select value={paymentFilter} onChange={(event) => setPaymentFilter(event.target.value)}>
                  <option value="all">Todos</option>
                  <option value="paid">Confirmado</option>
                  <option value="pending">Pendente</option>
                  <option value="failed">Falhou</option>
                  <option value="expired">Expirado</option>
                </select>
              </label>
            </>
          )}
        </form>

        {error && <ManagementError message={`Não foi possível carregar os dados: ${error}`} />}
        {!error && (isPassengersPage ? passengerDirectory.length === 0 : filteredBookings.length === 0) && (
          <section className="manager-data-empty" role="status">
            <strong>
              {isPassengersPage && !hasSearched
                ? 'Faça uma busca para consultar passageiros'
                : appliedSearch || dateFilter || paymentFilter !== 'all'
                  ? 'Nenhum resultado encontrado'
                  : 'Ainda não há dados para exibir'}
            </strong>
            <span>
              {isPassengersPage && !hasSearched
                ? 'Os passageiros serão carregados após clicar em Buscar.'
                : 'As informações desta área são formadas a partir das reservas registradas.'}
            </span>
          </section>
        )}

        {!error && !isPassengersPage && filteredBookings.length > 0 && (
          <section className="manager-data-panel manager-data-table-wrap" aria-label="Lista de reservas">
            <div className="manager-data-panel__heading">
              <h2>Reservas encontradas</h2>
              <span>{formatCountLabel(filteredBookings.length, 'reserva', 'reservas')}</span>
            </div>
            <table className="manager-data-table">
              <thead>
                <tr>
                  <th scope="col">Código</th>
                  <th scope="col">Passageiro</th>
                  <th scope="col">Viagem</th>
                  <th scope="col">Passageiros</th>
                  <th scope="col">Pagamento</th>
                  <th scope="col">Detalhes</th>
                </tr>
              </thead>
              <tbody>
                {filteredBookings.map((booking) => (
                  <tr key={booking.id}>
                    <td data-label="Código"><code>{booking.id.slice(0, 8)}</code></td>
                    <td data-label="Passageiro">
                      <strong>{booking.nome || 'Nome não informado'}</strong>
                      <span>{booking.telefone || 'Telefone não informado'}</span>
                    </td>
                    <td data-label="Viagem">
                      <strong>{booking.route}</strong>
                      <span>{formatTravelDate(booking.date)} · {booking.departure}</span>
                    </td>
                    <td data-label="Passageiros">{formatCountLabel(booking.passageiros, 'pessoa', 'pessoas')}</td>
                    <td data-label="Pagamento">
                      <strong>
                        {paymentStatusLabels[getEffectivePaymentStatus(
                          booking.paymentStatus,
                          booking.paymentExpiresAt,
                          now,
                        )] ?? booking.paymentStatus}
                      </strong>
                      <span>{formatCurrency(booking.paymentAmount ?? booking.price)}</span>
                    </td>
                    <td data-label="Detalhes"><ReservationDetails booking={booking} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {!error && isPassengersPage && passengerDirectory.length > 0 && (
          <section className="manager-passenger-list" aria-label="Lista de passageiros">
            {passengerDirectory.map((passenger) => {
              const contactUrl = getWhatsAppContactUrl(
                passenger.phone,
                `Olá, ${passenger.name || 'passageiro'}! Estou entrando em contato sobre suas viagens com ${client.name}.`,
              );
              return (
                <article className="manager-passenger-card" key={passenger.key}>
                  <div className="manager-passenger-card__identity">
                    <span className="manager-passenger-card__avatar" aria-hidden="true">
                      {(passenger.name || '?').slice(0, 1).toUpperCase()}
                    </span>
                    <div>
                      <h2>{passenger.name || 'Nome não informado'}</h2>
                      <p>{passenger.phone || 'Telefone não informado'}</p>
                    </div>
                  </div>
                  <div className="manager-passenger-card__metrics">
                    <span><strong>{passenger.tripCount}</strong> {passenger.tripCount === 1 ? 'viagem' : 'viagens'}</span>
                    <span><strong>{passenger.bookings.length}</strong> {passenger.bookings.length === 1 ? 'reserva' : 'reservas'}</span>
                    <span>Última: {formatTravelDate(passenger.bookings[0]?.date)}</span>
                  </div>
                  <div className="manager-passenger-card__actions">
                    {contactUrl && (
                      <a className="button button--secondary" href={contactUrl} target="_blank" rel="noopener noreferrer">
                        WhatsApp
                      </a>
                    )}
                    <PassengerHistory passenger={passenger} now={now} />
                  </div>
                </article>
              );
            })}
          </section>
        )}
        </main>
      </div>
    </div>
  );
}

export default ManagerDataPage;
