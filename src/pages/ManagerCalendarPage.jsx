import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import LoadingScreen from '../components/LoadingScreen';
import ManagementError from '../components/ManagementError';
import ManagerTopBar from '../components/ManagerTopBar';
import ManagerSidebar from '../components/ManagerSidebar';
import SectionHeading from '../components/SectionHeading';
import { getBookings, getManagerCancelledTrips } from '../data/bookingStorage';
import { getHistoryTrips, getSeatLayout } from '../data/bookingHistory';
import { getScheduleConfig, getTripsForDate } from '../data/scheduleStorage';
import { isTripDeparturePassed } from '../data/scheduleTime';
import { MANAGER_SESSION_KEY } from '../data/managerAuth';
import { signOutManager } from '../data/supabaseData';

const weekDays = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

function todayKey() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function parseDate(value) {
  return new Date(`${value}T12:00:00Z`);
}

function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

function shiftDate(value, days) {
  const date = parseDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return dateKey(date);
}

function startOfWeek(value) {
  const date = parseDate(value);
  const mondayOffset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - mondayOffset);
  return dateKey(date);
}

function startOfMonth(value) {
  return `${value.slice(0, 7)}-01`;
}

function shiftMonth(value, amount) {
  const date = parseDate(startOfMonth(value));
  date.setUTCMonth(date.getUTCMonth() + amount);
  return dateKey(date);
}

function getMonthDates(value) {
  const firstDay = parseDate(startOfMonth(value));
  const offset = (firstDay.getUTCDay() + 6) % 7;
  const firstCell = shiftDate(dateKey(firstDay), -offset);
  const lastDay = new Date(Date.UTC(
    firstDay.getUTCFullYear(),
    firstDay.getUTCMonth() + 1,
    0,
    12,
  ));
  const cellCount = Math.ceil((offset + lastDay.getUTCDate()) / 7) * 7;
  return Array.from({ length: cellCount }, (_, index) => shiftDate(firstCell, index));
}

function formatDate(value, options = { dateStyle: 'full' }) {
  return new Intl.DateTimeFormat('pt-BR', { ...options, timeZone: 'UTC' })
    .format(parseDate(value));
}

function getTripKindLabel(kind) {
  return {
    weekly: 'Regular',
    tour: 'Passeio',
    special: 'Especial',
  }[kind] ?? kind ?? 'Viagem';
}

function isActiveBooking(booking, now) {
  if (['paid', 'not_required'].includes(booking.paymentStatus)) return true;
  return booking.paymentStatus === 'pending'
    && booking.paymentExpiresAt
    && new Date(booking.paymentExpiresAt).getTime() > now;
}

function getActivePassengerCount(booking, now) {
  if (!isActiveBooking(booking, now)) return 0;
  if (booking.seats.length > 0) {
    return booking.seats.filter((seat) => !seat.releasedAt).length;
  }
  return Number(booking.passageiros) || 0;
}

function getOccupancyLabel(trip) {
  try {
    const layout = getSeatLayout(trip);
    return layout.capacity === null
      ? `${layout.occupiedCount} lugares ocupados · sem capacidade`
      : `${layout.occupiedCount}/${layout.capacity} lugares`;
  } catch (error) {
    return `Ocupação indisponível: ${error.message}`;
  }
}

