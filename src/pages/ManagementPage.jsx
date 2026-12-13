import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AccountMenu from '../components/AccountMenu';
import BrandFooter from '../components/BrandFooter';
import CancellationManagement from '../components/CancellationManagement';
import ManagementError from '../components/ManagementError';
import LoadingScreen from '../components/LoadingScreen';
import PromotionManagement from '../components/PromotionManagement';
import SectionHeading from '../components/SectionHeading';
import { MANAGER_SESSION_KEY } from '../data/managerAuth';
import {
  getScheduleConfig,
  getTripsForDate,
  saveScheduleConfig,
} from '../data/scheduleStorage';
import {
  getScheduleTypeImage,
  removeLegacyTripImages,
} from '../data/scheduleTypeImages';
import { formatTripTime } from '../data/scheduleTime';
import {
  getBookings,
  recordManagerPaidSeat,
} from '../data/bookingStorage';
import { getHistoryTrips, getSeatLayout } from '../data/bookingHistory';
import { findNextHistoryTrip } from '../data/nextHistoryTrip';
import { getBoats, addBoat as createBoat } from '../data/boatStorage';
import {
  getMercadoPagoAccountStatus,
  startMercadoPagoConnection,
} from '../data/mercadoPago';
import {
  hasManagerGoogleIdentity,
  linkManagerGoogleIdentity,
  saveManagerPrimaryColor,
  saveManagerWhatsAppNumber,
  signOutManager,
} from '../data/supabaseData';
import { DEFAULT_PRIMARY_COLOR, normalizePrimaryColor } from '../data/primaryColor';
import {
  formatWhatsAppNumberForInput,
  getWhatsAppContactUrl,
  normalizeWhatsAppNumber,
} from '../data/whatsapp';
import {
  EXPENSE_CATEGORIES,
  getExpenses,
  getExpenseAmountForDate,
  getExpenseOccurrences,
  getNextMonthStartDate,
  scheduleExpenseAmountAdjustment,
  saveExpenses,
} from '../data/expenseStorage';
import {
  formatBrazilianPhone,
  formatCurrencyInput,
  formatCurrencyValue,
  parseCurrencyValue,
} from '../data/inputMasks';
import {
  MAX_TRIP_IMAGE_INPUT_SIZE_BYTES,
  MAX_TRIP_IMAGE_SIZE_BYTES,
  TRIP_IMAGE_ACCEPT,
  removeTripImages,
  uploadScheduleTypeImage,
} from '../data/tripImageStorage';

const WEEK_DAYS = [
  { value: 0, label: 'Dom' },
  { value: 1, label: 'Seg' },
  { value: 2, label: 'Ter' },
  { value: 3, label: 'Qua' },
  { value: 4, label: 'Qui' },
  { value: 5, label: 'Sex' },
  { value: 6, label: 'Sáb' },
];

const SECTIONS = {
  weekly: { title: 'Horários fixos semanais', singular: 'horário semanal' },
  tours: { title: 'Passeios', singular: 'passeio' },
  special: { title: 'Datas especiais', singular: 'viagem especial' },
};

function createId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function todayValue() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function toDateInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatBookingDate(date) {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'full',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
}

function formatShortBookingDate(date) {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
}

function getScheduleTrips(config, date) {
  if (!config) return [];
  return getTripsForDate({
    weekly: Array.isArray(config.weekly) ? config.weekly : [],
    tours: Array.isArray(config.tours) ? config.tours : [],
    special: Array.isArray(config.special) ? config.special : [],
  }, date);
}