function CalendarTripCard({ trip, cancelled, today }) {
  const now = Date.now();
  let seatLayout;
  let seatLayoutError = '';
  try {
    seatLayout = getSeatLayout(trip, now);
  } catch (error) {
    seatLayoutError = error.message;
  }
  const activeBookings = trip.bookings.filter((booking) => isActiveBooking(booking, now));
  const passengerCount = activeBookings.reduce(
    (total, booking) => total + getActivePassengerCount(booking, now),
    0,
  );
  const departurePassed = isTripDeparturePassed(trip.date, trip.departure);
  const status = cancelled
    ? 'Saída cancelada'
    : departurePassed
      ? 'Realizada pelo horário, sem cancelamento registrado'
      : 'Programada';

  return (
    <article className={`manager-calendar-trip${cancelled ? ' manager-calendar-trip--cancelled' : ''}`}>
      <div className="manager-calendar-trip__heading">
        <div>
          <strong>{trip.route}</strong>
          <span>{trip.departure} · {getTripKindLabel(trip.kind)}{trip.boatName ? ` · ${trip.boatName}` : ''}</span>
        </div>
        <span className="manager-calendar-trip__status">{status}</span>
      </div>
      <div className="manager-calendar-trip__summary">
        <span>{activeBookings.length} {activeBookings.length === 1 ? 'reserva ativa' : 'reservas ativas'}</span>
        <span>{passengerCount} {passengerCount === 1 ? 'passageiro' : 'passageiros'}</span>
        {seatLayoutError ? (
          <span className="manager-calendar-trip__error">Ocupação indisponível: {seatLayoutError}</span>
        ) : seatLayout.capacity === null ? (
          <span>Capacidade não registrada · {seatLayout.occupiedCount} lugares ocupados</span>
        ) : (
          <span>{seatLayout.occupiedCount} de {seatLayout.capacity} lugares ocupados</span>
        )}
      </div>
      {trip.bookings.length > 0 && (
        <details className="manager-calendar-trip__passengers">
          <summary>Consultar passageiros e reservas</summary>
          <ul>
            {trip.bookings.map((booking) => {
              const activeCount = getActivePassengerCount(booking, now);
              const paymentStatus = booking.paymentStatus === 'paid'
                ? 'Pagamento confirmado'
                : booking.paymentStatus === 'not_required'
                  ? 'Pagamento não requerido'
                  : booking.paymentStatus === 'pending'
                    ? 'Pagamento pendente'
                    : 'Reserva sem pagamento ativo';
              const activeSeats = booking.seats
                .filter((seat) => !seat.releasedAt)
                .map((seat) => seat.seatNumber)
                .sort((first, second) => first - second);
              const travelStatus = cancelled
                ? 'Saída cancelada'
                : departurePassed && activeCount > 0
                  ? 'Considerado viajado pelo horário'
                  : activeCount === 0
                    ? 'Sem passageiros ativos'
                    : 'Viagem futura';
              return (
                <li key={booking.id}>
                  <span>
                    <strong>{booking.nome || 'Passageiro sem nome'}</strong>
                    <small>{booking.id.slice(0, 8)} · {activeCount} {activeCount === 1 ? 'passageiro' : 'passageiros'}</small>
                  </span>
                  <span>
                    {paymentStatus} · {travelStatus}
                    {activeSeats.length > 0 && ` · lugares ${activeSeats.join(', ')}`}
                  </span>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      {departurePassed && !cancelled && trip.date === today && (
        <small className="manager-calendar-trip__rule">
          A viagem é considerada realizada pelo horário de partida; não há conferência manual de embarque.
        </small>
      )}
    </article>
  );
}

function ManagerCalendarPage({ client, onLogout }) {
  const navigate = useNavigate();
  const today = useMemo(() => todayKey(), []);
  const [view, setView] = useState('month');
  const [selectedDate, setSelectedDate] = useState(today);
  const [logoutError, setLogoutError] = useState('');
  const [calendarState, setCalendarState] = useState({
    schedule: null,
    bookings: [],
    cancellations: [],
    loading: true,
    error: '',
  });

  useEffect(() => {
    let active = true;
    Promise.all([
      getScheduleConfig(client),
      getBookings(client.slug),
      getManagerCancelledTrips(client.slug),
    ])
      .then(([schedule, bookings, cancellations]) => {
        if (active) {
          setCalendarState({
            schedule,
            bookings,
            cancellations,
            loading: false,
            error: '',
          });
        }
      })
      .catch((error) => {
        if (active) {
          setCalendarState((current) => ({
            ...current,
            loading: false,
            error: error.message,
          }));
        }
      });

    return () => {
      active = false;
    };
  }, [client]);

  const dates = useMemo(() => {
    if (view === 'day') return [selectedDate];
    if (view === 'week') {
      const firstDay = startOfWeek(selectedDate);
      return Array.from({ length: 7 }, (_, index) => shiftDate(firstDay, index));
    }
    return getMonthDates(selectedDate);
  }, [selectedDate, view]);

  const tripsByDate = useMemo(() => {
    const config = calendarState.schedule ?? {};
    const schedule = {
      weekly: Array.isArray(config.weekly) ? config.weekly : [],
      tours: Array.isArray(config.tours) ? config.tours : [],
      special: Array.isArray(config.special) ? config.special : [],
    };
    const bookingsByDate = new Map();
    calendarState.bookings.forEach((booking) => {
      const current = bookingsByDate.get(booking.date) ?? [];
      current.push(booking);
      bookingsByDate.set(booking.date, current);
    });

    return new Map(dates.map((date) => {
      const scheduledTrips = date >= today ? getTripsForDate(schedule, date) : [];
      const trips = getHistoryTrips(scheduledTrips, bookingsByDate.get(date) ?? [], date, today);
      const tripsByKey = new Map(trips.map((trip) => [trip.key, trip]));
      calendarState.cancellations
        .filter((cancellation) => cancellation.date === date)
        .forEach((cancellation) => {
          const key = [
            date,
            cancellation.kind,
            cancellation.tripId ?? `${cancellation.route}|${cancellation.departure}`,
          ].join('|');
          const existingTrip = tripsByKey.get(key);
          tripsByKey.set(key, {
            ...cancellation,
            ...existingTrip,
            key,
            date,
            bookings: existingTrip?.bookings ?? [],
            cancelled: true,
          });
        });
      return [date, [...tripsByKey.values()].sort((first, second) => (
        first.departure.localeCompare(second.departure)
        || first.route.localeCompare(second.route)
      ))];
    }));
  }, [
    calendarState.bookings,
    calendarState.cancellations,
    calendarState.schedule,
    dates,
    today,
  ]);

  const headingLabel = view === 'day'
    ? formatDate(selectedDate)
    : view === 'week'
      ? `${formatDate(dates[0], { day: 'numeric', month: 'short' })} – ${formatDate(dates[6], { day: 'numeric', month: 'long', year: 'numeric' })}`
      : formatDate(startOfMonth(selectedDate), { month: 'long', year: 'numeric' });

  const moveCalendar = (direction) => {
    if (view === 'month') setSelectedDate((current) => shiftMonth(current, direction));
    else if (view === 'week') setSelectedDate((current) => shiftDate(current, direction * 7));
    else setSelectedDate((current) => shiftDate(current, direction));
  };

  const tripsForDate = (date) => tripsByDate.get(date) ?? [];
  const handleLogout = async () => {
    setLogoutError('');
    try {
      await signOutManager();
      sessionStorage.removeItem(MANAGER_SESSION_KEY);
      onLogout();
      navigate('/login', { replace: true });
    } catch (error) {
      setLogoutError(error.message);
    }
  };

  if (calendarState.loading) {
    return (
      <div className="manager-app-shell">
        <ManagerTopBar client={client} onLogout={handleLogout} />
        <div className="manager-shell">
          <ManagerSidebar client={client} activeSection="calendar" onLogout={handleLogout} />
          <main className="manager-content">
            {logoutError && <ManagementError message={`Não foi possível sair da conta: ${logoutError}`} />}
            <LoadingScreen message="Carregando calendário da empresa..." inline />
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="manager-app-shell">
      <ManagerTopBar client={client} onLogout={handleLogout} />
      <div className="manager-shell">
        <ManagerSidebar client={client} activeSection="calendar" onLogout={handleLogout} />
        <main className="manager-content manager-calendar-page">
          {logoutError && <ManagementError message={`Não foi possível sair da conta: ${logoutError}`} />}
          <header className="manager-page-heading">
            <div>
              <span className="manager-eyebrow">{client.name}</span>
              <SectionHeading
                as="h1"
                label="Calendário operacional de viagens"
                info="Saídas programadas e reservas consultadas somente para a empresa vinculada ao gerente."
              >
                Calendário operacional
              </SectionHeading>
              <p>Consulte horários, destinos, reservas e ocupação cadastrada.</p>
            </div>
            <Link className="button button--secondary" to="/gerenciamento?section=trips">
              Abrir gestão de viagens
            </Link>
          </header>

          {calendarState.error && (
            <ManagementError message={`Não foi possível carregar o calendário: ${calendarState.error}`} />
          )}

          {!calendarState.error && (
            <>
              <section className="manager-calendar-controls" aria-label="Controles do calendário">
                <div className="manager-calendar-controls__views" role="group" aria-label="Visualização">
                  {[
                    ['day', 'Dia'],
                    ['week', 'Semana'],
                    ['month', 'Mês'],
                  ].map(([value, label]) => (
                    <button
                      className={view === value ? 'is-active' : ''}
                      type="button"
                      key={value}
                      aria-pressed={view === value}
                      onClick={() => setView(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="manager-calendar-controls__range">
                  <button type="button" aria-label="Período anterior" onClick={() => moveCalendar(-1)}>‹</button>
                  <strong>{headingLabel}</strong>
                  <button type="button" aria-label="Próximo período" onClick={() => moveCalendar(1)}>›</button>
                  <button type="button" onClick={() => setSelectedDate(today)}>Hoje</button>
                </div>
              </section>

              {view === 'month' ? (
                <section className="manager-calendar-month" aria-label="Calendário mensal">
                  {weekDays.map((day) => <span className="manager-calendar-month__weekday" key={day}>{day}</span>)}
                  {dates.map((date) => {
                    const isCurrentMonth = date.slice(0, 7) === selectedDate.slice(0, 7);
                    const trips = tripsForDate(date);
                    return (
                      <button
                        className={`manager-calendar-month__day${isCurrentMonth ? '' : ' is-outside'}${date === today ? ' is-today' : ''}`}
                        key={date}
                        type="button"
                        onClick={() => {
                          setSelectedDate(date);
                          setView('day');
                        }}
                      >
                        <strong>{parseDate(date).getUTCDate()}</strong>
                        {trips.length > 0 ? (
                          <span>{trips.length} {trips.length === 1 ? 'saída' : 'saídas'}</span>
                        ) : (
                          <span className="manager-calendar-month__empty">—</span>
                        )}
                        {trips.slice(0, 2).map((trip) => (
                          <small key={trip.key} title={`${trip.departure} · ${trip.route} · ${getOccupancyLabel(trip)}`}>
                            {trip.departure} · {trip.route} · {getOccupancyLabel(trip)}
                          </small>
                        ))}
                      </button>
                    );
                  })}
                </section>
              ) : view === 'week' ? (
                <section className="manager-calendar-week" aria-label="Calendário semanal">
                  {dates.map((date) => (
                    <div className="manager-calendar-week__day" key={date}>
                      <button
                        className={`manager-calendar-week__heading${date === today ? ' is-today' : ''}`}
                        type="button"
                        onClick={() => {
                          setSelectedDate(date);
                          setView('day');
                        }}
                      >
                        <span>{weekDays[(parseDate(date).getUTCDay() + 6) % 7]}</span>
                        <strong>{parseDate(date).getUTCDate()}</strong>
                      </button>
                      {tripsForDate(date).length === 0 ? (
                        <p>Sem saídas</p>
                      ) : (
                        tripsForDate(date).map((trip) => (
                          <div className="manager-calendar-week__trip" key={trip.key}>
                            <strong>{trip.departure} · {trip.route}</strong>
                            <span>{trip.cancelled ? 'Cancelada' : `${trip.bookings.length} reservas · ${getOccupancyLabel(trip)}`}</span>
                          </div>
                        ))
                      )}
                    </div>
                  ))}
                </section>
              ) : (
                <section className="manager-calendar-day" aria-label={`Saídas de ${formatDate(selectedDate)}`}>
                  <h2>{formatDate(selectedDate)}</h2>
                  {tripsForDate(selectedDate).length === 0 ? (
                    <p className="manager-data-empty">Nenhuma saída ou reserva registrada nesta data.</p>
                  ) : (
                    tripsForDate(selectedDate).map((trip) => (
                      <CalendarTripCard
                        key={trip.key}
                        trip={trip}
                        cancelled={trip.cancelled}
                        today={today}
                      />
                    ))
                  )}
                </section>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default ManagerCalendarPage;