function TripForm({
  section,
  boats,
  trip: initialTrip,
  onSubmit,
  onCancel,
}) {
  const [error, setError] = useState('');
  const [selectedBoatId, setSelectedBoatId] = useState(
    initialTrip?.boatId
      ?? boats.find((boat) => boat.name === initialTrip?.boatName)?.id
      ?? boats[0]?.id
      ?? '',
  );
  const [trip, setTrip] = useState({
    date: initialTrip?.date ?? '',
    origin: initialTrip?.route?.split(' → ')[0] ?? '',
    destination: initialTrip?.route?.split(' → ').slice(1).join(' → ') ?? '',
    departure: initialTrip?.departure ?? '07:00',
    price: formatCurrencyValue(initialTrip?.price ?? ''),
    daysOfWeek: initialTrip?.daysOfWeek ?? [],
  });
  const selectedBoat = boats.find((boat) => boat.id === selectedBoatId);

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!selectedBoat) {
      setError('Selecione uma embarcação cadastrada.');
      return;
    }

    if (section !== 'special' && trip.daysOfWeek.length === 0) {
      setError('Selecione pelo menos um dia da semana.');
      return;
    }

    setError('');
    onSubmit({
      ...initialTrip,
      ...trip,
      id: initialTrip?.id ?? createId(),
      route: `${trip.origin.trim()} → ${trip.destination.trim()}`,
      boatId: selectedBoat.id,
      boatName: selectedBoat.name,
      capacity: selectedBoat.capacity,
      price: trip.price.trim(),
      ...(section === 'special' ? {} : { daysOfWeek: trip.daysOfWeek }),
    });
  };

  const update = (field, value) => setTrip((current) => ({ ...current, [field]: value }));

  return (
    <form className="management-form" onSubmit={handleSubmit}>
      {section === 'special' && (
        <label>
          Data
          <input
            type="date"
            min={todayValue()}
            value={trip.date}
            onChange={(event) => update('date', event.target.value)}
            required
          />
        </label>
      )}

      <div className="form-row">
        <label>
          Origem
          <input value={trip.origin} onChange={(event) => update('origin', event.target.value)} required />
        </label>
        <label>
          Destino
          <input value={trip.destination} onChange={(event) => update('destination', event.target.value)} required />
        </label>
      </div>

      <div className="form-row management-trip__settings">
        <label>
          Horário
          <input
            type="time"
            value={trip.departure}
            onChange={(event) => update('departure', event.target.value)}
            required
          />
        </label>
        <label>
          Valor
          <input
            type="text"
            inputMode="decimal"
            value={trip.price}
            onChange={(event) => update('price', formatCurrencyInput(event.target.value))}
            placeholder="R$ 0,00"
            required
          />
        </label>
        <label>
          Embarcação
          {boats.length > 1 ? (
            <select
              value={selectedBoatId}
              onChange={(event) => setSelectedBoatId(event.target.value)}
              required
            >
              {boats.map((boat) => (
                <option value={boat.id} key={boat.id}>{boat.name}</option>
              ))}
            </select>
          ) : (
            <input value={selectedBoat?.name ?? ''} readOnly aria-readonly="true" />
          )}
        </label>
        <label>
          Capacidade
          <input
            value={selectedBoat ? `${selectedBoat.capacity} passageiros` : ''}
            readOnly
            aria-readonly="true"
          />
        </label>
      </div>

      {section !== 'special' && (
        <fieldset className="weekday-picker">
          <legend>Dias disponíveis</legend>
          <div className="weekday-options">
            {WEEK_DAYS.map((day) => (
              <label className="weekday-option" key={day.value}>
                <input
                  type="checkbox"
                  checked={trip.daysOfWeek.includes(day.value)}
                  onChange={(event) => {
                    const daysOfWeek = event.target.checked
                      ? [...trip.daysOfWeek, day.value].sort()
                      : trip.daysOfWeek.filter((value) => value !== day.value);
                    update('daysOfWeek', daysOfWeek);
                  }}
                />
                {day.label}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {error && <ManagementError message={error} />}

      <div className="dialog-actions">
        <button className="button button--secondary" type="button" onClick={onCancel}>
          Cancelar
        </button>
        <button className="button button--primary" type="submit">
          {initialTrip ? 'Salvar alterações' : 'Adicionar'}
        </button>
      </div>
    </form>
  );
}

function BoatForm({ onSubmit, onCancel }) {
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('1');
  const [contactPhone, setContactPhone] = useState('');

  const handleSubmit = (event) => {
    event.preventDefault();
    onSubmit({
      name: name.trim(),
      capacity: Number(capacity),
      contactPhone: formatBrazilianPhone(contactPhone),
    });
  };

  return (
    <form className="management-form" onSubmit={handleSubmit}>
      <label>
        Nome do barco
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Ex: Guará I"
          required
        />
      </label>
      <label>
        Telefone de contato
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={contactPhone}
          onChange={(event) => setContactPhone(formatBrazilianPhone(event.target.value))}
          placeholder="(00) 00000-0000"
        />
      </label>
      <label>
        Capacidade máxima de passageiros
        <div className="passenger-control" aria-label="Capacidade máxima do barco">
          <button
            className="passenger-control__button"
            type="button"
            aria-label="Diminuir capacidade"
            disabled={Number(capacity) <= 1}
            onClick={() => setCapacity(String(Math.max(1, Number(capacity) - 1)))}
          >
            -
          </button>
          <output className="passenger-control__value" aria-live="polite">{capacity}</output>
          <button
            className="passenger-control__button"
            type="button"
            aria-label="Aumentar capacidade"
            disabled={Number(capacity) >= 1000}
            onClick={() => setCapacity(String(Number(capacity) + 1))}
          >
            +
          </button>
        </div>
      </label>
      <div className="dialog-actions">
        <button className="button button--secondary" type="button" onClick={onCancel}>
          Cancelar
        </button>
        <button className="button button--primary" type="submit">
          Salvar barco
        </button>
      </div>
    </form>
  );
}

function ExpenseForm({ onSubmit }) {
  const [error, setError] = useState('');
  const [expense, setExpense] = useState({
    date: todayValue(),
    category: 'combustivel',
    description: '',
    amount: '',
    recurring: false,
  });

  const handleSubmit = (event) => {
    event.preventDefault();
    const amount = parseCurrencyValue(expense.amount);
    if (amount === null || amount < 0.01) {
      setError('Informe um valor válido, maior que zero.');
      return;
    }

    onSubmit({
      ...expense,
      id: createId(),
      amount,
      description: expense.description.trim(),
    });
  };

  const update = (field, value) => {
    setError('');
    setExpense((current) => ({ ...current, [field]: value }));
  };

  return (
    <form className="management-form" onSubmit={handleSubmit}>
      <label>
        Data da despesa
        <input
          type="date"
          value={expense.date}
          onChange={(event) => update('date', event.target.value)}
          required
        />
      </label>

      <div className="form-row">
        <label>
          Categoria
          <select
            value={expense.category}
            onChange={(event) => update('category', event.target.value)}
          >
            {EXPENSE_CATEGORIES.map((category) => (
              <option value={category.value} key={category.value}>{category.label}</option>
            ))}
          </select>
        </label>
        <label>
          Valor
          <input
            type="text"
            inputMode="decimal"
            value={expense.amount}
            onChange={(event) => update('amount', formatCurrencyInput(event.target.value))}
            placeholder="R$ 0,00"
            aria-invalid={Boolean(error)}
            required
          />
        </label>
      </div>

      <label>
        Descrição
        <input
          value={expense.description}
          onChange={(event) => update('description', event.target.value)}
          placeholder="Ex: abastecimento da embarcação"
          required
        />
      </label>

      {error && <ManagementError message={error} />}

      <label className="expense-recurring-option">
        <input
          type="checkbox"
          checked={expense.recurring}
          onChange={(event) => update('recurring', event.target.checked)}
        />
        Despesa recorrente (contabilizar uma vez por mês, até ser removida)
      </label>

      <div className="dialog-actions">
        <button className="button button--primary" type="submit">
          Adicionar
        </button>
      </div>
    </form>
  );
}

function ExpenseAmountAdjustment({ expense, effectiveDate, currentDate, onSave }) {
  const scheduledAdjustment = (expense.amountAdjustments ?? []).find(
    (adjustment) => adjustment.effectiveDate === effectiveDate,
  );
  const currentAmount = getExpenseAmountForDate(expense, currentDate);
  const nextAmount = getExpenseAmountForDate(expense, effectiveDate);
  const [isEditing, setIsEditing] = useState(false);
  const [amount, setAmount] = useState(() => formatCurrencyValue(
    scheduledAdjustment?.amount ?? nextAmount,
  ));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleToggle = () => {
    setError('');
    if (!isEditing) {
      setAmount(formatCurrencyValue(scheduledAdjustment?.amount ?? nextAmount));
    }
    setIsEditing((current) => !current);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const parsedAmount = parseCurrencyValue(amount);
    if (parsedAmount === null || parsedAmount < 0.01) {
      setError('Informe um valor válido, maior que zero.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onSave(expense.id, effectiveDate, Math.round(parsedAmount * 100) / 100);
      setIsEditing(false);
    } catch (saveError) {
      setError(`Não foi possível salvar o reajuste: ${saveError.message}`);
    } finally {
      setSaving(false);
    }
  };

  const effectiveMonth = new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${effectiveDate}T12:00:00Z`));

  return (
    <div className="management-expense-adjustment">
      <span>Valor neste mês: {formatCurrencyValue(currentAmount)}</span>
      {scheduledAdjustment && (
        <span>
          Valor a partir de {effectiveMonth}: {formatCurrencyValue(scheduledAdjustment.amount)}
        </span>
      )}
      <button
        className="button button--secondary management-expense-adjustment__toggle"
        type="button"
        aria-expanded={isEditing}
        onClick={handleToggle}
      >
        {scheduledAdjustment ? 'Alterar reajuste do próximo mês' : 'Reajustar para o próximo mês'}
      </button>
      {isEditing && (
        <form className="management-expense-adjustment__form" onSubmit={handleSubmit}>
          <label>
            Novo valor a partir de {effectiveMonth}
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(formatCurrencyInput(event.target.value))}
              placeholder="R$ 0,00"
              aria-invalid={Boolean(error)}
              disabled={saving}
              required
            />
          </label>
          <small>
            Este mês continua com {formatCurrencyValue(currentAmount)}.
          </small>
          {error && <ManagementError message={error} />}
          <div className="management-expense-adjustment__actions">
            <button className="button button--primary" type="submit" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar reajuste'}
            </button>
            <button
              className="button button--secondary"
              type="button"
              onClick={handleToggle}
              disabled={saving}
            >
              Fechar
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function formatWeekdays(days) {
  return WEEK_DAYS.filter((day) => days.includes(day.value))
    .map((day) => day.label)
    .join(', ');
}

function ConnectionStatus({ connected }) {
  return (
    <span className={`management-settings-status management-settings-status--${connected ? 'connected' : 'disconnected'}`}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        {connected
          ? <path d="m5 12 4 4L19 6" />
          : <path d="m6 6 12 12M18 6 6 18" />}
      </svg>
      {connected ? 'Conectado' : 'Desconectado'}
    </span>
  );
}

function ManagementTopBar({ client, onLogout }) {
  return (
    <header className="topbar">
      <div className="container topbar__inner management-topbar__inner">
        <Link className="brand" to="/">
          <span className="brand__mark">⚓︎</span>
          <span>Táxi Náutico</span>
        </Link>
        <nav className="nav management-nav" aria-label="Navegação do gerente">
          <Link className="management-nav__dashboard" to="/gerenciamento/dashboard">
            Dashboard
          </Link>
          <AccountMenu name={client.name} onSignOut={onLogout} />
        </nav>
      </div>
    </header>
  );
}

function ManagementBottomNavigation({
  disabled = false,
  bookingError = false,
  onHome,
  onTrips,
  onSearch,
}) {
  return (
    <nav className="management-shortcuts" aria-label="Seções do gerenciamento">
      <button
        className="management-shortcut dashboard-bottom-nav__active"
        type="button"
        aria-current="page"
        onClick={onHome}
        disabled={disabled}
      >
        <span className="management-shortcut__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1V10Z" />
          </svg>
        </span>
        <span className="management-shortcut__title">Início</span>
        <span>Voltar ao início do gerenciamento</span>
        <span className="management-shortcut__action">
          Início <span aria-hidden="true">→</span>
        </span>
      </button>
      <button
        className="management-shortcut"
        type="button"
        onClick={onTrips}
        disabled={disabled || bookingError}
      >
        <span className="management-shortcut__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            <path d="m3 16 2.2 4h13.6l2.2-4-9-5-9 5Z" />
            <path d="M12 11V4m-3 3 3-3 3 3M5 16h14M8 20l-1 2m9-2 1 2" />
          </svg>
        </span>
        <span className="management-shortcut__title">Viagens</span>
        <span>Consultar passageiros</span>
        <span className="management-shortcut__action">
          Ver reservas <span aria-hidden="true">→</span>
        </span>
      </button>
      <button
        className="management-shortcut"
        type="button"
        onClick={onSearch}
        disabled={disabled || bookingError}
      >
        <span className="management-shortcut__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path d="m16 16 4.5 4.5" />
          </svg>
        </span>
        <span className="management-shortcut__title">Pesquisar</span>
        <span>Consultar passagens pelo nome</span>
        <span className="management-shortcut__action">
          Pesquisar <span aria-hidden="true">→</span>
        </span>
      </button>
      <Link className="management-shortcut" to="/gerenciamento/dashboard">
        <span className="management-shortcut__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            <path d="M4 19V5m0 14h17" />
            <path d="m7 15 4-4 3 2 5-6" />
            <circle cx="7" cy="15" r="1" />
            <circle cx="11" cy="11" r="1" />
            <circle cx="14" cy="13" r="1" />
            <circle cx="19" cy="7" r="1" />
          </svg>
        </span>
        <span className="management-shortcut__title">Dashboard</span>
      </Link>
    </nav>
  );
}

function ManagementRegistrationInfo({ label, children }) {
  return (
    <details className="management-registration-info">
      <summary
        className="section-info__trigger"
        aria-label={`Mostrar informação sobre ${label}`}
      >
        <svg className="section-info__icon" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5" />
          <circle className="section-info__icon-dot" cx="12" cy="7.5" r="0.7" />
        </svg>
      </summary>
      <span className="management-registration-info__content" role="tooltip">
        {children}
      </span>
    </details>
  );
}

function ManagementRegistrationStatus({ registered }) {
  if (registered === null) return null;

  const statusLabel = registered ? 'Cadastrado' : 'Não cadastrado';

  return (
    <span
      className={`management-settings-status management-registration-grid__status management-settings-status--${
        registered ? 'connected' : 'disconnected'
      }`}
      role="img"
      aria-label={statusLabel}
    >
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        {registered
          ? <path d="m5 12 4 4L19 6" />
          : <path d="m6 6 12 12M18 6 6 18" />}
      </svg>
    </span>
  );
}

function ManagementRegistrationOptions({
  onOpenBoats,
  onOpenTrips,
  onOpenExpenses,
  hasRegisteredBoat,
  hasRegisteredTripType,
}) {
  return (
    <div className="management-registration-grid">
      <div className="management-registration-option">
        <button
          className="management-registration-grid__button"
          type="button"
          onClick={onOpenBoats}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="m3 15 2.2 4h13.6l2.2-4-9-5-9 5Z" />
            <path d="M12 10V4m-3 3 3-3 3 3M5 15h14" />
          </svg>
          <span>Barcos</span>
        </button>
        <ManagementRegistrationStatus registered={hasRegisteredBoat} />
      </div>
      <div className="management-registration-option">
        <button
          className="management-registration-grid__button"
          type="button"
          onClick={onOpenTrips}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="m3 15 2.2 4h13.6l2.2-4-9-5-9 5Z" />
            <path d="M12 10V4m-3 3 3-3 3 3M5 15h14M7 20l-1 2m11-2 1 2" />
          </svg>
          <span>Cadastro de viagens</span>
        </button>
        <ManagementRegistrationStatus registered={hasRegisteredTripType} />
        <ManagementRegistrationInfo label="Cadastro de viagens">
          Horários fixos, passeios e datas especiais.
        </ManagementRegistrationInfo>
      </div>
      <div className="management-registration-option">
        <button
          className="management-registration-grid__button"
          type="button"
          onClick={onOpenExpenses}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21V3Z" />
            <path d="M9 8h6m-6 4h6m-6 4h3" />
          </svg>
          <span>Despesas</span>
        </button>
        <ManagementRegistrationInfo label="Despesas">
          Consultar e cadastrar despesas.
        </ManagementRegistrationInfo>
      </div>
    </div>
  );
}

function ManagementTripRegistrationOptions({ onOpenCategory }) {
  return (
    <div className="management-registration-grid">
      <button
        className="management-registration-grid__button"
        type="button"
        onClick={() => onOpenCategory('weekly')}
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3.5" y="5" width="17" height="16" rx="2" />
          <path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17M8 13h3m-3 4h3m3-4h2m-2 4h2" />
        </svg>
        <span>Horários fixos</span>
      </button>
      <button
        className="management-registration-grid__button"
        type="button"
        onClick={() => onOpenCategory('tours')}
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="m3 15 2.2 4h13.6l2.2-4-9-5-9 5Z" />
          <path d="M12 10V4m-3 3 3-3 3 3M5 15h14M7 20l-1 2m11-2 1 2" />
        </svg>
        <span>Passeios</span>
      </button>
      <button
        className="management-registration-grid__button"
        type="button"
        onClick={() => onOpenCategory('special')}
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3.5" y="5" width="17" height="16" rx="2" />
          <path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17" />
          <path d="m12 12 1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3-1.7-1.6 2.3-.3 1-2.1Z" />
        </svg>
        <span>Datas especiais</span>
      </button>
    </div>
  );
}

function ManagementPage({ client, onLogout, onClientUpdate }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const dialogRef = useRef(null);
  const typeImageInputRefs = useRef({});
  const [dialog, setDialog] = useState(null);
  const [state, setState] = useState({ config: null, error: '', loading: true });
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);
  const [savingTypeImage, setSavingTypeImage] = useState('');
  const [expenseState, setExpenseState] = useState({ expenses: [], error: '', loading: true });
  const [bookingState, setBookingState] = useState({ bookings: [], error: '', loading: true });
  const [boatState, setBoatState] = useState({ boats: [], error: '', loading: true });
  const [historyMode, setHistoryMode] = useState('trip');
  const [historyDate, setHistoryDate] = useState('');
  const [historyCalendarMonth, setHistoryCalendarMonth] = useState(() => {
    const date = new Date();
    return new Date(date.getFullYear(), date.getMonth(), 1);
  });
  const [selectedHistoryTripKey, setSelectedHistoryTripKey] = useState('');
  const [bookingNameSearch, setBookingNameSearch] = useState('');
  const [searchedBookingName, setSearchedBookingName] = useState('');
  const [manualCustomerName, setManualCustomerName] = useState('');
  const [manualPaymentType, setManualPaymentType] = useState('');
  const [isRecordingManualPayment, setIsRecordingManualPayment] = useState(false);
  const [mercadoPagoState, setMercadoPagoState] = useState({
    connected: false,
    accountId: null,
    loading: true,
    error: '',
  });
  const [googleState, setGoogleState] = useState({ linked: false, loading: true, error: '' });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const seatBoardRef = useRef(null);
  const [primaryColor, setPrimaryColor] = useState(
    () => normalizePrimaryColor(client.primaryColor ?? DEFAULT_PRIMARY_COLOR),
  );
  const [primaryColorState, setPrimaryColorState] = useState({
    saving: false,
    error: '',
    message: '',
  });

  useEffect(() => {
    if (selectedHistoryTripKey) {
      seatBoardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [selectedHistoryTripKey]);
  const [whatsappNumber, setWhatsAppNumber] = useState(
    () => formatWhatsAppNumberForInput(client.whatsappNumber),
  );
  const [whatsappState, setWhatsAppState] = useState({
    saving: false,
    error: '',
    message: '',
  });
  const nextScheduledTrip = useMemo(
    () => findNextHistoryTrip(
      state.config,
      bookingState.bookings,
      todayValue(),
      new Date(),
      getScheduleTrips,
    ),
    [state.config, bookingState.bookings],
  );

  const closeManagementDialog = () => {
    setDialog(null);
    setHistoryMode('trip');
    setHistoryDate('');
    setSelectedHistoryTripKey('');
    setBookingNameSearch('');
    setSearchedBookingName('');
    setError('');
    setMessage('');
  };

  const openRegistrationPage = () => {
    setError('');
    setMessage('');
    setDialog({ mode: 'registration' });
  };

  const openTripRegistration = () => {
    setError('');
    setMessage('');
    setDialog({ mode: 'trip-categories' });
  };

  const returnToManagementHome = () => {
    closeManagementDialog();
  };

  const openBookingHistory = (mode) => {
    setHistoryMode(mode);
    setHistoryDate('');
    setSelectedHistoryTripKey('');
    setBookingNameSearch('');
    setSearchedBookingName('');
    setError('');
    setMessage('');
    setDialog({ mode: 'bookings' });
  };

  const openNextScheduledTrip = () => {
    if (!nextScheduledTrip) return;

    const tripDate = new Date(`${nextScheduledTrip.date}T12:00:00`);
    setHistoryMode('trip');
    setHistoryDate(nextScheduledTrip.date);
    setHistoryCalendarMonth(new Date(tripDate.getFullYear(), tripDate.getMonth(), 1));
    setSelectedHistoryTripKey(nextScheduledTrip.key);
    setBookingNameSearch('');
    setSearchedBookingName('');
    setError('');
    setMessage('');
    setDialog({ mode: 'bookings' });
  };

  useEffect(() => {
    const section = searchParams.get('section');
    if (!section) return;

    if (section === 'registration') setDialog({ mode: 'registration' });
    if (section === 'trips') openBookingHistory('trip');
    if (section === 'search') openBookingHistory('name');
    if (section === 'expenses') setDialog({ mode: 'expenses' });

    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  const openSettingsDialog = (mode) => {
    setError('');
    setMessage('');
    setDialog({ mode });
  };

  const goBackInHistory = () => {
    if (selectedHistoryTripKey) {
      setSelectedHistoryTripKey('');
      return;
    }
    if (historyDate) {
      setHistoryDate('');
    }
  };

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      getScheduleConfig(client),
      getExpenses(client.slug),
      getBookings(client.slug),
      getBoats(client.slug),
    ]).then(([scheduleResult, expenseResult, bookingResult, boatResult]) => {
      if (!active) return;
      setState(scheduleResult.status === 'fulfilled'
        ? { config: scheduleResult.value, error: '', loading: false }
        : { config: null, error: scheduleResult.reason.message, loading: false });
      setExpenseState(expenseResult.status === 'fulfilled'
        ? { expenses: expenseResult.value, error: '', loading: false }
        : { expenses: [], error: expenseResult.reason.message, loading: false });
      setBookingState(bookingResult.status === 'fulfilled'
        ? { bookings: bookingResult.value, error: '', loading: false }
        : { bookings: [], error: bookingResult.reason.message, loading: false });
      setBoatState(boatResult.status === 'fulfilled'
        ? { boats: boatResult.value, error: '', loading: false }
        : { boats: [], error: boatResult.reason.message, loading: false });
    });

    return () => {
      active = false;
    };
  }, [client.slug]);

  useEffect(() => {
    let active = true;
    const callbackResult = new URLSearchParams(window.location.search).get('mercadopago');
    if (callbackResult) {
      window.history.replaceState({}, '', window.location.pathname);
      if (callbackResult === 'connected') {
        setMessage('Conta do Mercado Pago conectada.');
      } else {
        setError('Não foi possível conectar a conta do Mercado Pago. Tente novamente.');
      }
    }

    getMercadoPagoAccountStatus()
      .then((status) => {
        if (active) {
          setMercadoPagoState({ ...status, loading: false, error: '' });
        }
      })
      .catch((statusError) => {
        if (active) {
          setMercadoPagoState({
            connected: false,
            accountId: null,
            loading: false,
            error: statusError.message,
          });
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    hasManagerGoogleIdentity()
      .then((linked) => {
        if (active) setGoogleState({ linked, loading: false, error: '' });
      })
      .catch((identityError) => {
        if (active) {
          setGoogleState({
            linked: false,
            loading: false,
            error: identityError.message,
          });
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const element = dialogRef.current;
    if (!element) return;

    if (dialog && !element.open) {
      element.showModal();
    } else if (!dialog && element.open) {
      element.close();
    }
  }, [dialog]);

  const handleManualPaidSeatSubmit = async (event) => {
    event.preventDefault();
    if (dialog?.mode !== 'manual-seat') return;

    setError('');
    setIsRecordingManualPayment(true);
    try {
      await recordManagerPaidSeat(
        client.slug,
        dialog.trip,
        dialog.seatNumber,
        manualCustomerName.trim(),
        manualPaymentType || null,
      );
      const bookings = await getBookings(client.slug);
      setBookingState({ bookings, error: '', loading: false });
      setMessage(`O lugar ${String(dialog.seatNumber).padStart(2, '0')} foi confirmado como pago.`);
      setDialog({ mode: 'bookings' });
    } catch (saveError) {
      setError(`Não foi possível confirmar o pagamento: ${saveError.message}`);
    } finally {
      setIsRecordingManualPayment(false);
    }
  };

  const handleLogout = async () => {
    try {
      await signOutManager();
    } catch (logoutError) {
      setError(`Não foi possível encerrar a sessão: ${logoutError.message}`);
      return;
    }
    sessionStorage.removeItem(MANAGER_SESSION_KEY);
    onLogout();
    navigate('/login', { replace: true });
  };

  const handleSavePrimaryColor = async () => {
    const normalizedColor = normalizePrimaryColor(primaryColor);
    setPrimaryColorState({ saving: true, error: '', message: '' });
    try {
      await saveManagerPrimaryColor(client.slug, normalizedColor);
      onClientUpdate({ ...client, primaryColor: normalizedColor });
      setPrimaryColor(normalizedColor);
      setPrimaryColorState({
        saving: false,
        error: '',
        message: 'Cor principal salva na página do cliente.',
      });
    } catch (saveError) {
      setPrimaryColorState({
        saving: false,
        error: `Não foi possível salvar a cor principal: ${saveError.message}`,
        message: '',
      });
    }
  };

  const handleSaveWhatsAppNumber = async () => {
    const normalizedNumber = normalizeWhatsAppNumber(whatsappNumber);
    if (whatsappNumber.trim() && !normalizedNumber) {
      setWhatsAppState({
        saving: false,
        error: 'Informe um número com DDD, ou inclua + e o código do país.',
        message: '',
      });
      return;
    }

    setWhatsAppState({ saving: true, error: '', message: '' });
    try {
      await saveManagerWhatsAppNumber(client.slug, normalizedNumber);
      onClientUpdate({ ...client, whatsappNumber: normalizedNumber });
      setWhatsAppNumber(formatWhatsAppNumberForInput(normalizedNumber));
      setWhatsAppState({
        saving: false,
        error: '',
        message: normalizedNumber
          ? 'WhatsApp salvo e disponível na página do cliente.'
          : 'Número do WhatsApp removido da página do cliente.',
      });
    } catch (saveError) {
      setWhatsAppState({
        saving: false,
        error: `Não foi possível salvar o WhatsApp: ${saveError.message}`,
        message: '',
      });
    }
  };

  const connectMercadoPago = async () => {
    setError('');
    try {
      const authorizationUrl = await startMercadoPagoConnection();
      window.location.assign(authorizationUrl);
    } catch (connectionError) {
      setError(`Não foi possível iniciar a conexão com o Mercado Pago: ${connectionError.message}`);
    }
  };

  const connectGoogle = async () => {
    setError('');
    try {
      await linkManagerGoogleIdentity();
    } catch (identityError) {
      setError(`Não foi possível vincular o Google: ${identityError.message}`);
    }
  };

  const addTrip = (section, trip) => {
    setState((current) => ({
      ...current,
      config: {
        ...current.config,
        [section]: [...current.config[section], trip],
      },
    }));
    setMessage('Cadastro atualizado. Salve para aplicar os horários.');
    setError('');
    setDialog({ mode: 'category', section });
  };

  const updateTrip = (section, trip) => {
    setState((current) => ({
      ...current,
      config: {
        ...current.config,
        [section]: current.config[section].map((item) => (
          item.id === trip.id ? trip : item
        )),
      },
    }));
    setMessage('Cadastro atualizado. Salve para aplicar os horários.');
    setError('');
    setDialog({ mode: 'category', section });
  };

  const removeTrip = (section, tripId) => {
    setState((current) => ({
      ...current,
      config: {
        ...current.config,
        [section]: current.config[section].filter((trip) => trip.id !== tripId),
      },
    }));
    setMessage('Horário removido. Salve para aplicar a alteração.');
  };

  const persistTypeImage = async (section, image, uploadedImage = null) => {
    let uploadedImageToClean = uploadedImage;
    try {
      const storedConfig = await getScheduleConfig(client);
      const previousImage = storedConfig.typeImages?.[section] ?? null;
      const typeImages = { ...(storedConfig.typeImages ?? {}) };
      if (image) {
        typeImages[section] = image;
      } else {
        delete typeImages[section];
      }

      const { config: cleanConfig, imagePaths: legacyImagePaths } = removeLegacyTripImages(storedConfig);
      const nextConfig = {
        ...cleanConfig,
        typeImages,
      };
      await saveScheduleConfig(client.slug, nextConfig);
      uploadedImageToClean = null;
      setState((current) => {
        const { config: cleanCurrentConfig } = removeLegacyTripImages(current.config);
        return {
          ...current,
          config: {
            ...cleanCurrentConfig,
            typeImages,
          },
        };
      });
      setError('');
      setMessage(image
        ? 'Imagem do tipo de viagem salva e exibida aos clientes.'
        : 'Imagem do tipo de viagem removida.');

      const currentImagePaths = new Set([
        ...Object.values(typeImages).map((storedImage) => storedImage?.imagePath),
      ].filter(Boolean));
      const imagePathsToRemove = [
        ...legacyImagePaths,
        previousImage?.imagePath,
      ].filter((path, index, paths) => (
        path
        && paths.indexOf(path) === index
        && path !== image?.imagePath
        && !currentImagePaths.has(path)
      ));
      try {
        await removeTripImages(imagePathsToRemove);
      } catch (cleanupError) {
        setError(`Imagem salva, mas não foi possível remover uma imagem antiga: ${cleanupError.message}`);
      }
    } catch (saveError) {
      let cleanupMessage = '';
      if (uploadedImageToClean?.imagePath) {
        try {
          await removeTripImages([uploadedImageToClean.imagePath]);
        } catch (cleanupError) {
          cleanupMessage = ` Não foi possível remover a imagem enviada: ${cleanupError.message}`;
        }
      }
      setError(`Não foi possível salvar a imagem do tipo de viagem: ${saveError.message}${cleanupMessage}`);
    }
  };

  const handleTypeImageUpload = async (section, event) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    setError('');
    setMessage('');
    setIsSavingSchedule(true);
    setSavingTypeImage(section);
    try {
      const uploadedImage = await uploadScheduleTypeImage(client.slug, section, file);
      await persistTypeImage(section, uploadedImage, uploadedImage);
    } catch (uploadError) {
      setError(`Não foi possível enviar a imagem: ${uploadError.message}`);
    } finally {
      setIsSavingSchedule(false);
      setSavingTypeImage('');
    }
  };

  const handleTypeImageRemoval = async (section) => {
    setError('');
    setMessage('');
    setIsSavingSchedule(true);
    setSavingTypeImage(section);
    try {
      await persistTypeImage(section, null);
    } finally {
      setIsSavingSchedule(false);
      setSavingTypeImage('');
    }
  };

  const addBoat = async (boat) => {
    if (boatState.boats.some((item) => item.name.toLocaleLowerCase() === boat.name.toLocaleLowerCase())) {
      setError('Já existe um barco cadastrado com esse nome.');
      return;
    }

    try {
      const savedBoat = await createBoat(client.slug, { ...boat, id: createId() });
      const boats = [...boatState.boats, savedBoat];
      setBoatState({ boats, error: '' });
      setError('');
      setMessage('Embarcação salva no banco de dados.');
      setDialog({ mode: 'boats' });
    } catch (saveError) {
      setError(`Não foi possível salvar o barco: ${saveError.message}`);
    }
  };

  const addExpense = async (expense) => {
    const expenses = [...expenseState.expenses, expense];
    try {
      await saveExpenses(client.slug, expenses);
      setExpenseState({ expenses, error: '' });
      setMessage('Despesa salva no banco de dados.');
      setError('');
      setDialog({ mode: 'expense-list' });
    } catch (saveError) {
      setError(`Não foi possível salvar a despesa: ${saveError.message}`);
    }
  };

  const removeExpense = async (expenseId) => {
    const expenses = expenseState.expenses.filter((expense) => expense.id !== expenseId);
    try {
      await saveExpenses(client.slug, expenses);
      setExpenseState({ expenses, error: '' });
      setMessage('Despesa removida do banco de dados.');
      setError('');
    } catch (saveError) {
      setError(`Não foi possível remover a despesa: ${saveError.message}`);
    }
  };

  const saveNextMonthExpenseAmount = async (expenseId, effectiveDate, amount) => {
    await scheduleExpenseAmountAdjustment(client.slug, expenseId, effectiveDate, amount);
    const expenses = expenseState.expenses.map((expense) => (
      expense.id === expenseId
        ? {
          ...expense,
          amountAdjustments: [
            ...(expense.amountAdjustments ?? []).filter(
              (adjustment) => adjustment.effectiveDate !== effectiveDate,
            ),
            { effectiveDate, amount },
          ],
        }
        : expense
    ));
    setExpenseState({ expenses, error: '' });
    setMessage('Reajuste salvo; o novo valor será aplicado no próximo mês.');
  };

  const handleSave = async () => {
    setMessage('');
    setError('');
    const { weekly, tours, special } = state.config;
    const invalidRecurringTrip = [...weekly, ...tours].some((trip) => {
      const [origin, destination] = trip.route.split(' → ');
      return (
        !origin?.trim()
        || !destination?.trim()
        || !trip.departure
        || !trip.price.trim()
        || !Number.isFinite(Number(trip.capacity))
        || Number(trip.capacity) < 1
        || trip.daysOfWeek.length === 0
      );
    });

    if (invalidRecurringTrip) {
      setError('Verifique origem, destino, horário, valor, capacidade e dias das viagens recorrentes.');
      return;
    }

    const invalidSpecialTrip = special.some((trip) => (
      !trip.date
      || !trip.departure
      || !trip.price.trim()
      || !Number.isFinite(Number(trip.capacity))
      || Number(trip.capacity) < 1
      || !trip.route.split(' → ').every((part) => part.trim())
    ));

    if (invalidSpecialTrip) {
      setError('Verifique os dados das viagens em datas especiais antes de salvar.');
      return;
    }

    const { config: configWithoutLegacyImages, imagePaths: legacyImagePaths } = removeLegacyTripImages(state.config);
    const savedConfig = {
      ...configWithoutLegacyImages,
      typeImages: { ...(configWithoutLegacyImages.typeImages ?? {}) },
    };
    setIsSavingSchedule(true);
    try {
      await saveScheduleConfig(client.slug, savedConfig);
      setState((current) => ({ ...current, config: savedConfig }));
      setMessage('Horários salvos no banco de dados.');

      const currentImagePaths = new Set(Object.values(savedConfig.typeImages)
        .map((image) => image?.imagePath)
        .filter(Boolean));
      try {
        await removeTripImages(
          [...new Set(legacyImagePaths)].filter((path) => !currentImagePaths.has(path)),
        );
      } catch (cleanupError) {
        setError(`Horários salvos, mas não foi possível remover imagens antigas de viagem: ${cleanupError.message}`);
      }
    } catch (saveError) {
      setError(`Não foi possível salvar os horários: ${saveError.message}`);
    } finally {
      setIsSavingSchedule(false);
    }
  };

  if (state.loading) {
    return (
      <div className="app-shell">
        <ManagementTopBar client={client} onLogout={handleLogout} />
        <main className="container management-page">
          <LoadingScreen message="Carregando dados..." inline />
          <ManagementBottomNavigation
            onHome={returnToManagementHome}
            onTrips={() => openBookingHistory('trip')}
            onSearch={() => openBookingHistory('name')}
          />
        </main>
        <BrandFooter above="management" />
      </div>
    );
  }

  if (!state.config) {
    return (
      <div className="app-shell">
        <ManagementTopBar client={client} onLogout={handleLogout} />
        <main className="container management-page">
          <section className="management-card">
            <div className="section-head">
              <SectionHeading
                label="Login com Google"
                info="Entre primeiro com sua senha atual e vincule sua própria conta Google."
              >
                Login com Google
              </SectionHeading>
            </div>
            {googleState.error ? (
              <ManagementError message={`Não foi possível verificar o vínculo Google: ${googleState.error}`} />
            ) : googleState.linked ? (
              <p className="management-success" role="status">Conta Google vinculada.</p>
            ) : (
              <p>Você ainda não vinculou uma conta Google para entrar no gerenciamento.</p>
            )}
            <button
              className="button button--secondary"
              type="button"
              onClick={connectGoogle}
              disabled={googleState.loading || Boolean(googleState.error)}
            >
              {googleState.loading
                ? 'Verificando...'
                : googleState.linked
                  ? 'Vincular outra conta Google'
                  : 'Vincular minha conta Google'}
            </button>
          </section>

          <section className="management-card">
            <ManagementError message={state.error} />
          </section>
          <ManagementBottomNavigation
            disabled
            onHome={returnToManagementHome}
            onTrips={() => openBookingHistory('trip')}
            onSearch={() => openBookingHistory('name')}
          />
        </main>
        <BrandFooter above="management" />
      </div>
    );
  }

  const dialogSection = dialog?.section ? SECTIONS[dialog.section] : null;
  const dialogTrips = dialogSection ? state.config[dialog.section] : [];
  const dialogTypeImage = dialog?.section
    ? getScheduleTypeImage(state.config, dialog.section)
    : null;
  const editingTrip = dialog?.mode === 'edit'
    ? dialogTrips.find((trip) => trip.id === dialog.tripId)
    : null;
  const now = new Date();
  const currentMonthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const monthExpenses = getExpenseOccurrences(
    expenseState.expenses,
    currentMonthStart,
    todayValue(),
  );
  const monthExpensesTotal = monthExpenses.reduce((total, expense) => total + expense.amount, 0);
  const expenseGroups = [
    {
      type: 'recurring',
      title: 'Despesas recorrentes',
      expenses: expenseState.expenses.filter((expense) => expense.recurring),
    },
    {
      type: 'additional',
      title: 'Despesas adicionais',
      expenses: expenseState.expenses.filter((expense) => !expense.recurring),
    },
  ].filter((group) => group.expenses.length > 0);
  const today = todayValue();
  const nextExpenseMonthStart = getNextMonthStartDate(today);
  const paymentStatusLabels = {
    not_required: 'Reserva sem cobrança online',
    pending: 'Aguardando pagamento',
    paid: 'Pago',
    failed: 'Pagamento recusado',
    expired: 'Pagamento expirado',
    refunded: 'Pagamento estornado',
    refund_pending: 'Estorno em análise',
  };
  const paymentTypeLabels = {
    pix: 'Pix',
    credit_card: 'Crédito',
    debit_card: 'Débito',
    cash: 'Dinheiro',
    other: 'Outros',
    card_unknown: 'Cartão — tipo não identificado',
    not_reported: 'Não informado',
  };
  const historyTrips = historyDate
    ? getHistoryTrips(
      historyDate >= today ? getScheduleTrips(state.config, historyDate) : [],
      bookingState.bookings,
      historyDate,
      today,
    )
    : [];
  const selectedHistoryTrip = historyTrips.find((trip) => trip.key === selectedHistoryTripKey);
  const selectedTripSeatLayout = selectedHistoryTrip
    ? getSeatLayout(selectedHistoryTrip)
    : null;
  const firstCalendarWeekday = new Date(
    historyCalendarMonth.getFullYear(),
    historyCalendarMonth.getMonth(),
    1,
  ).getDay();
  const daysInCalendarMonth = new Date(
    historyCalendarMonth.getFullYear(),
    historyCalendarMonth.getMonth() + 1,
    0,
  ).getDate();
  const calendarDays = [
    ...Array(firstCalendarWeekday).fill(null),
    ...Array.from(
      { length: daysInCalendarMonth },
      (_, index) => new Date(
        historyCalendarMonth.getFullYear(),
        historyCalendarMonth.getMonth(),
        index + 1,
      ),
    ),
  ];
  const calendarMonthTitle = new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
  }).format(historyCalendarMonth);
  const matchingBookings = searchedBookingName
    ? bookingState.bookings
      .filter((booking) => booking.nome.toLocaleLowerCase('pt-BR')
        .includes(searchedBookingName.toLocaleLowerCase('pt-BR')))
      .sort((first, second) => (
        second.date.localeCompare(first.date)
        || first.departure.localeCompare(second.departure)
        || first.createdAt.localeCompare(second.createdAt)
      ))
    : [];
  const tripKindLabels = { weekly: 'Horário fixo', tour: 'Passeio', special: 'Data especial' };
  const isWhatsAppConnected = Boolean(normalizeWhatsAppNumber(client.whatsappNumber));
  const hasRegisteredTripType = ['weekly', 'tours', 'special']
    .some((section) => state.config[section].length > 0);
  const registrationStatus = boatState.loading || boatState.error
    ? ''
    : !boatState.boats.length && !hasRegisteredTripType
      ? 'Barco e tipo de viagem não cadastrados'
      : !boatState.boats.length
        ? 'Barco não cadastrado'
        : !hasRegisteredTripType
          ? 'Tipo de viagem não cadastrado'
          : 'Cadastrado';

  return (
    <div className="app-shell">
      <ManagementTopBar client={client} onLogout={handleLogout} />

      <main className="container management-page">
        <section className="management-settings-grid" aria-label="Configurações e visualização">
          <button
            className="management-shortcut"
            type="button"
            onClick={openRegistrationPage}
          >
            <span className="management-shortcut__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <rect x="5" y="4" width="14" height="17" rx="2" />
                <path d="M9 4.5V3h6v1.5M8.5 9h7M8.5 13h7M8.5 17h4" />
              </svg>
            </span>
            <span className="management-shortcut__title">Cadastro</span>
            {registrationStatus && (
              <span
                className={`management-settings-status ${
                  registrationStatus === 'Cadastrado'
                    ? 'management-settings-status--connected'
                    : 'management-settings-status--disconnected'
                }`}
              >
                {registrationStatus === 'Cadastrado' && (
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="m5 12 4 4L19 6" />
                  </svg>
                )}
                {registrationStatus}
              </span>
            )}
          </button>
          <button
            className="management-shortcut"
            type="button"
            onClick={() => openSettingsDialog('mercado-pago')}
          >
            <span className="management-shortcut__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path d="M3 10h18M7 15h3" />
              </svg>
            </span>
            <span className="management-shortcut__title">Mercado Pago</span>
            {mercadoPagoState.loading ? (
              <span>Verificando...</span>
            ) : mercadoPagoState.error ? (
              <span>Não foi possível verificar</span>
            ) : (
              <ConnectionStatus connected={mercadoPagoState.connected} />
            )}
          </button>
          <button
            className="management-shortcut"
            type="button"
            onClick={() => openSettingsDialog('primary-color')}
          >
            <span className="management-shortcut__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="8" fill={primaryColor} />
              </svg>
            </span>
            <span className="management-shortcut__title">Cor</span>
            <span>{primaryColor.toUpperCase()}</span>
          </button>
          <button
            className="management-shortcut"
            type="button"
            onClick={() => openSettingsDialog('whatsapp')}
          >
            <span className="management-shortcut__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M20 11.5a8 8 0 0 1-11.8 7L4 20l1.5-4A8 8 0 1 1 20 11.5Z" />
                <path d="M9 8.5c.5 2.5 2 4 4.5 4.5" />
              </svg>
            </span>
            <span className="management-shortcut__title">WhatsApp</span>
            <ConnectionStatus connected={isWhatsAppConnected} />
          </button>
          <button
            className="management-shortcut"
            type="button"
            onClick={() => openSettingsDialog('promotions')}
          >
            <span className="management-shortcut__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M4 7.5h16v9H4z" />
                <path d="M8 7.5v-2h8v2M8 16.5v2h8v-2M9 10l6 4m0-4-6 4" />
              </svg>
            </span>
            <span className="management-shortcut__title">Promoções</span>
            <span>Gerenciar cupons</span>
          </button>
          <button
            className="management-shortcut"
            type="button"
            onClick={() => openSettingsDialog('cancellation')}
          >
            <span className="management-shortcut__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M5 5h14v14H5z" />
                <path d="M8 9h8M8 12h5m-5 3h7" />
                <path d="m15 15 2 2 4-5" />
              </svg>
            </span>
            <span className="management-shortcut__title">Cancelamentos</span>
            <span>Política e devoluções</span>
          </button>
          <Link className="management-shortcut" to={`/${client.slug}`}>
            <span className="management-shortcut__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M2.5 12s3.2-6 9.5-6 9.5 6 9.5 6-3.2 6-9.5 6-9.5-6-9.5-6Z" />
                <circle cx="12" cy="12" r="2.5" />
              </svg>
            </span>
            <span className="management-shortcut__title">Visualizar</span>
            <span>Abrir página do cliente</span>
          </Link>
          <button
            className="management-shortcut"
            type="button"
            onClick={openNextScheduledTrip}
            disabled={
              state.loading
              || bookingState.loading
              || Boolean(state.error)
              || Boolean(bookingState.error)
              || !nextScheduledTrip
            }
          >
            <span className="management-shortcut__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path d="m3 15 2.2 4h13.6l2.2-4-9-5-9 5Z" />
                <path d="M12 10V4m-3 3 3-3 3 3M5 15h14" />
              </svg>
            </span>
            <span className="management-shortcut__title">Próxima viagem</span>
            {state.loading || bookingState.loading ? (
              <span>Verificando...</span>
            ) : state.error || bookingState.error ? (
              <span>Não foi possível verificar</span>
            ) : nextScheduledTrip ? (
              <span>
                {formatShortBookingDate(nextScheduledTrip.date)}
                {' · '}{formatTripTime(nextScheduledTrip.departure)}
                {' · '}{nextScheduledTrip.route}
              </span>
            ) : (
              <span className="management-settings-status management-settings-status--disconnected">
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
                Não tem próxima viagem
              </span>
            )}
          </button>
        </section>

        {error && <ManagementError message={error} />}
        {message && <p className="management-success" role="status">{message}</p>}
        {bookingState.error && (
          <ManagementError message={`Não foi possível carregar as reservas: ${bookingState.error}`} />
        )}
        {expenseState.error && (
          <ManagementError message={`Não foi possível carregar as despesas: ${expenseState.error}`} />
        )}

        <ManagementBottomNavigation
          bookingError={Boolean(bookingState.error)}
          onHome={returnToManagementHome}
          onTrips={() => openBookingHistory('trip')}
          onSearch={() => openBookingHistory('name')}
        />
      </main>

      <dialog
        className="booking-dialog booking-dialog--closable management-dialog"
        ref={dialogRef}
        onCancel={(event) => {
          event.preventDefault();
          closeManagementDialog();
        }}
        onClose={closeManagementDialog}
      >
        {dialog && (
          <>
            <div className={`management-dialog__header${['category', 'list', 'promotions', 'cancellation'].includes(dialog.mode) ? ' management-dialog__header--category' : ''}`}>
              <div className="section-head">
                <SectionHeading
                  label="Descrição deste diálogo"
                  usePortal={false}
                  info={(
                  <>
                    {(dialog.mode === 'add' || dialog.mode === 'edit' || dialog.mode === 'expense-add')
                      ? dialog.mode === 'edit'
                        ? 'Altere os dados e salve o cadastro para aplicar as mudanças.'
                        : 'Preencha os dados.'
                      : dialog.mode === 'boat-add'
                        ? 'Informe o nome do barco e a capacidade máxima de passageiros.'
                        : dialog.mode === 'registration'
                          ? 'Escolha o cadastro que deseja gerenciar.'
                          : dialog.mode === 'trip-categories'
                            ? 'Escolha horários fixos, passeios ou datas especiais.'
                        : dialog.mode === 'boats'
                          ? 'Consulte os barcos cadastrados ou adicione uma embarcação.'
                          : dialog.mode === 'category'
                            ? 'Gerencie este tipo de viagem, incluindo a imagem exibida ao cliente.'
                            : dialog.mode === 'mercado-pago'
                              ? 'Conecte a conta que receberá os pagamentos das reservas deste cliente.'
                              : dialog.mode === 'primary-color'
                                ? 'Escolha a cor dos botões e destaques na página pública do cliente.'
                                : dialog.mode === 'whatsapp'
                                  ? 'Configure o número de WhatsApp exibido para os clientes.'
                                      : dialog.mode === 'promotions'
                                        ? 'Crie e controle cupons para as reservas desta empresa.'
                                        : dialog.mode === 'cancellation'
                                          ? 'Configure a regra de reembolso e trate devoluções que precisam de ação.'
                            : dialog.mode === 'bookings'
                          ? 'Navegue pelas datas, lugares das viagens e pagamentos, ou pesquise pelo nome do comprador.'
                            : dialog.mode === 'manual-seat'
                              ? 'Confirme o pagamento de uma passagem neste lugar. Nome e tipo de pagamento são opcionais.'
                          : dialog.mode === 'expenses'
                            ? 'Registre e consulte as despesas da operação.'
                            : 'Consulte e remova os lançamentos armazenados no banco de dados.'}
                  </>
                  )}
                >
                  {dialog.mode === 'registration' && 'Cadastro'}
                  {dialog.mode === 'trip-categories' && 'Cadastro de viagens'}
                  {dialog.mode === 'boats' && 'Barcos'}
                  {dialog.mode === 'category' && dialogSection.title}
                  {dialog.mode === 'boat-add' && 'Cadastrar embarcação'}
                  {dialog.mode === 'expenses' && 'Despesas'}
                  {dialog.mode === 'add' && `Adicionar ${dialogSection.singular}`}
                  {dialog.mode === 'edit' && `Editar ${dialogSection.singular}`}
                  {dialog.mode === 'list' && dialogSection.title}
                  {dialog.mode === 'expense-add' && 'Adicionar despesa'}
                  {dialog.mode === 'expense-list' && 'Despesas cadastradas'}
                  {dialog.mode === 'mercado-pago' && 'Mercado Pago'}
                  {dialog.mode === 'primary-color' && 'Cor principal'}
                  {dialog.mode === 'whatsapp' && 'WhatsApp'}
                  {dialog.mode === 'promotions' && 'Promoções'}
                  {dialog.mode === 'cancellation' && 'Cancelamentos'}
                  {dialog.mode === 'bookings' && 'Histórico de viagens'}
                  {dialog.mode === 'manual-seat'
                    && `Confirmar pagamento do lugar ${String(dialog.seatNumber).padStart(2, '0')}`}
                </SectionHeading>
              </div>
              <button
                className="booking-dialog__close"
                type="button"
                aria-label="Fechar diálogo"
                onClick={closeManagementDialog}
              >
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </div>

            {error && <ManagementError message={error} />}
            {message && <p className="management-success" role="status">{message}</p>}

            {dialog.mode === 'promotions' ? (
              <PromotionManagement clientSlug={client.slug} />
            ) : dialog.mode === 'cancellation' ? (
              <CancellationManagement clientSlug={client.slug} />
            ) : dialog.mode === 'registration' ? (
              <ManagementRegistrationOptions
                onOpenBoats={() => setDialog({ mode: 'boats' })}
                onOpenTrips={openTripRegistration}
                onOpenExpenses={() => setDialog({ mode: 'expenses' })}
                hasRegisteredBoat={boatState.loading || boatState.error
                  ? null
                  : boatState.boats.length > 0}
                hasRegisteredTripType={hasRegisteredTripType}
              />
            ) : dialog.mode === 'trip-categories' ? (
              <>
                <ManagementTripRegistrationOptions
                  onOpenCategory={(section) => setDialog({ mode: 'category', section })}
                />
                <div className="dialog-actions">
                  <button
                    className="button button--primary"
                    type="button"
                    onClick={handleSave}
                    disabled={isSavingSchedule}
                  >
                    {isSavingSchedule ? 'Salvando...' : 'Salvar cadastros'}
                  </button>
                </div>
              </>
            ) : dialog.mode === 'boats' ? (
              <>
                {boatState.error ? (
                  <ManagementError message={`Não foi possível carregar os barcos: ${boatState.error}`} />
                ) : boatState.boats.length === 0 ? (
                  <p className="management-empty">Nenhum barco cadastrado ainda.</p>
                ) : (
                  <>
                    <p className="management-registration-item__hint">
                      O Mercado Pago é conectado por cliente. Os tokens de acesso ficam protegidos no servidor e não são exibidos nesta tabela.
                    </p>
                    <div className="management-table-wrap">
                      <table className="management-table">
                        <thead>
                          <tr>
                            <th scope="col">Barco</th>
                            <th scope="col">Capacidade</th>
                            <th scope="col">Telefone</th>
                            <th scope="col">Mercado Pago</th>
                          </tr>
                        </thead>
                        <tbody>
                          {boatState.boats.map((boat) => (
                            <tr key={boat.id}>
                              <th scope="row" data-label="Barco">{boat.name}</th>
                              <td data-label="Capacidade">{boat.capacity} passageiros</td>
                              <td data-label="Telefone">
                                {formatBrazilianPhone(boat.contactPhone) || 'Não informado'}
                              </td>
                              <td data-label="Mercado Pago">
                                {mercadoPagoState.loading
                                  ? 'Verificando...'
                                  : mercadoPagoState.error
                                    ? 'Não disponível'
                                    : mercadoPagoState.connected
                                      ? 'Conectado'
                                      : 'Não conectado'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
                <div className="dialog-actions">
                  <button
                    className="button button--primary"
                    type="button"
                    onClick={() => setDialog({ mode: 'boat-add' })}
                    disabled={Boolean(boatState.error)}
                  >
                    Adicionar barco
                  </button>
                </div>
              </>
            ) : dialog.mode === 'category' ? (
              <>
                <section className="management-type-image-editor">
                  <div className="management-type-image-editor__summary">
                    <strong>{state.config[dialog.section].length} cadastrados</strong>
                    <span>Imagem de capa para os cartões de destino dos clientes.</span>
                  </div>
                  {dialogTypeImage?.imageUrl && (
                    <div className="management-type-image-preview">
                      <img
                        src={dialogTypeImage.imageUrl}
                        alt={`Imagem atual para ${dialogSection.title}`}
                        loading="lazy"
                      />
                    </div>
                  )}
                  <div className="management-category__actions">
                    <button
                      className="button button--secondary"
                      type="button"
                      onClick={() => setDialog({ mode: 'list', section: dialog.section })}
                    >
                      Consultar
                    </button>
                    <button
                      className="button button--primary"
                      type="button"
                      onClick={() => setDialog({ mode: 'add', section: dialog.section })}
                      disabled={boatState.boats.length === 0 || Boolean(boatState.error)}
                    >
                      Adicionar
                    </button>
                    <button
                      className="button button--secondary"
                      type="button"
                      onClick={() => typeImageInputRefs.current[dialog.section]?.click()}
                      disabled={isSavingSchedule}
                    >
                      {savingTypeImage === dialog.section
                        ? 'Enviando imagem...'
                        : dialogTypeImage
                          ? 'Trocar imagem'
                          : 'Adicionar imagem'}
                    </button>
                    {dialogTypeImage && (
                      <button
                        className="button button--secondary"
                        type="button"
                        onClick={() => handleTypeImageRemoval(dialog.section)}
                        disabled={isSavingSchedule}
                      >
                        Remover imagem
                      </button>
                    )}
                    <input
                      className="management-type-image-input"
                      type="file"
                      accept={TRIP_IMAGE_ACCEPT}
                      aria-label={`Selecionar imagem para ${dialogSection.title}`}
                      ref={(element) => {
                        typeImageInputRefs.current[dialog.section] = element;
                      }}
                      onChange={(event) => handleTypeImageUpload(dialog.section, event)}
                      disabled={isSavingSchedule}
                    />
                  </div>
                  <p className="management-registration-item__hint">
                    JPG, PNG, GIF, WebP ou AVIF · Original até {MAX_TRIP_IMAGE_INPUT_SIZE_BYTES / (1024 * 1024)} MB · Enviada como WebP até {MAX_TRIP_IMAGE_SIZE_BYTES / 1024} KB.
                  </p>
                  {boatState.boats.length === 0 && (
                    <p className="management-registration-item__hint">
                      Cadastre um barco para adicionar horários.
                    </p>
                  )}
                </section>
                <div className="dialog-actions">
                  <button
                    className="button button--primary"
                    type="button"
                    onClick={handleSave}
                    disabled={isSavingSchedule}
                  >
                    {isSavingSchedule ? 'Salvando...' : 'Salvar cadastros'}
                  </button>
                </div>
              </>
            ) : dialog.mode === 'boat-add' ? (
              <BoatForm
                onSubmit={addBoat}
                onCancel={() => setDialog({ mode: 'boats' })}
              />
            ) : dialog.mode === 'expenses' ? (
              <>
                <p className="management-expenses__summary">
                  {formatCurrencyValue(monthExpensesTotal)} registradas neste mês
                </p>
                <div className="management-category__actions">
                  <button
                    className="button button--primary"
                    type="button"
                    onClick={() => setDialog({ mode: 'expense-add' })}
                  >
                    Adicionar despesa
                  </button>
                  <button
                    className="button button--secondary"
                    type="button"
                    onClick={() => setDialog({ mode: 'expense-list' })}
                  >
                    Consultar despesas ({expenseState.expenses.length})
                  </button>
                </div>
              </>
            ) : dialog.mode === 'mercado-pago' ? (
              <>
                {mercadoPagoState.loading ? (
                  <p className="management-empty" role="status">Verificando conexão...</p>
                ) : mercadoPagoState.error ? (
                  <ManagementError message={`Não foi possível verificar a conta: ${mercadoPagoState.error}`} />
                ) : mercadoPagoState.connected ? (
                  <p className="management-payment-status management-payment-status--connected" role="status">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m5 12 4 4L19 6" />
                    </svg>
                    <span>Conectado</span>
                  </p>
                ) : (
                  <>
                    <p className="management-payment-status management-payment-status--disconnected" role="status">
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m6 6 12 12M18 6 6 18" />
                      </svg>
                      <span>Não conectado</span>
                    </p>
                    <p>As reservas pagas ficam desativadas até a conexão.</p>
                  </>
                )}
                <div className="dialog-actions">
                  <button
                    className="button button--primary"
                    type="button"
                    onClick={connectMercadoPago}
                    disabled={mercadoPagoState.loading}
                  >
                    {mercadoPagoState.connected ? 'Trocar conta Mercado Pago' : 'Conectar Mercado Pago'}
                  </button>
                </div>
              </>
            ) : dialog.mode === 'primary-color' ? (
              <>
                <div className="management-color-setting">
                  <label className="management-color-picker">
                    <span className="management-color-picker__control">
                      <input
                        type="color"
                        value={primaryColor}
                        aria-label="Cor principal da página do cliente"
                        disabled={primaryColorState.saving}
                        onChange={(event) => setPrimaryColor(event.target.value)}
                      />
                      <output>{primaryColor.toUpperCase()}</output>
                    </span>
                  </label>
                </div>
                <div className="dialog-actions">
                  <button
                    className="button button--primary"
                    type="button"
                    onClick={handleSavePrimaryColor}
                    disabled={primaryColorState.saving}
                  >
                    {primaryColorState.saving ? 'Salvando...' : 'Salvar cor'}
                  </button>
                </div>
                {primaryColorState.error && (
                  <ManagementError message={primaryColorState.error} />
                )}
                {primaryColorState.message && (
                  <p className="management-success" role="status">{primaryColorState.message}</p>
                )}
              </>
            ) : dialog.mode === 'whatsapp' ? (
              <>
                <p
                  className={`management-payment-status management-payment-status--${isWhatsAppConnected ? 'connected' : 'disconnected'}`}
                  role="status"
                >
                  {isWhatsAppConnected ? (
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m5 12 4 4L19 6" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m6 6 12 12M18 6 6 18" />
                    </svg>
                  )}
                  <span>{isWhatsAppConnected ? 'Conectado' : 'Não conectado'}</span>
                </p>
                <div className="management-whatsapp-setting">
                  <input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    aria-label="Número de WhatsApp da empresa"
                    value={whatsappNumber}
                    placeholder="(11) 99999-9999"
                    disabled={whatsappState.saving}
                    onChange={(event) => {
                      setWhatsAppNumber(event.target.value);
                      setWhatsAppState({ saving: false, error: '', message: '' });
                    }}
                  />
                </div>
                <div className="dialog-actions">
                  <button
                    className="button button--primary"
                    type="button"
                    onClick={handleSaveWhatsAppNumber}
                    disabled={whatsappState.saving}
                  >
                    {whatsappState.saving ? 'Salvando...' : 'Salvar WhatsApp'}
                  </button>
                </div>
                {whatsappState.error && <ManagementError message={whatsappState.error} />}
                {whatsappState.message && (
                  <p className="management-success" role="status">{whatsappState.message}</p>
                )}
              </>
            ) : dialog.mode === 'bookings' ? (
              <>
                {bookingState.error ? (
                  <ManagementError message={`Não foi possível carregar as reservas: ${bookingState.error}`} />
                ) : (
                  <>
                    {(bookingState.loading || state.loading) && (
                      <p className="management-empty" role="status">
                        Carregando viagens e reservas...
                      </p>
                    )}
                    {historyMode === 'trip' && (historyDate || selectedHistoryTripKey) && (
                      <button
                        className="button button--secondary management-history-back"
                        type="button"
                        onClick={goBackInHistory}
                      >
                        {selectedHistoryTripKey ? 'Voltar às viagens' : 'Voltar ao calendário'}
                      </button>
                    )}

                    {historyMode === 'name' && (
                      <form
                        className="management-trip-history__controls management-trip-history__controls--stacked"
                        onSubmit={(event) => {
                          event.preventDefault();
                          setSearchedBookingName(bookingNameSearch.trim());
                        }}
                      >
                        <label>
                          Pesquisar por nome
                          <input
                            type="search"
                            value={bookingNameSearch}
                            placeholder="Nome de quem comprou"
                            onChange={(event) => setBookingNameSearch(event.target.value)}
                          />
                        </label>
                        <button className="button button--primary" type="submit">
                          Buscar
                        </button>
                      </form>
                    )}
                    {historyMode === 'name' && searchedBookingName && (
                      <section className="management-history-search">
                        <h3>Passagens encontradas</h3>
                        {matchingBookings.length === 0 ? (
                          <p className="management-empty">Nenhuma reserva encontrada com esse nome.</p>
                        ) : (
                          <div className="management-trip-list">
                            {matchingBookings.map((booking) => {
                              const passengerName = booking.nome.trim();
                              const greeting = passengerName ? `Olá, ${passengerName}!` : 'Olá!';
                              const contactMessage = `${greeting} Estou entrando em contato sobre sua passagem para ${booking.route}, em ${formatBookingDate(booking.date)}, às ${formatTripTime(booking.departure)}.`;
                              const contactUrl = getWhatsAppContactUrl(booking.telefone, contactMessage);

                              return (
                                <article className="management-saved-trip" key={booking.id}>
                                  <strong>{passengerName || 'Nome não informado'} · {booking.passageiros} passagem(ns)</strong>
                                  <span>
                                    {formatBookingDate(booking.date)} · {booking.route} · {formatTripTime(booking.departure)}
                                  </span>
                                  <span>{paymentStatusLabels[booking.paymentStatus] ?? booking.paymentStatus}</span>
                                  <span>
                                    Pagamento: {paymentTypeLabels[booking.paymentType ?? 'not_reported']}
                                  </span>
                                  {booking.promotionCode && (
                                    <span>
                                      Cupom {booking.promotionCode} · desconto {formatCurrencyValue(booking.promotionDiscount ?? 0)}
                                    </span>
                                  )}
                                  <span>
                                    Lugares: {booking.seats.length
                                      ? booking.seats.map((seat) => String(seat.seatNumber).padStart(2, '0')).join(', ')
                                      : 'não registrados'}
                                  </span>
                                  {contactUrl ? (
                                    <a
                                      className="button button--secondary management-booking-whatsapp"
                                      href={contactUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-label={`Conversar com ${passengerName || 'passageiro'} no WhatsApp`}
                                    >
                                      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                                        <path d="M20.5 11.6a8.5 8.5 0 0 1-12.5 7.5L4 20l.9-4a8.5 8.5 0 1 1 15.6-4.4Z" />
                                        <path d="M8.3 7.9c.2-.4.4-.5.7-.5h.6c.2 0 .3.1.4.3l.8 1.8c.1.2 0 .4-.1.6l-.6.7c-.2.2-.2.4-.1.6.5 1 1.3 1.8 2.3 2.3.2.1.4.1.6-.1l.7-.8c.2-.2.4-.2.6-.1l1.7.8c.2.1.3.2.3.4 0 .3-.1 1-.7 1.4-.5.4-1.1.6-1.8.4-1.7-.5-3.1-1.5-4.2-2.7-1.2-1.3-1.9-2.7-2.1-3.7-.1-.6 0-1.1.5-1.4Z" />
                                      </svg>
                                      WhatsApp
                                    </a>
                                  ) : (
                                    <div className="management-whatsapp-unavailable">
                                      <button className="button button--secondary" type="button" disabled>
                                        WhatsApp
                                      </button>
                                      <details className="management-whatsapp-help">
                                        <summary
                                          aria-label="Por que o WhatsApp está indisponível?"
                                          title="Por que o WhatsApp está indisponível?"
                                        >
                                          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                                            <circle cx="12" cy="12" r="9" />
                                            <path d="M9.6 9a2.45 2.45 0 1 1 4.65 1.15c-.75 1.1-2.25 1.4-2.25 3.1" />
                                            <path d="M12 17h.01" />
                                          </svg>
                                        </summary>
                                        <span>
                                          Esta reserva foi cadastrada sem telefone. Informe o número do passageiro para iniciar uma conversa pelo WhatsApp.
                                        </span>
                                      </details>
                                    </div>
                                  )}
                                </article>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    )}

                    {historyMode === 'trip' && !historyDate && !selectedHistoryTrip && (
                      <section className="management-history-date">
                        <div className="management-history-date__heading">
                        </div>
                        <div className="date-picker">
                          <div className="calendar-header">
                            <button
                              className="calendar-nav"
                              type="button"
                              aria-label="Mês anterior"
                              onClick={() => setHistoryCalendarMonth(
                                new Date(
                                  historyCalendarMonth.getFullYear(),
                                  historyCalendarMonth.getMonth() - 1,
                                  1,
                                ),
                              )}
                            >
                              ‹
                            </button>
                            <strong>{calendarMonthTitle}</strong>
                            <button
                              className="calendar-nav"
                              type="button"
                              aria-label="Próximo mês"
                              onClick={() => setHistoryCalendarMonth(
                                new Date(
                                  historyCalendarMonth.getFullYear(),
                                  historyCalendarMonth.getMonth() + 1,
                                  1,
                                ),
                              )}
                            >
                              ›
                            </button>
                          </div>
                          <div className="calendar-grid" role="group" aria-label={calendarMonthTitle}>
                            {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((weekday, index) => (
                              <span className="calendar-weekday" key={`${weekday}-${index}`}>
                                {weekday}
                              </span>
                            ))}
                            {calendarDays.map((date, index) => {
                              if (!date) {
                                return <span className="calendar-day calendar-day--empty" key={`empty-${index}`} />;
                              }

                              const dateValue = toDateInputValue(date);
                              const isSelected = dateValue === historyDate;
                              const isToday = dateValue === today;
                              return (
                                <button
                                  className={`calendar-day${isSelected ? ' calendar-day--selected' : ''}${isToday ? ' calendar-day--today' : ''}`}
                                  key={dateValue}
                                  type="button"
                                  aria-label={formatBookingDate(dateValue)}
                                  aria-pressed={isSelected}
                                  aria-current={isToday ? 'date' : undefined}
                                  onClick={() => {
                                    setHistoryDate(dateValue);
                                    setSelectedHistoryTripKey('');
                                  }}
                                >
                                  {date.getDate()}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </section>
                    )}

                    {historyMode === 'trip' && historyDate && !selectedHistoryTrip && (
                      <section className="management-history-date">
                        <div className="management-history-date__heading">
                          <h3>{formatBookingDate(historyDate)}</h3>
                          <span>{historyDate < today ? 'Histórico registrado' : 'Viagens programadas'}</span>
                        </div>
                        {historyTrips.length === 0 ? (
                          <p className="management-empty">
                            {historyDate < today
                              ? 'Não há reservas registradas nesta data. O sistema não mantém um calendário separado de viagens realizadas.'
                              : 'Nenhuma viagem está programada para esta data.'}
                          </p>
                        ) : (
                          <div className="management-trip-list">
                            {historyTrips.map((trip) => {
                              const layout = getSeatLayout(trip);
                              const paidPassengers = trip.bookings
                                .filter((booking) => booking.paymentStatus === 'paid')
                                .reduce((total, booking) => total + booking.passageiros, 0);
                              return (
                                <article className="management-saved-trip" key={trip.key}>
                                  <strong>
                                    {trip.route} · {formatTripTime(trip.departure)}
                                    {trip.boatName ? ` · ${trip.boatName}` : ''}
                                  </strong>
                                  <span>
                                    {tripKindLabels[trip.kind] ?? trip.kind}
                                    {' · '}{paidPassengers} passagem(ns) paga(s)
                                    {' · '}{layout.occupiedCount} lugar(es) indisponível(is)
                                    {' · '}{layout.capacity === null
                                      ? 'capacidade não registrada'
                                      : `${layout.capacity} lugar(es)`}
                                  </span>
                                  <button
                                    className="button button--secondary"
                                    type="button"
                                    aria-pressed={selectedHistoryTripKey === trip.key}
                                    onClick={() => setSelectedHistoryTripKey(trip.key)}
                                  >
                                    {selectedHistoryTripKey === trip.key ? 'Viagem selecionada' : 'Ver lugares'}
                                  </button>
                                </article>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    )}

                    {historyMode === 'trip' && selectedHistoryTrip && selectedTripSeatLayout && (
                      <section className="management-seat-board" ref={seatBoardRef}>
                        <div className="management-seat-board__heading">
                          <div>
                            <h3>
                              {selectedHistoryTrip.route}
                              {selectedHistoryTrip.boatName ? ` · ${selectedHistoryTrip.boatName}` : ''}
                            </h3>
                            <p>
                              {formatBookingDate(historyDate)} · {formatTripTime(selectedHistoryTrip.departure)}
                              {selectedTripSeatLayout.capacity === null
                                ? ` · ${selectedTripSeatLayout.occupiedCount} lugar(es) ocupado(s); capacidade não informada`
                                : ` · ${selectedTripSeatLayout.occupiedCount} de ${selectedTripSeatLayout.capacity} lugares indisponíveis`}
                            </p>
                          </div>
                        </div>
                        {selectedTripSeatLayout.hasUnknownCapacity && (
                          <p className="management-seat-board__notice" role="status">
                            A capacidade histórica não está disponível. São exibidos somente os lugares ocupados; não é possível registrar novos lugares nesta viagem.
                          </p>
                        )}
                        {selectedTripSeatLayout.exceedsCapacity && (
                          <ManagementError message="Há lugares atribuídos além da capacidade cadastrada. Revise as reservas e a capacidade da embarcação." />
                        )}
                        {selectedTripSeatLayout.rows.length === 0 ? (
                          <p className="management-empty">
                            A capacidade histórica não está registrada e não há lugares ocupados para exibir.
                          </p>
                        ) : (
                          <div className="boat-seat-hull">
                            <div className="boat-seat-deck">
                              {selectedTripSeatLayout.rows.map((row, rowIndex) => (
                                <div
                                  className="boat-seat-row"
                                  key={`${selectedHistoryTrip.key}-${rowIndex}`}
                                  style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}
                                >
                                  {row.map((seat) => {
                                    if (!seat.booking) {
                                      return (
                                        <button
                                          className="boat-seat boat-seat--free"
                                          type="button"
                                          key={seat.number}
                                          aria-label={`Lugar ${String(seat.number).padStart(2, '0')} livre. Confirmar pagamento.`}
                                          onClick={() => {
                                            setManualCustomerName('');
                                            setManualPaymentType('');
                                            setError('');
                                            setDialog({
                                              mode: 'manual-seat',
                                              trip: selectedHistoryTrip,
                                              seatNumber: seat.number,
                                            });
                                          }}
                                        >
                                          <strong>{String(seat.number).padStart(2, '0')}</strong>
                                          <span>Livre</span>
                                        </button>
                                      );
                                    }

                                    const paid = seat.booking.paymentStatus === 'paid';
                                    const seatName = paid
                                      ? seat.booking.nome.trim() || 'Pago · nome não informado'
                                      : paymentStatusLabels[seat.booking.paymentStatus]
                                        ?? seat.booking.paymentStatus;
                                    return (
                                      <div
                                        className={`boat-seat ${paid ? 'boat-seat--paid' : 'boat-seat--held'}`}
                                        key={seat.number}
                                        role="group"
                                        aria-label={`Lugar ${String(seat.number).padStart(2, '0')}: ${seatName}`}
                                      >
                                        <strong>{String(seat.number).padStart(2, '0')}</strong>
                                        <span>{seatName}</span>
                                      </div>
                                    );
                                  })}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </section>
                    )}
                  </>
                )}
              </>
            ) : dialog.mode === 'manual-seat' ? (
              <form className="management-form" onSubmit={handleManualPaidSeatSubmit}>
                <label>
                  Nome (opcional)
                  <input
                    type="text"
                    maxLength={180}
                    value={manualCustomerName}
                    onChange={(event) => setManualCustomerName(event.target.value)}
                  />
                </label>
                <label>
                  Tipo de pagamento (opcional)
                  <select
                    value={manualPaymentType}
                    onChange={(event) => setManualPaymentType(event.target.value)}
                  >
                    <option value="">Não informado</option>
                    <option value="pix">Pix</option>
                    <option value="credit_card">Crédito</option>
                    <option value="debit_card">Débito</option>
                    <option value="cash">Dinheiro</option>
                    <option value="other">Outros</option>
                  </select>
                </label>
                <div className="dialog-actions">
                  <button
                    className="button button--primary"
                    type="submit"
                    disabled={isRecordingManualPayment}
                  >
                    {isRecordingManualPayment ? 'Confirmando...' : 'Confirmar como pago'}
                  </button>
                </div>
              </form>
            ) : dialog.mode === 'expense-add' ? (
              <ExpenseForm
                onSubmit={addExpense}
              />
            ) : dialog.mode === 'expense-list' ? (
              <>
                {expenseState.expenses.length === 0 ? (
                  <p className="management-empty">Nenhuma despesa cadastrada ainda.</p>
                ) : (
                  <div className="management-expense-groups">
                    {expenseGroups.map((group) => (
                      <section
                        className={`management-expense-group management-expense-group--${group.type}`}
                        key={group.type}
                      >
                        <h3 className="management-expense-group__title">
                          {group.title}
                          <span>{group.expenses.length}</span>
                        </h3>
                        <div className="management-trip-list management-expense-group__list">
                          {group.expenses.map((expense) => (
                            <article
                              className={`management-saved-trip management-expense-item--${group.type}`}
                              key={expense.id}
                            >
                              <strong>
                                {EXPENSE_CATEGORIES.find((category) => category.value === expense.category)?.label
                                  ?? expense.category}
                                {' · '}
                                {formatCurrencyValue(
                                  expense.recurring
                                    ? getExpenseAmountForDate(expense, today)
                                    : expense.amount,
                                )}
                              </strong>
                              <span>{expense.date} · {expense.description}</span>
                              <span>
                                {expense.recurring
                                  ? 'Repete mensalmente · até ser removido'
                                  : 'Lançamento único'}
                              </span>
                              {expense.recurring && (
                                <ExpenseAmountAdjustment
                                  key={`${expense.id}-${nextExpenseMonthStart}`}
                                  expense={expense}
                                  effectiveDate={nextExpenseMonthStart}
                                  currentDate={today}
                                  onSave={saveNextMonthExpenseAmount}
                                />
                              )}
                              <button
                                className="button button--secondary"
                                type="button"
                                onClick={() => removeExpense(expense.id)}
                              >
                                Remover
                              </button>
                            </article>
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                )}
                <div className="dialog-actions">
                  <button className="button button--secondary" type="button" onClick={() => setDialog({ mode: 'expenses' })}>
                    Voltar
                  </button>
                </div>
              </>
            ) : dialog.mode === 'add' || dialog.mode === 'edit' ? (
              <TripForm
                key={`${dialog.section}-${dialog.mode}`}
                section={dialog.section}
                boats={boatState.boats}
                trip={editingTrip}
                onSubmit={(trip) => (
                  dialog.mode === 'edit'
                    ? updateTrip(dialog.section, trip)
                    : addTrip(dialog.section, trip)
                )}
                onCancel={() => setDialog({ mode: 'category', section: dialog.section })}
              />
            ) : (
              <>
                {dialogTrips.length === 0 ? (
                  <p className="management-empty">Nenhum horário cadastrado ainda.</p>
                ) : (
                  <div className="management-trip-list">
                    {dialogTrips.map((trip) => (
                      <article className="management-saved-trip" key={trip.id}>
                        <strong>{trip.route}</strong>
                        <span>
                          {trip.date ? `Data: ${trip.date} · ` : ''}
                          {formatTripTime(trip.departure)} · {formatCurrencyValue(trip.price)} · até {trip.capacity} passageiros
                        </span>
                        {trip.boatName && <span>Embarcação: {trip.boatName}</span>}
                        {trip.daysOfWeek && (
                          <span>Dias: {formatWeekdays(trip.daysOfWeek)}</span>
                        )}
                        <div className="management-category__actions">
                          <button
                            className="button button--secondary"
                            type="button"
                            onClick={() => setDialog({
                              mode: 'edit',
                              section: dialog.section,
                              tripId: trip.id,
                            })}
                          >
                            Editar
                          </button>
                          <button
                            className="button button--secondary"
                            type="button"
                            onClick={() => removeTrip(dialog.section, trip.id)}
                          >
                            Remover
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
                <div className="dialog-actions">
                  <button
                    className="button button--secondary"
                    type="button"
                    onClick={() => setDialog({ mode: 'category', section: dialog.section })}
                  >
                    Voltar
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </dialog>
      <BrandFooter above="management" />
    </div>
  );
}

export default ManagementPage;
