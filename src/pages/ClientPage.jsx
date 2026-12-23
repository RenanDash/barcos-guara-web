import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  getPublicScheduleConfig,
  getPublicTripAvailability,
  getTripsForDate,
} from '../data/scheduleStorage';
import { getDestinationCards } from '../data/scheduleTypeImages';
import {
  formatSaoPauloTime,
  formatTripTime,
  isTripDeparturePassed,
  sortTripsByDeparture,
} from '../data/scheduleTime';
import {
  formatBrazilianPhone,
  formatCurrencyValue,
  isValidEmail,
  normalizeEmail,
  parseCurrencyValue,
} from '../data/inputMasks';
import { createCheckoutRequestId } from '../data/checkoutRequestId';
import {
  CLIENT_BOOKING_HISTORY_STATE_KEY,
  createClientBookingHistoryState,
  readClientBookingHistoryState,
} from '../data/bookingDialogHistory';
import { previewPromotion } from '../data/promotionStorage';
import { getPublicCancellationPolicy } from '../data/cancellationStorage';
import { formatCancellationPolicyNotice } from '../data/cancellationRules';
import {
  calculatePromotionDiscount,
  isValidPromotionCode,
  normalizePromotionCode,
} from '../data/promotionRules';
import { getPrimaryColorStyle } from '../data/primaryColor';
import { formatCountLabel } from '../data/countLabel';
import { formatSupabaseError, getCustomerSupabase } from '../data/supabase';
import { getWhatsAppContactUrl } from '../data/whatsapp';
import { signInCustomerWithGoogle } from '../data/customerAuth';
import { readCustomerProfile, saveCustomerProfile } from '../data/customerProfile';
import BrandFooter from '../components/BrandFooter';
import CustomerBottomNav from '../components/CustomerBottomNav';
import LoadingScreen from '../components/LoadingScreen';
import SiteHeader from '../components/SiteHeader';
import ManagementError from '../components/ManagementError';
import SectionHeading from '../components/SectionHeading';
import {
  createMercadoPagoPayment,
  getMercadoPagoPaymentStatus,
} from '../data/mercadoPago';

const AVAILABILITY_REFRESH_MS = 60_000;
const PAYMENT_STATUS_POLL_INTERVAL_MS = 10_000;

function formatCountdown(seconds) {
  if (!Number.isFinite(seconds)) return '--:--';
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safeSeconds / 60);
  const remainingSeconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
}

function getPaymentStatusErrorMessage(error) {
  if (error?.message === 'Could not update the reservation payment status.') {
    return 'Não foi possível atualizar o pagamento agora. Vamos tentar novamente automaticamente. Não faça outro pagamento enquanto este Pix estiver ativo.';
  }
  return error?.message || 'Não foi possível consultar o pagamento. Vamos tentar novamente automaticamente.';
}

function getPendingPaymentStorageKey(clientSlug) {
  return `pendingMercadoPagoPayment:${clientSlug}`;
}

function getPendingGoogleBookingStorageKey(clientSlug) {
  return `pendingGoogleBooking:${clientSlug}`;
}

function savePendingGoogleBooking(clientSlug, booking) {
  sessionStorage.setItem(
    getPendingGoogleBookingStorageKey(clientSlug),
    JSON.stringify(booking),
  );
}

function readPendingGoogleBooking(clientSlug) {
  try {
    const value = sessionStorage.getItem(getPendingGoogleBookingStorageKey(clientSlug));
    return value ? JSON.parse(value) : null;
  } catch {
    sessionStorage.removeItem(getPendingGoogleBookingStorageKey(clientSlug));
    return null;
  }
}

function formatDate(date) {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'full',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
}

function formatShortDate(date) {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

function toDateInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getRouteKey(route) {
  return route.split(' → ').map((place) => place.trim().toLocaleLowerCase()).sort().join('|');
}

function getTripAvailabilityKey(trip) {
  return `${trip.kind}:${trip.tripId}`;
}

function isBookingSummary(summary) {
  return Boolean(
    summary
    && typeof summary.date === 'string'
    && /^\d{4}-\d{2}-\d{2}$/.test(summary.date)
    && typeof summary.route === 'string'
    && typeof summary.departure === 'string'
    && Number.isFinite(Number(summary.passengerCount))
    && (summary.unitPrice === null || Number.isFinite(Number(summary.unitPrice)))
    && Number.isFinite(Number(summary.total)),
  );
}

function DestinationCard({ card, onBookingStart }) {
  const [imageStatus, setImageStatus] = useState('loading');

  return (
    <article className="destination-card">
      {imageStatus !== 'error' && (
        <img
          className={`destination-card__image${imageStatus === 'loaded' ? ' destination-card__image--revealed' : ''}`}
          src={card.imageUrl}
          alt=""
          aria-hidden="true"
          onLoad={() => setImageStatus('loaded')}
          onError={() => setImageStatus('error')}
        />
      )}
      <button
        className="booking-cta"
        type="button"
        onClick={() => onBookingStart(card.routeKey)}
      >
        Agende sua viagem
      </button>
      <span className="destination-card__origin">{card.originPlace}</span>
      <div className="destination-card__text">
        <h1>{card.destinationPlace}</h1>
      </div>
    </article>
  );
}

function ClientPage({ client, initialClientLoading = false }) {
  const location = useLocation();
  const navigate = useNavigate();
  const today = new Date();
  const minDate = toDateInputValue(today);
  const maxDateValue = new Date(today);
  const maxDateDay = maxDateValue.getDate();
  maxDateValue.setDate(1);
  maxDateValue.setMonth(maxDateValue.getMonth() + 3);
  maxDateValue.setDate(Math.min(
    maxDateDay,
    new Date(maxDateValue.getFullYear(), maxDateValue.getMonth() + 1, 0).getDate(),
  ));
  const maxDate = toDateInputValue(maxDateValue);
  const [scheduleState, setScheduleState] = useState({ config: null, error: '', loading: true });
  const [tripAvailability, setTripAvailability] = useState({
    byTrip: {},
    error: '',
    loading: false,
  });
  const [currentTime, setCurrentTime] = useState(() => new Date());

  const [dialogStep, setDialogStep] = useState(null);
  const [selectedDate, setSelectedDate] = useState('');
  const [calendarMonth, setCalendarMonth] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  );
  const [selectedTrip, setSelectedTrip] = useState(null);
  const [bookingFormStep, setBookingFormStep] = useState('details');
  const [selectedRouteKey, setSelectedRouteKey] = useState(null);
  const [showBookingDetails, setShowBookingDetails] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [isSubmittingBooking, setIsSubmittingBooking] = useState(false);
  const [promotionCode, setPromotionCode] = useState('');
  const [appliedPromotion, setAppliedPromotion] = useState(null);
  const [promotionState, setPromotionState] = useState({
    validating: false,
    error: '',
    message: '',
  });
  const [cancellationPolicyState, setCancellationPolicyState] = useState({
    policy: null,
    error: '',
    loading: true,
  });
  const [acceptedCancellationPolicyVersion, setAcceptedCancellationPolicyVersion] = useState(null);
  const [customerIdentity, setCustomerIdentity] = useState({
    email: '',
    checking: true,
    error: '',
  });
  const [storedCustomerProfile] = useState(() => readCustomerProfile());
  const [customerProfileStorageError, setCustomerProfileStorageError] = useState(
    storedCustomerProfile.error,
  );
  const [isSigningInWithGoogle, setIsSigningInWithGoogle] = useState(false);
  const [paymentState, setPaymentState] = useState({ payment: null, error: '', copied: false });
  const [paymentStatusError, setPaymentStatusError] = useState('');
  const [paymentClockNow, setPaymentClockNow] = useState(() => Date.now());
  const [nextPaymentCheckAt, setNextPaymentCheckAt] = useState(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState('pix');
  const [formData, setFormData] = useState({
    ...storedCustomerProfile.profile,
    passageiros: '1',
    observacao: '',
  });
  const checkoutRequestIdRef = useRef(null);
  const bookingDialogHistoryRef = useRef({ id: '', depth: -1 });
  const paymentStateRef = useRef(paymentState.payment);
  paymentStateRef.current = paymentState.payment;
  const destinationCards = getDestinationCards(scheduleState.config, client.image);
  const dateDialogRef = useRef(null);
  const tripsDialogRef = useRef(null);
  const bookingDialogRef = useRef(null);
  const activePayment = paymentState.payment;
  const pixPaymentRemainingSeconds = activePayment?.paymentMethod === 'credit_card'
    ? null
    : Number.isFinite(Date.parse(activePayment?.expiresAt ?? ''))
      ? Math.max(0, Math.ceil((Date.parse(activePayment.expiresAt) - paymentClockNow) / 1000))
      : null;
  const isPixPaymentExpired = activePayment?.paymentMethod !== 'credit_card'
    && ['pending', 'in_process'].includes(activePayment?.status)
    && pixPaymentRemainingSeconds === 0;
  const paymentCheckCountdown = nextPaymentCheckAt === null
    ? null
    : Math.max(0, Math.ceil((nextPaymentCheckAt - paymentClockNow) / 1000));

  const pushClientBookingDialogState = (
    dialogStep,
    bookingFormStep = null,
    startNewFlow = false,
  ) => {
    const state = createClientBookingHistoryState(
      startNewFlow ? null : bookingDialogHistoryRef.current,
      createCheckoutRequestId(),
      dialogStep,
      bookingFormStep,
    );
    navigate(
      `${window.location.pathname}${window.location.search}${window.location.hash}`,
      {
        state: {
          ...(location.state && typeof location.state === 'object' ? location.state : {}),
          [CLIENT_BOOKING_HISTORY_STATE_KEY]: state,
        },
        preventScrollReset: true,
      },
    );
    bookingDialogHistoryRef.current = { id: state.id, depth: state.depth };
    if (bookingFormStep) setBookingFormStep(bookingFormStep);
    setDialogStep(dialogStep);
  };

  const startClientBookingDialogFlow = (dialogStep, bookingFormStep = null) => {
    pushClientBookingDialogState(dialogStep, bookingFormStep, true);
  };

  const advanceClientBookingDialogFlow = (dialogStep, bookingFormStep = null) => {
    pushClientBookingDialogState(dialogStep, bookingFormStep);
  };

  const closeClientBookingDialogFlow = (fromBrowserBack = false) => {
    const flow = bookingDialogHistoryRef.current;
    bookingDialogHistoryRef.current = { id: '', depth: -1 };
    if (!fromBrowserBack && flow.id && flow.depth >= 0) {
      navigate(-(flow.depth + 1));
    }
    setDialogStep(null);
  };

  const returnToBookingReview = () => {
    const flow = bookingDialogHistoryRef.current;
    if (flow.id && flow.depth > 0) {
      navigate(-1);
      return;
    }
    setBookingFormStep('review');
  };

  useEffect(() => {
    if (!dialogStep) return undefined;

    const updateCurrentTime = () => setCurrentTime(new Date());
    updateCurrentTime();
    const intervalId = window.setInterval(updateCurrentTime, 15000);

    return () => window.clearInterval(intervalId);
  }, [dialogStep]);

  useEffect(() => {
    const payment = paymentState.payment;
    if (
      !payment
      || payment.paymentMethod === 'credit_card'
      || !['pending', 'in_process'].includes(payment.status)
    ) return undefined;

    const intervalId = window.setInterval(() => setPaymentClockNow(Date.now()), 1000);
    setPaymentClockNow(Date.now());
    return () => window.clearInterval(intervalId);
  }, [
    paymentState.payment?.bookingId,
    paymentState.payment?.expiresAt,
    paymentState.payment?.paymentMethod,
    paymentState.payment?.status,
  ]);

  useEffect(() => {
    let active = true;

    const pageTitle = `Táxi Náutico · ${client.name}`;
    document.title = pageTitle;

    const setMeta = (selector, attribute, value) => {
      let meta = document.head.querySelector(selector);
      if (!meta) {
        meta = document.createElement('meta');
        if (attribute === 'property') {
          meta.setAttribute('property', selector.match(/property=["']([^"']+)["']/)?.[1] ?? '');
        } else {
          meta.setAttribute('name', selector.match(/name=["']([^"']+)["']/)?.[1] ?? '');
        }
        document.head.appendChild(meta);
      }
      meta.setAttribute('content', value);
    };

    setMeta('meta[property="og:title"]', 'property', pageTitle);
    setMeta('meta[property="og:description"]', 'property',
      `Agende sua viagem com ${client.name}.`);
    setMeta('meta[property="og:url"]', 'property', window.location.href);
    setMeta('meta[property="og:image"]', 'property',
      `${window.location.origin}/share-icon.png`);
    setMeta('meta[name="twitter:title"]', 'name', pageTitle);
    setMeta('meta[name="twitter:description"]', 'name',
      `Agende sua viagem com ${client.name}.`);
    setMeta('meta[name="twitter:image"]', 'name',
      `${window.location.origin}/share-icon.png`);

    getCustomerSupabase().auth.getSession()
      .then(({ data, error }) => {
        if (error) throw error;
        const user = data.session?.user;
        const email = user?.email_confirmed_at
          ? normalizeEmail(user.email)
          : '';
        if (active) {
          setCustomerIdentity({ email, checking: false, error: '' });
          if (email) {
            setFormData((current) => ({ ...current, email }));
          }
        }
      })
      .catch((error) => {
        if (active) {
          setCustomerIdentity({
            email: '',
            checking: false,
            error: formatSupabaseError(error),
          });
        }
      });

    return () => {
      active = false;
      document.title = 'Táxi Náutico';
    };
  }, [client]);

  useEffect(() => {
    const { data } = getCustomerSupabase().auth.onAuthStateChange((event, session) => {
      const email = session?.user?.email_confirmed_at
        ? normalizeEmail(session.user.email)
        : '';

      if (event === 'SIGNED_OUT') {
        setCustomerIdentity({ email: '', checking: false, error: '' });
        return;
      }

      setCustomerIdentity({ email, checking: false, error: '' });
      if (email) {
        setFormData((current) => ({ ...current, email }));
      }
    });

    return () => {
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;
    getPublicScheduleConfig({ slug: client.slug })
      .then((config) => {
        if (!active) return;
        setScheduleState({ config, error: '', loading: false });
        if (getTripsForDate(config, minDate).length > 0) setSelectedDate(minDate);
      })
      .catch((error) => {
        if (active) setScheduleState({ config: null, error: error.message, loading: false });
      });

    return () => {
      active = false;
    };
  }, [client.slug, minDate]);

  useEffect(() => {
    let active = true;
    getPublicCancellationPolicy(client.slug)
      .then((policy) => {
        if (active) setCancellationPolicyState({ policy, error: '', loading: false });
      })
      .catch((error) => {
        if (active) {
          setCancellationPolicyState({ policy: null, error: error.message, loading: false });
        }
      });

    return () => {
      active = false;
    };
  }, [client.slug]);

  useEffect(() => {
    if (!scheduleState.config) return;

    const pendingBooking = readPendingGoogleBooking(client.slug);
    if (!pendingBooking) return;

    const trips = getTripsForDate(scheduleState.config, pendingBooking.selectedDate);
    const trip = trips.find((item) => (
      item.kind === pendingBooking.kind
      && item.route === pendingBooking.route
      && item.departure === pendingBooking.departure
    ));

    sessionStorage.removeItem(getPendingGoogleBookingStorageKey(client.slug));
    setSelectedRouteKey(pendingBooking.routeKey);
    setSelectedDate(pendingBooking.selectedDate);
    setSelectedTrip(trip ?? null);
    setAcceptedCancellationPolicyVersion(null);
    setPromotionCode('');
    setAppliedPromotion(null);
    setPromotionState({ validating: false, error: '', message: '' });
    setShowBookingDetails(false);
    setBookingError('');
    startClientBookingDialogFlow(trip ? 'booking' : 'trips', 'details');
  }, [client.slug, scheduleState.config]);

  useEffect(() => {
    if (dialogStep !== 'trips' || !selectedDate) return undefined;

    let active = true;
    let refreshInProgress = false;
    const loadAvailability = async (showLoading = false) => {
      if (
        !active
        || document.visibilityState === 'hidden'
        || refreshInProgress
      ) return;

      refreshInProgress = true;
      if (showLoading) {
        setTripAvailability({ byTrip: {}, error: '', loading: true });
      }

      try {
        const trips = await getPublicTripAvailability(client.slug, selectedDate);
        if (!active) return;
        setTripAvailability({
          byTrip: Object.fromEntries(
            trips.map((trip) => [getTripAvailabilityKey(trip), trip.remainingPassengers]),
          ),
          error: '',
          loading: false,
        });
      } catch (error) {
        if (active) {
          setTripAvailability({ byTrip: {}, error: error.message, loading: false });
        }
      } finally {
        refreshInProgress = false;
      }
    };

    loadAvailability(true);
    const availabilityRefresh = window.setInterval(
      () => loadAvailability(),
      AVAILABILITY_REFRESH_MS,
    );
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') loadAvailability();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      window.clearInterval(availabilityRefresh);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [client.slug, dialogStep, selectedDate]);

  useEffect(() => {
    if (!new URLSearchParams(location.search).has('payment_return')) return;

    window.history.replaceState(
      window.history.state,
      '',
      `${location.pathname}${location.hash}`,
    );
    const storageKey = getPendingPaymentStorageKey(client.slug);
    const storedPayment = sessionStorage.getItem(storageKey);
    if (!storedPayment) {
      setPaymentState({
        payment: null,
        error: 'Não foi possível localizar esta tentativa de pagamento neste navegador. Entre em contato com o operador antes de pagar novamente.',
        copied: false,
      });
    } else {
      try {
        const payment = JSON.parse(storedPayment);
        if (
          typeof payment.bookingId !== 'string'
          || typeof payment.checkoutToken !== 'string'
          || payment.paymentMethod !== 'credit_card'
        ) {
          throw new Error('Invalid stored checkout data.');
        }
        setPaymentState({
          payment: {
            ...payment,
            status: 'pending',
            customerEmail: typeof payment.customerEmail === 'string'
              ? payment.customerEmail
              : '',
            customerName: typeof payment.customerName === 'string'
              ? payment.customerName
              : '',
            bookingSummary: isBookingSummary(payment.bookingSummary)
              ? payment.bookingSummary
              : null,
          },
          error: '',
          copied: false,
        });
        startClientBookingDialogFlow('booking', 'details');
      } catch {
        sessionStorage.removeItem(storageKey);
        setPaymentState({
          payment: null,
          error: 'Não foi possível recuperar a tentativa de pagamento. Entre em contato com o operador antes de pagar novamente.',
          copied: false,
        });
      }
    }
  }, [client.slug, location.hash, location.pathname, location.search]);

  useEffect(() => {
    const dialogs = {
      date: dateDialogRef.current,
      trips: tripsDialogRef.current,
      booking: bookingDialogRef.current,
    };
    const activeDialog = dialogStep ? dialogs[dialogStep] : null;

    Object.values(dialogs).forEach((dialog) => {
      if (dialog?.open && dialog !== activeDialog) {
        dialog.close();
      }
    });

    if (activeDialog && !activeDialog.open) {
      activeDialog.showModal();
    }
  }, [dialogStep]);

  useEffect(() => {
    if (!dialogStep) return undefined;

    const handleBrowserBack = (event) => {
      const currentFlow = bookingDialogHistoryRef.current;
      if (!currentFlow.id) return;

      const historyState = readClientBookingHistoryState(event.state);
      if (historyState?.id !== currentFlow.id) {
        closeClientBookingDialogFlow(true);
        return;
      }

      bookingDialogHistoryRef.current = {
        id: historyState.id,
        depth: historyState.depth,
      };
      if (paymentStateRef.current) {
        closeClientBookingDialogFlow();
        return;
      }

      setDialogStep(historyState.dialogStep);
      if (historyState.bookingFormStep) {
        setBookingFormStep(historyState.bookingFormStep);
      }
    };

    window.addEventListener('popstate', handleBrowserBack);
    return () => window.removeEventListener('popstate', handleBrowserBack);
  }, [dialogStep, navigate]);

  useEffect(() => {
    const payment = paymentState.payment;
    if (
      payment?.paymentMethod === 'credit_card'
      && !['pending', 'in_process'].includes(payment.status)
    ) {
      sessionStorage.removeItem(getPendingPaymentStorageKey(client.slug));
    }
    if (!payment || !['pending', 'in_process'].includes(payment.status)) {
      setNextPaymentCheckAt(null);
      setPaymentStatusError('');
      return undefined;
    }

    let active = true;
    let requestInProgress = false;
    let checkImmediatelyAfterCurrent = false;
    let timerId;
    const scheduleNextCheck = () => {
      if (!active || document.visibilityState === 'hidden') {
        setNextPaymentCheckAt(null);
        return;
      }

      setNextPaymentCheckAt(Date.now() + PAYMENT_STATUS_POLL_INTERVAL_MS);
      timerId = window.setTimeout(checkStatus, PAYMENT_STATUS_POLL_INTERVAL_MS);
    };
    const checkStatus = async () => {
      if (
        !active
        || document.visibilityState === 'hidden'
        || requestInProgress
      ) return;

      requestInProgress = true;
      setNextPaymentCheckAt(null);
      try {
        const status = await getMercadoPagoPaymentStatus(payment.bookingId, payment.checkoutToken);
        if (active) {
          setPaymentStatusError('');
          setPaymentState((current) => ({
            ...current,
            payment: { ...current.payment, ...status },
          }));
        }
      } catch (statusError) {
        if (active) {
          setPaymentStatusError(getPaymentStatusErrorMessage(statusError));
        }
      } finally {
        requestInProgress = false;
        if (active) {
          if (document.visibilityState === 'hidden') {
            setNextPaymentCheckAt(null);
          } else if (checkImmediatelyAfterCurrent) {
            checkImmediatelyAfterCurrent = false;
            checkStatus();
          } else {
            scheduleNextCheck();
          }
        }
      }
    };

    checkStatus();
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        window.clearTimeout(timerId);
        timerId = undefined;
        setNextPaymentCheckAt(null);
        return;
      }

      window.clearTimeout(timerId);
      timerId = undefined;
      setNextPaymentCheckAt(null);
      if (requestInProgress) {
        checkImmediatelyAfterCurrent = true;
        return;
      }
      checkStatus();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      active = false;
      window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [
    client.slug,
    paymentState.payment?.bookingId,
    paymentState.payment?.checkoutToken,
    paymentState.payment?.paymentMethod,
    paymentState.payment?.status,
    paymentState.payment?.expiresAt,
  ]);

  const handleChange = (event) => {
    const { name, value } = event.target;
    const formattedValue = name === 'telefone'
      ? formatBrazilianPhone(value)
      : name === 'email'
        ? normalizeEmail(value)
        : value;
    const nextFormData = { ...formData, [name]: formattedValue };
    setFormData(nextFormData);

    if (['nome', 'telefone', 'email'].includes(name)) {
      setCustomerProfileStorageError(saveCustomerProfile({
        ...nextFormData,
        email: customerIdentity.email || nextFormData.email,
      }));
    }
  };

  const handleBookingStart = (routeKey) => {
    setSelectedRouteKey(routeKey);
    setSelectedDate('');
    setAcceptedCancellationPolicyVersion(null);
    setPromotionCode('');
    setAppliedPromotion(null);
    setPromotionState({ validating: false, error: '', message: '' });
    startClientBookingDialogFlow('date');
  };

  const handleGoogleForBooking = async () => {
    if (!selectedTrip) return;

    savePendingGoogleBooking(client.slug, {
      routeKey: getRouteKey(selectedTrip.route),
      selectedDate,
      kind: selectedTrip.kind,
      route: selectedTrip.route,
      departure: selectedTrip.departure,
    });

    setIsSigningInWithGoogle(true);
    try {
      await signInCustomerWithGoogle(
        client.slug,
        `${window.location.origin}/${encodeURIComponent(client.slug)}?google_auth=1`,
      );
    } catch (error) {
      sessionStorage.removeItem(getPendingGoogleBookingStorageKey(client.slug));
      setIsSigningInWithGoogle(false);
      setCustomerIdentity((current) => ({
        ...current,
        checking: false,
        error: error.message,
      }));
    }
  };

  const handleDateSubmit = (event) => {
    event.preventDefault();
    const tripsForDate = getTripsForDate(scheduleState.config, selectedDate);
    if (
      selectedDate >= minDate
      && selectedDate <= maxDate
      && tripsForDate.some((trip) => (
        selectedRouteKey === null || getRouteKey(trip.route) === selectedRouteKey
      ))
    ) {
      advanceClientBookingDialogFlow('trips');
    }
  };

  const firstWeekday = new Date(
    calendarMonth.getFullYear(),
    calendarMonth.getMonth(),
    1,
  ).getDay();
  const daysInMonth = new Date(
    calendarMonth.getFullYear(),
    calendarMonth.getMonth() + 1,
    0,
  ).getDate();
  const calendarDays = [
    ...Array(firstWeekday).fill(null),
    ...Array.from(
      { length: daysInMonth },
      (_, index) => new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), index + 1),
    ),
  ];
  const monthTitle = new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
  }).format(calendarMonth);
  const minMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const maxMonth = new Date(maxDateValue.getFullYear(), maxDateValue.getMonth(), 1);
  const canGoToPreviousMonth = calendarMonth > minMonth;
  const canGoToNextMonth = calendarMonth < maxMonth;
  const [origin, destination] = selectedTrip?.route.split(' → ') ?? [];
  const maxPassengers = selectedTrip
    ? Number(selectedTrip.capacity)
    : client.capacity;
  const tripUnitPrice = selectedTrip ? parseCurrencyValue(selectedTrip.price) : null;
  const estimatedTotal = tripUnitPrice === null
    ? null
    : Math.round(tripUnitPrice * Number(formData.passageiros) * 100) / 100;
  const promotionDiscount = appliedPromotion && estimatedTotal !== null
    ? calculatePromotionDiscount(
      estimatedTotal,
      appliedPromotion.discountType,
      Number(appliedPromotion.discountValue),
    )
    : 0;
  const estimatedPayableTotal = estimatedTotal === null
    ? null
    : Math.max(0, estimatedTotal - promotionDiscount);
  const isSelectedTripDeparturePassed = Boolean(
    selectedTrip && isTripDeparturePassed(selectedDate, selectedTrip.departure, currentTime),
  );
  const tripsForSelectedDate = selectedDate ? getTripsForDate(scheduleState.config, selectedDate) : [];
  const tripGroups = [
    { kind: 'weekly', title: 'Horários fixos', trips: tripsForSelectedDate },
    { kind: 'tour', title: 'Passeios', trips: tripsForSelectedDate },
    { kind: 'special', title: 'Datas especiais', trips: tripsForSelectedDate },
  ];
  const visibleTripGroups = tripGroups
    .map((group) => ({
      ...group,
      trips: sortTripsByDeparture(group.trips.filter((trip) => (
        trip.kind === group.kind
        && (selectedRouteKey === null || getRouteKey(trip.route) === selectedRouteKey)
      ))),
    }))
    .filter((group) => group.trips.length > 0);
  const hasTripsForSelectedDate = tripsForSelectedDate.some((trip) => (
    selectedRouteKey === null || getRouteKey(trip.route) === selectedRouteKey
  ));
  const canContinueToReview = !customerIdentity.checking
    && Boolean(formData.nome.trim())
    && Boolean(formData.telefone.trim())
    && isValidEmail(customerIdentity.email || formData.email);
  const canContinueToPayment = canContinueToReview
    && !cancellationPolicyState.loading
    && !cancellationPolicyState.error
    && acceptedCancellationPolicyVersion === cancellationPolicyState.policy?.version;

  const handleApplyPromotion = async (value = promotionCode) => {
    const code = normalizePromotionCode(value);
    if (!isValidPromotionCode(code)) {
      setPromotionState({
        validating: false,
        error: 'O formato do cupom deve ser AAAA11: 4 letras seguidas de 2 números.',
        message: '',
      });
      return;
    }

    setPromotionState({ validating: true, error: '', message: '' });
    if (estimatedTotal === null) {
      setPromotionState({
        validating: false,
        error: 'Selecione uma viagem antes de aplicar o cupom.',
        message: '',
      });
      return;
    }

    try {
      const promotion = await previewPromotion(client.slug, code, estimatedTotal);
      setAppliedPromotion(promotion);
      setPromotionCode(promotion.code);
      setPromotionState({
        validating: false,
        error: '',
        message: 'Cupom aplicado à reserva.',
      });
    } catch (error) {
      setAppliedPromotion(null);
      setPromotionState({ validating: false, error: error.message, message: '' });
    }
  };

  const handleRemovePromotion = () => {
    setPromotionCode('');
    setAppliedPromotion(null);
    setPromotionState({ validating: false, error: '', message: '' });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setBookingError('');
    if (selectedTrip && isTripDeparturePassed(selectedDate, selectedTrip.departure)) {
      setBookingError('O horário de saída já passou. Escolha outra viagem.');
      return;
    }

    const bookingEmail = customerIdentity.email || normalizeEmail(formData.email);
    if (!formData.nome.trim() || !formData.telefone.trim()) {
      setBookingError('Informe seu nome e telefone para continuar.');
      return;
    }

    if (!isValidEmail(bookingEmail)) {
      setBookingError('Informe um e-mail válido ou autentique-se com o Google para continuar.');
      return;
    }

    if (bookingFormStep === 'details') {
      advanceClientBookingDialogFlow('booking', 'review');
      return;
    }

    if (bookingFormStep === 'review') {
      try {
        const latestPolicy = await getPublicCancellationPolicy(client.slug);
        const policyChanged = cancellationPolicyState.policy
          && latestPolicy.version !== cancellationPolicyState.policy.version;
        setCancellationPolicyState({ policy: latestPolicy, error: '', loading: false });
        if (policyChanged) {
          setAcceptedCancellationPolicyVersion(null);
          setBookingError('A política de cancelamento mudou. Revise e aceite a nova regra antes de continuar.');
          return;
        }
        if (latestPolicy.version !== acceptedCancellationPolicyVersion) {
          setBookingError('Leia e aceite a política de cancelamento antes de continuar.');
          return;
        }
      } catch (policyError) {
        setCancellationPolicyState({
          policy: null,
          error: policyError.message,
          loading: false,
        });
        setBookingError(`Não foi possível confirmar a política de cancelamento: ${policyError.message}`);
        return;
      }
      advanceClientBookingDialogFlow('booking', 'payment');
      return;
    }

    try {
      const latestPolicy = await getPublicCancellationPolicy(client.slug);
      setCancellationPolicyState({ policy: latestPolicy, error: '', loading: false });
      if (latestPolicy.version !== acceptedCancellationPolicyVersion) {
        setAcceptedCancellationPolicyVersion(null);
        returnToBookingReview();
        setBookingError('A política de cancelamento mudou. Revise e aceite a nova regra antes de continuar.');
        return;
      }
    } catch (policyError) {
      setCancellationPolicyState({
        policy: null,
        error: policyError.message,
        loading: false,
      });
      setBookingError(`Não foi possível confirmar a política de cancelamento: ${policyError.message}`);
      return;
    }

    setIsSubmittingBooking(true);

    try {
      sessionStorage.removeItem(getPendingGoogleBookingStorageKey(client.slug));
      setCustomerProfileStorageError(saveCustomerProfile({
        ...formData,
        email: bookingEmail,
      }));
      if (!checkoutRequestIdRef.current) {
        checkoutRequestIdRef.current = createCheckoutRequestId();
      }
      const payment = await createMercadoPagoPayment(client.slug, {
        date: selectedDate,
        tripId: selectedTrip.tripId,
        kind: selectedTrip.kind,
        route: selectedTrip.route,
        departure: selectedTrip.departure,
        price: selectedTrip.price,
        nome: formData.nome.trim(),
        telefone: formatBrazilianPhone(formData.telefone),
        email: bookingEmail,
        passageiros: Number(formData.passageiros),
        observacao: formData.observacao.trim(),
        cancellationPolicyVersion: acceptedCancellationPolicyVersion,
        promotionCode: appliedPromotion?.code ?? null,
        ...(appliedPromotion && estimatedTotal !== null && estimatedPayableTotal !== null
          ? {
            promotionQuote: {
              subtotal: estimatedTotal,
              discount: promotionDiscount,
              total: estimatedPayableTotal,
            },
          }
          : {}),
      }, checkoutRequestIdRef.current, selectedPaymentMethod);
      if (payment.status === 'promotion_changed') {
        setAppliedPromotion((current) => current && ({
          ...current,
          discountType: payment.promotionDiscountType,
          discountValue: Number(payment.promotionDiscountValue),
        }));
        returnToBookingReview();
        setPromotionState({
          validating: false,
          error: '',
          message: 'As condições do cupom mudaram. Confira o novo desconto e total antes de continuar.',
        });
        checkoutRequestIdRef.current = null;
        return;
      }
      if (payment.status === 'cancellation_policy_changed') {
        setCancellationPolicyState({
          policy: {
            configured: payment.cancellationPolicyVersion > 0,
            version: payment.cancellationPolicyVersion,
            refundPercentage: payment.refundPercentage,
            minimumDays: payment.minimumDays,
            minimumHours: payment.minimumHours,
          },
          error: '',
          loading: false,
        });
        setAcceptedCancellationPolicyVersion(null);
        returnToBookingReview();
        setBookingError('A política de cancelamento mudou. Revise e aceite a nova regra antes de continuar.');
        checkoutRequestIdRef.current = null;
        return;
      }

      const customerEmail = bookingEmail;
      const customerName = formData.nome.trim();
      const bookingSummary = {
        date: selectedDate,
        route: selectedTrip.route,
        departure: selectedTrip.departure,
        passengerCount: Number(formData.passageiros),
        unitPrice: tripUnitPrice,
        promotionCode: payment.promotionCode ?? appliedPromotion?.code ?? null,
        promotionDiscount: Number(payment.promotionDiscount ?? promotionDiscount),
        subtotal: Number(payment.promotionSubtotal ?? estimatedTotal),
        total: Number(payment.amount),
      };

      if (payment.checkoutUrl) {
        const checkoutUrl = new URL(payment.checkoutUrl);
        if (
          checkoutUrl.protocol !== 'https:'
          || !['mercadopago.com', 'mercadopago.com.br'].some((domain) => (
            checkoutUrl.hostname === domain || checkoutUrl.hostname.endsWith(`.${domain}`)
          ))
        ) {
          throw new Error('O Mercado Pago retornou um endereço de checkout inválido.');
        }
        sessionStorage.setItem(
          getPendingPaymentStorageKey(client.slug),
          JSON.stringify({
            bookingId: payment.bookingId,
            checkoutToken: payment.checkoutToken,
            amount: payment.amount,
            expiresAt: payment.expiresAt,
            paymentMethod: 'credit_card',
            customerEmail,
            customerName,
            bookingSummary,
          }),
        );
        window.location.assign(checkoutUrl.toString());
        return;
      }
      setPaymentState({
        payment: {
          ...payment,
          paymentMethod: payment.status === 'not_required'
            ? null
            : payment.paymentMethod ?? selectedPaymentMethod,
          customerEmail,
          customerName,
          bookingSummary,
        },
        error: '',
        copied: false,
      });
    } catch (error) {
      setBookingError(`Não foi possível registrar a reserva: ${error.message}`);
    } finally {
      setIsSubmittingBooking(false);
    }
  };

  const handleDialogCancel = (event) => {
    event.preventDefault();
    const flow = bookingDialogHistoryRef.current;
    if (paymentState.payment || !flow.id || flow.depth <= 0) {
      closeClientBookingDialogFlow();
      return;
    }
    navigate(-1);
  };
  const handleCloseBooking = () => {
    sessionStorage.removeItem(getPendingGoogleBookingStorageKey(client.slug));
    closeClientBookingDialogFlow();
    if (paymentState.payment) return;

    setSelectedTrip(null);
    setAcceptedCancellationPolicyVersion(null);
    setBookingFormStep('details');
    setBookingError('');
    setFormData((current) => ({
      ...current,
      passageiros: '1',
      observacao: '',
    }));
    handleRemovePromotion();
    setSelectedPaymentMethod('pix');
    checkoutRequestIdRef.current = null;
  };
  const paymentConfirmed = ['paid', 'approved', 'not_required'].includes(paymentState.payment?.status);
  const whatsappContactUrl = getWhatsAppContactUrl(client.whatsappNumber);

  return (
    <div className="app-shell app-shell--customer" style={getPrimaryColorStyle(client.primaryColor)}>
      <SiteHeader
        brandTo={`/${client.slug}`}
        brandExtras={<span className="brand__client-name">{client.name}</span>}
        innerClassName="customer-topbar__inner"
        actions={(
          <nav className="nav" aria-label="Navegação do passageiro">
            <Link to={`/minhas-passagens?client=${encodeURIComponent(client.slug)}`}>
              Minhas passagens
            </Link>
          </nav>
        )}
      />

      <main className="container client-page">
        <section className="destination-grid" aria-label={`Viagens disponíveis para ${client.name}`}>
          {scheduleState.error && (
            <ManagementError message={`Não foi possível carregar os horários: ${scheduleState.error}`} />
          )}
          {(initialClientLoading || scheduleState.loading) && (
            <LoadingScreen message="Aguarde um momento..." inline />
          )}
          {!initialClientLoading && destinationCards.map((card) => (
            <DestinationCard
              key={`${card.routeKey}:${card.imageUrl}`}
              card={card}
              onBookingStart={handleBookingStart}
            />
          ))}
        </section>
        {paymentState.error && !paymentState.payment && (
          <ManagementError message={paymentState.error} />
        )}
      </main>

      <dialog
        className="booking-dialog booking-dialog--date booking-dialog--closable"
        ref={dateDialogRef}
        onCancel={handleDialogCancel}
      >
        <div className="section-head">
          <button
            className="booking-dialog__close"
            type="button"
            aria-label="Fechar seleção de data"
            onClick={closeClientBookingDialogFlow}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
          <SectionHeading
            label="Escolha uma data"
            info="Selecione uma data entre hoje e os próximos 3 meses."
            usePortal={false}
          >
            Escolha uma data
          </SectionHeading>
        </div>

        <form className="booking-form" onSubmit={handleDateSubmit}>
          <div className="date-picker">
            <div className="calendar-legend" aria-label="Legenda do calendário">
              <span className="calendar-legend__item">
                <span className="calendar-legend__sample calendar-legend__sample--today" aria-hidden="true" />
                Hoje
              </span>
              <span className="calendar-legend__item">
                <span className="calendar-legend__sample calendar-legend__sample--available" aria-hidden="true" />
                Livre
              </span>
              <span className="calendar-legend__item">
                <span className="calendar-legend__sample calendar-legend__sample--disabled" aria-hidden="true" />
                Desabilitado
              </span>
            </div>
            <div className="calendar-header">
              <button
                className="calendar-nav"
                type="button"
                aria-label="Mês anterior"
                disabled={!canGoToPreviousMonth}
                onClick={() => setCalendarMonth(
                  new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1),
                )}
              >
                ‹
              </button>
              <strong>{monthTitle}</strong>
              <button
                className="calendar-nav"
                type="button"
                aria-label="Próximo mês"
                disabled={!canGoToNextMonth}
                onClick={() => setCalendarMonth(
                  new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1),
                )}
              >
                ›
              </button>
            </div>
            <div className="calendar-grid" role="group" aria-label={monthTitle}>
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
                const tripsForDate = getTripsForDate(scheduleState.config, dateValue);
                const hasTrips = tripsForDate.some((trip) => (
                  selectedRouteKey === null || getRouteKey(trip.route) === selectedRouteKey
                ));
                const isDisabled = dateValue < minDate || dateValue > maxDate || !hasTrips;
                const isSelected = dateValue === selectedDate;
                const isToday = dateValue === minDate;

                return (
                  <button
                    className={`calendar-day${isDisabled ? ' calendar-day--disabled' : ''}${isSelected ? ' calendar-day--selected' : ''}${isToday ? ' calendar-day--today' : ''}`}
                    key={dateValue}
                    type="button"
                    aria-label={formatDate(dateValue)}
                    aria-pressed={isSelected}
                    aria-current={isToday ? 'date' : undefined}
                    disabled={isDisabled}
                    onClick={() => setSelectedDate(dateValue)}
                  >
                    {date.getDate()}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="dialog-actions">
            <button
              className="button button--primary"
              type="submit"
              disabled={!selectedDate || !hasTripsForSelectedDate}
            >
              Ver viagens
            </button>
          </div>
        </form>
      </dialog>

      <dialog
        className="booking-dialog booking-dialog--closable"
        ref={tripsDialogRef}
        onCancel={handleDialogCancel}
        aria-label="Escolha uma passagem"
      >
        <div className="section-head booking-dialog__trips-header">
          {visibleTripGroups[0] && <h2>{visibleTripGroups[0].title}</h2>}
          <button
            className="booking-dialog__close"
            type="button"
            aria-label="Fechar viagens disponíveis"
            onClick={closeClientBookingDialogFlow}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <div className="schedule-list">
          {tripAvailability.error && (
            <ManagementError message={`Não foi possível consultar as passagens disponíveis: ${tripAvailability.error}`} />
          )}
          {visibleTripGroups.map((group, groupIndex) => {
            const tripItems = group.trips.map((trip) => {
              const [tripOrigin, tripDestination] = trip.route.split(' → ');
              const tripPriceAmount = parseCurrencyValue(trip.price);
              const remainingPassengers = tripAvailability.byTrip[getTripAvailabilityKey(trip)];
              const isDeparturePassed = isTripDeparturePassed(
                selectedDate,
                trip.departure,
                currentTime,
              );
              const isAvailabilityUnavailable = tripAvailability.loading
                || Boolean(tripAvailability.error)
                || remainingPassengers === undefined
                || remainingPassengers === 0
                || tripPriceAmount === null;
              const formattedTripPrice = tripPriceAmount === null
                ? 'Preço indisponível'
                : formatCurrencyValue(tripPriceAmount);
              const availabilityLabel = isDeparturePassed
                ? 'Horário de saída encerrado'
                : tripAvailability.loading
                  ? 'Consultando disponibilidade...'
                : tripAvailability.error || remainingPassengers === undefined
                  ? 'Disponibilidade indisponível'
                  : remainingPassengers === 0
                    ? 'Esgotado'
                    : remainingPassengers === 1
                      ? 'Resta 1 passagem'
                      : `Restam ${remainingPassengers} passagens`;
              const purchaseActionLabel = isDeparturePassed
                ? 'Horário indisponível'
                : remainingPassengers === 0
                  ? 'Passagem esgotada'
                  : 'Comprar passagem';

              return (
                <article
                  className={`schedule-item schedule-item--ticket schedule-item--${trip.kind}${isDeparturePassed || isAvailabilityUnavailable ? ' schedule-item--unavailable' : ''}`}
                  key={`${trip.kind}-${trip.route}-${trip.departure}`}
                >
                  <span className="schedule-item__journey">
                    <span className="schedule-item__stop">
                      <span>Origem</span>
                      <strong>{tripOrigin}</strong>
                    </span>
                    <svg className="schedule-item__connector" viewBox="0 0 32 12" fill="none" aria-hidden="true">
                      <path d="M1 6h27m-5-5 5 5-5 5" />
                    </svg>
                    <span className="schedule-item__stop schedule-item__stop--destination">
                      <span>Destino</span>
                      <strong>{tripDestination}</strong>
                    </span>
                  </span>

                  <span className="schedule-item__trip-meta">
                    <span className="schedule-item__trip-meta-item schedule-item__trip-meta-item--date">
                      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <rect x="3.5" y="5" width="17" height="16" rx="2" />
                        <path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17" />
                      </svg>
                      Ida: {formatShortDate(selectedDate)}
                    </span>
                    <span className="schedule-item__trip-meta-divider" aria-hidden="true" />
                    <span className="schedule-item__trip-meta-item schedule-item__trip-meta-item--time">
                      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 7v5l3.5 2" />
                      </svg>
                      Saída: {formatTripTime(trip.departure)}
                    </span>
                    <span className="schedule-item__capacity" aria-live="polite">
                      {availabilityLabel}
                    </span>
                  </span>

                  <span className="schedule-item__offer">
                    <span className="schedule-item__fare">
                      <span>Por passageiro</span>
                      <strong>{formattedTripPrice}</strong>
                    </span>
                  </span>

                  <button
                    className="schedule-item__action"
                    type="button"
                    disabled={isDeparturePassed || isAvailabilityUnavailable}
                    onClick={() => {
                      setSelectedTrip(trip);
                      setAcceptedCancellationPolicyVersion(null);
                      setFormData((prev) => ({ ...prev, passageiros: '1' }));
                      setPromotionCode('');
                      setAppliedPromotion(null);
                      setPromotionState({ validating: false, error: '', message: '' });
                      setShowBookingDetails(false);
                      setBookingError('');
                      setPaymentState({ payment: null, error: '', copied: false });
                      setSelectedPaymentMethod('pix');
                      advanceClientBookingDialogFlow('booking', 'details');
                    }}
                  >
                    {purchaseActionLabel === 'Comprar passagem' && (
                      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path d="M3 4h2l2.1 11.1a2 2 0 0 0 2 1.6h8.7a2 2 0 0 0 1.9-1.4L22 9H7" />
                        <circle cx="10" cy="21" r="1" />
                        <circle cx="18" cy="21" r="1" />
                      </svg>
                    )}
                    {purchaseActionLabel}
                  </button>
                </article>
              );
            });

            return (
              <section className="schedule-category" key={group.kind}>
                {groupIndex > 0 && <h3>{group.title}</h3>}
                {tripItems}
              </section>
            );
          })}
        </div>

      </dialog>

      <dialog
        className={`booking-dialog booking-dialog--closable${paymentState.payment || bookingFormStep === 'payment' ? ' booking-dialog--payment' : ''}`}
        ref={bookingDialogRef}
        onCancel={handleDialogCancel}
      >
        {(selectedTrip || paymentState.payment) && (
          <>
            <div className="section-head">
              <button
                className="booking-dialog__close"
                type="button"
                aria-label="Fechar e cancelar agendamento"
                onClick={handleCloseBooking}
              >
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
              <h2>
                {paymentState.payment
                  ? paymentConfirmed
                    ? paymentState.payment.status === 'not_required'
                      ? 'Reserva confirmada'
                      : 'Pagamento confirmado'
                    : paymentState.payment.paymentMethod === 'credit_card'
                      ? 'Pagamento com cartão'
                      : 'Pagamento via Pix'
                  : bookingFormStep === 'payment'
                    ? estimatedPayableTotal === 0 ? 'Confirmar reserva' : 'Forma de pagamento'
                    : bookingFormStep === 'review'
                        ? 'Cupom e regras'
                    : 'Solicitar agendamento'}
              </h2>
              {!paymentState.payment && (
                <p aria-live="polite">
                  {bookingFormStep === 'details'
                    ? 'Etapa 1 de 3 · Dados do passageiro'
                    : bookingFormStep === 'review'
                      ? 'Etapa 2 de 3 · Cupom e regras de cancelamento'
                      : estimatedPayableTotal === 0
                        ? 'Etapa 3 de 3 · Confirmação'
                        : 'Etapa 3 de 3 · Forma de pagamento'}
                </p>
              )}
            </div>

            {paymentState.payment ? (
              <div className="booking-payment">
                {paymentConfirmed ? (
                  <>
                    <div className="booking-payment__confirmation">
                      <span className="booking-payment__success-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none">
                          <path d="m5 12 4.5 4.5L19 7" />
                        </svg>
                      </span>
                      <h3>{paymentState.payment.status === 'not_required' ? 'Reserva confirmada!' : 'Pagamento aprovado!'}</h3>
                      <p>
                        {paymentState.payment.status === 'not_required'
                          ? 'O cupom cobriu o valor total. Nenhum pagamento é necessário.'
                          : 'Sua reserva está confirmada.'}
                      </p>
                    </div>
                    {isBookingSummary(paymentState.payment.bookingSummary) && (
                      <section
                        className="booking-payment__summary"
                        aria-labelledby="booking-payment-summary-title"
                      >
                        <h3 id="booking-payment-summary-title">Resumo do pedido</h3>
                        <dl>
                          <div>
                            <dt>Data</dt>
                            <dd>{formatDate(paymentState.payment.bookingSummary.date)}</dd>
                          </div>
                          <div>
                            <dt>Trajeto</dt>
                            <dd>{paymentState.payment.bookingSummary.route.replace(' → ', ' para ')}</dd>
                          </div>
                          <div>
                            <dt>Horário</dt>
                            <dd>{formatTripTime(paymentState.payment.bookingSummary.departure)}</dd>
                          </div>
                          <div>
                            <dt>Passageiros</dt>
                            <dd>
                              {formatCountLabel(
                                paymentState.payment.bookingSummary.passengerCount,
                                'passageiro',
                                'passageiros',
                              )}
                            </dd>
                          </div>
                          {paymentState.payment.bookingSummary.unitPrice !== null && (
                            <div>
                              <dt>Valor por passageiro</dt>
                              <dd>{formatCurrencyValue(paymentState.payment.bookingSummary.unitPrice)}</dd>
                            </div>
                          )}
                          {paymentState.payment.bookingSummary.promotionCode && (
                            <>
                              <div>
                                <dt>Subtotal</dt>
                                <dd>
                                  {formatCurrencyValue(paymentState.payment.bookingSummary.subtotal)}
                                </dd>
                              </div>
                              <div>
                                <dt>Cupom</dt>
                                <dd>{paymentState.payment.bookingSummary.promotionCode}</dd>
                              </div>
                              <div>
                                <dt>Desconto</dt>
                                <dd>
                                  -{formatCurrencyValue(paymentState.payment.bookingSummary.promotionDiscount)}
                                </dd>
                              </div>
                            </>
                          )}
                          <div>
                            <dt>Pagamento</dt>
                            <dd>
                              {paymentState.payment.status === 'not_required'
                                ? 'Não necessário'
                                : paymentState.payment.paymentMethod === 'credit_card'
                                  ? 'Cartão'
                                  : 'Pix'}
                            </dd>
                          </div>
                        </dl>
                        <div className="booking-payment__summary-total">
                          <span>Total do pedido</span>
                          <strong>{formatCurrencyValue(paymentState.payment.amount)}</strong>
                        </div>
                      </section>
                    )}
                    <Link
                      className="button button--primary booking-payment__tickets"
                      to={`/minhas-passagens?client=${encodeURIComponent(client.slug)}`}
                      state={{
                        email: paymentState.payment.customerEmail,
                        name: paymentState.payment.customerName,
                        firstAccess: true,
                      }}
                    >
                      Ver minhas passagens
                    </Link>
                  </>
                ) : ['failed', 'expired', 'refunded', 'refund_pending'].includes(paymentState.payment.status) ? (
                  <>
                    <ManagementError message={
                      paymentState.payment.status === 'expired'
                        ? 'O prazo de pagamento expirou e a vaga foi liberada.'
                        : paymentState.payment.status === 'refunded'
                          ? 'O pagamento foi estornado. Entre em contato com o operador se tiver dúvidas.'
                          : paymentState.payment.status === 'refund_pending'
                            ? 'O pagamento precisa de análise do operador. Não faça outro pagamento.'
                            : 'O pagamento não foi aprovado.'
                    } />
                    <button
                      className="button button--primary"
                      type="button"
                      onClick={() => {
                        setPaymentState({ payment: null, error: '', copied: false });
                        setBookingError('');
                        checkoutRequestIdRef.current = null;
                      }}
                    >
                      Tentar novamente
                    </button>
                  </>
                ) : (
                  <>
                    <p>
                      {paymentState.payment.paymentMethod === 'credit_card'
                        ? 'Aguardando confirmação do pagamento com cartão pelo Mercado Pago.'
                        : 'Escaneie o QR Code ou copie o código Pix.'}{' '}
                      {paymentState.payment.paymentMethod === 'credit_card'
                        ? 'A vaga fica reservada até '
                        : 'Este Pix expira às '}
                      {formatSaoPauloTime(new Date(paymentState.payment.expiresAt))}.
                    </p>
                    {paymentState.payment.bookingSummary?.promotionCode && (
                      <div className="promotion-coupon__summary" role="status">
                        <strong>Cupom {paymentState.payment.bookingSummary.promotionCode}</strong>
                        <span>
                          Subtotal: {formatCurrencyValue(paymentState.payment.bookingSummary.subtotal)}
                        </span>
                        <span>
                          Desconto: -{formatCurrencyValue(paymentState.payment.bookingSummary.promotionDiscount)}
                        </span>
                      </div>
                    )}
                    {paymentState.payment.paymentMethod !== 'credit_card' && !isPixPaymentExpired
                      && paymentState.payment.qrCodeBase64 && (
                        <img
                          className="booking-payment__qr"
                          src={`data:image/png;base64,${paymentState.payment.qrCodeBase64}`}
                          alt="QR Code Pix do Mercado Pago"
                          width="240"
                          height="240"
                        />
                    )}
                    <p className="booking-payment__total">
                      <span>Total do pedido</span>
                      <strong>{formatCurrencyValue(paymentState.payment.amount)}</strong>
                    </p>
                    {paymentState.payment.paymentMethod !== 'credit_card' && (
                      <>
                        {isPixPaymentExpired ? (
                          <p className="booking-payment__expired" role="status">
                            O prazo do Pix terminou. Estamos confirmando o status; não tente pagar novamente.
                          </p>
                        ) : (
                          <>
                            <textarea
                              className="booking-payment__pix-code"
                              aria-label="Pix Copia e Cola"
                              readOnly
                              rows={3}
                              value={paymentState.payment.pixCopyPaste ?? ''}
                            />
                            <button
                              className="button button--primary booking-payment__copy"
                              type="button"
                              disabled={!paymentState.payment.pixCopyPaste}
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(paymentState.payment.pixCopyPaste);
                                  setPaymentState((current) => ({ ...current, copied: true, error: '' }));
                                } catch {
                                  setPaymentState((current) => ({
                                    ...current,
                                    error: 'Não foi possível copiar. Selecione e copie o código Pix manualmente.',
                                  }));
                                }
                              }}
                            >
                              {paymentState.copied ? 'Pix copiado!' : 'Copiar Pix Copia e Cola'}
                            </button>
                          </>
                        )}
                        <div className="booking-payment__timers" aria-label="Tempos do Pix">
                          <p>
                            <span>Próxima atualização</span>
                            <strong>
                              {paymentCheckCountdown === null
                                ? 'Consultando...'
                                : formatCountdown(paymentCheckCountdown)}
                            </strong>
                          </p>
                        </div>
                      </>
                    )}
                    {paymentState.error && <ManagementError message={paymentState.error} />}
                    {paymentStatusError && <ManagementError message={paymentStatusError} />}
                    <p className="booking-payment__status" role="status">
                      Aguardando confirmação do Mercado Pago...
                    </p>
                  </>
                )}
              </div>
            ) : (
              <>
            <button
              className="booking-details-toggle"
              type="button"
              aria-expanded={showBookingDetails}
              aria-controls="booking-details"
              onClick={() => setShowBookingDetails((visible) => !visible)}
            >
              Detalhes
            </button>
            {showBookingDetails && (
              <div className="summary-box booking-summary" id="booking-details">
                <p><strong>Data:</strong> {formatDate(selectedDate)}</p>
                <p><strong>Origem:</strong> {origin}</p>
                <p><strong>Destino:</strong> {destination}</p>
                <p><strong>Horário:</strong> {formatTripTime(selectedTrip.departure)}</p>
                <p><strong>Valor por passageiro:</strong> {formatCurrencyValue(selectedTrip.price)}</p>
                {estimatedTotal !== null && (
                  <p><strong>Subtotal:</strong> {formatCurrencyValue(estimatedTotal)}</p>
                )}
                {bookingFormStep !== 'details' && appliedPromotion && (
                  <>
                    <p><strong>Cupom:</strong> {appliedPromotion.code}</p>
                    <p><strong>Desconto:</strong> -{formatCurrencyValue(promotionDiscount)}</p>
                  </>
                )}
                {bookingFormStep !== 'details' && estimatedPayableTotal !== null && (
                  <p><strong>Total estimado:</strong> {formatCurrencyValue(estimatedPayableTotal)}</p>
                )}
              </div>
            )}

            <form className="booking-form" onSubmit={handleSubmit}>
              {bookingError && <ManagementError message={bookingError} />}
              {isSelectedTripDeparturePassed && (
                <ManagementError message="O horário de saída já passou. Esta viagem não está mais disponível para compra." />
              )}
              {customerProfileStorageError && (
                <ManagementError message={customerProfileStorageError} />
              )}
              {bookingFormStep === 'details' ? (
                <>
                  <label>
                    Nome
                    <input
                      type="text"
                      name="nome"
                      value={formData.nome}
                      onChange={handleChange}
                      placeholder="Seu nome"
                      required
                    />
                  </label>

                  <label>
                    Telefone
                    <input
                      type="tel"
                      inputMode="tel"
                      name="telefone"
                      value={formData.telefone}
                      onChange={handleChange}
                      placeholder="(00) 00000-0000"
                      required
                    />
                  </label>

                  {customerIdentity.checking ? (
                    <p role="status">Verificando o e-mail da sua conta...</p>
                  ) : customerIdentity.email ? (
                    <div className="booking-account-email" role="status">
                      <svg className="booking-account-email__logo" viewBox="0 0 48 48" aria-hidden="true">
                        <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-2 4.7-4.3 6.1l6.9 5.3c4-3.7 6-9.1 6-15.1Z" />
                        <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.9-5.3c-1.9 1.3-4.1 2-6.6 2-5.1 0-9.4-3.4-10.9-8.1l-7 5.4C9.5 39.5 16.2 44 24 44Z" />
                        <path fill="#FBBC05" d="M13.1 27.7c-.8-2.4-.8-5 0-7.4l-7-5.4c-3 5.7-3 12.5 0 18.2l7-5.4Z" />
                        <path fill="#EA4335" d="M24 9.2c3 0 5.8 1 7.9 3.1l5.9-5.9C34.1 3.1 29.5 1 24 1 16.2 1 9.5 5.5 6.1 12.3l7 5.4c1.5-4.7 5.8-8.5 10.9-8.5Z" />
                      </svg>
                      <div className="booking-account-email__content">
                        <span>Conta Google</span>
                        <strong>{customerIdentity.email}</strong>
                      </div>
                    </div>
                  ) : (
                    <>
                      {customerIdentity.error && (
                        <ManagementError message="Não foi possível verificar sua conta. Informe seu e-mail para continuar." />
                      )}
                      <div className="booking-email-choice">
                        <label>
                          E-mail
                          <input
                            type="email"
                            name="email"
                            autoComplete="email"
                            autoCapitalize="none"
                            spellCheck={false}
                            value={formData.email}
                            onChange={handleChange}
                            placeholder="voce@exemplo.com"
                            maxLength={254}
                            required
                          />
                        </label>
                        <button
                          className="customer-google-button booking-google-button"
                          type="button"
                          disabled={isSigningInWithGoogle}
                          onClick={handleGoogleForBooking}
                          aria-label="Autenticar com Google"
                        >
                          <svg viewBox="0 0 48 48" aria-hidden="true">
                            <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-2 4.7-4.3 6.1l6.9 5.3c4-3.7 6-9.1 6-15.1Z" />
                            <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.9-5.3c-1.9 1.3-4.1 2-6.6 2-5.1 0-9.4-3.4-10.9-8.1l-7 5.4C9.5 39.5 16.2 44 24 44Z" />
                            <path fill="#FBBC05" d="M13.1 27.7c-.8-2.4-.8-5 0-7.4l-7-5.4c-3 5.7-3 12.5 0 18.2l7-5.4Z" />
                            <path fill="#EA4335" d="M24 9.2c3 0 5.8 1 7.9 3.1l5.9-5.9C34.1 3.1 29.5 1 24 1 16.2 1 9.5 5.5 6.1 12.3l7 5.4c1.5-4.7 5.8-8.5 10.9-8.5Z" />
                          </svg>
                          {isSigningInWithGoogle ? 'Conectando...' : 'Usar Google'}
                        </button>
                      </div>
                    </>
                  )}

                  <div className="passenger-field">
                    <span className="passenger-field__label" id="passenger-count-label">Passageiros</span>
                    <div className="passenger-control" aria-labelledby="passenger-count-label">
                      <button
                        className="passenger-control__button"
                        type="button"
                        aria-label="Diminuir passageiros"
                        disabled={Number(formData.passageiros) <= 1}
                        onClick={() => setFormData((prev) => ({
                          ...prev,
                          passageiros: String(Math.max(1, Number(prev.passageiros) - 1)),
                        }))}
                      >
                        -
                      </button>
                      <output className="passenger-control__value" aria-live="polite">
                        {formData.passageiros}
                      </output>
                      <button
                        className="passenger-control__button"
                        type="button"
                        aria-label="Aumentar passageiros"
                        disabled={Number(formData.passageiros) >= maxPassengers}
                        onClick={() => setFormData((prev) => ({
                          ...prev,
                          passageiros: String(Math.min(maxPassengers, Number(prev.passageiros) + 1)),
                        }))}
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <label>
                    Observação
                    <textarea
                      name="observacao"
                      value={formData.observacao}
                      onChange={handleChange}
                      placeholder="Alguma informação adicional?"
                    />
                  </label>
                </>
              ) : bookingFormStep === 'review' ? (
                <>
                  <div className="promotion-coupon">
                    <label className="promotion-coupon__field">
                      Cupom promocional
                      <input
                        type="text"
                        autoCapitalize="characters"
                        autoComplete="off"
                        maxLength={6}
                        value={promotionCode}
                        placeholder="AAAA11"
                        disabled={promotionState.validating}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') event.preventDefault();
                        }}
                        onChange={(event) => {
                          const code = normalizePromotionCode(event.target.value);
                          setPromotionCode(code);
                          setAppliedPromotion(null);
                          if (code.length === 6) {
                            void handleApplyPromotion(code);
                          } else {
                            setPromotionState({ validating: false, error: '', message: '' });
                          }
                        }}
                      />
                    </label>
                    {promotionState.error && (
                      <ManagementError message={promotionState.error} />
                    )}
                    {promotionState.message && (
                      <p className="promotion-coupon__feedback management-success" role="status">
                        {promotionState.message}
                      </p>
                    )}
                  </div>

                  {appliedPromotion && (
                    <div className="promotion-coupon__summary" role="status">
                      <strong>Cupom {appliedPromotion.code} aplicado</strong>
                      {estimatedTotal !== null && (
                        <span>Subtotal: {formatCurrencyValue(estimatedTotal)}</span>
                      )}
                      <span>Desconto: -{formatCurrencyValue(promotionDiscount)}</span>
                      {estimatedPayableTotal !== null && (
                        <span>Total: {formatCurrencyValue(estimatedPayableTotal)}</span>
                      )}
                      <button
                        className="promotion-coupon__remove"
                        type="button"
                        onClick={handleRemovePromotion}
                      >
                        Remover cupom
                      </button>
                    </div>
                  )}

                  <section className="cancellation-policy-acceptance">
                    <h3>Regras de cancelamento</h3>
                    {cancellationPolicyState.loading ? (
                      <p role="status">Carregando política de cancelamento...</p>
                    ) : cancellationPolicyState.error ? (
                      <ManagementError message={`Não foi possível carregar a política: ${cancellationPolicyState.error}`} />
                    ) : cancellationPolicyState.policy ? (
                      <>
                        <p>
                          {formatCancellationPolicyNotice(cancellationPolicyState.policy)}
                        </p>
                        <label>
                          <input
                            type="checkbox"
                            checked={acceptedCancellationPolicyVersion === cancellationPolicyState.policy.version}
                            onChange={(event) => {
                              setAcceptedCancellationPolicyVersion(
                                event.target.checked
                                  ? cancellationPolicyState.policy.version
                                  : null,
                              );
                              setBookingError('');
                            }}
                          />
                          Li e aceito as regras de cancelamento desta reserva.
                        </label>
                      </>
                    ) : null}
                  </section>
                </>
              ) : (
                <>
                  {estimatedPayableTotal === 0 ? (
                    <p className="promotion-coupon__summary" role="status">
                      O cupom cobre o total da reserva. Não será solicitado pagamento.
                    </p>
                  ) : (
                    <fieldset className="payment-method-options">
                      <label className={`payment-method-option payment-method-option--card${selectedPaymentMethod === 'credit_card' ? ' payment-method-option--selected' : ''}`}>
                        <input
                          type="radio"
                          name="paymentMethod"
                          value="credit_card"
                          checked={selectedPaymentMethod === 'credit_card'}
                          onChange={() => setSelectedPaymentMethod('credit_card')}
                        />
                        <span className="payment-method-option__icon-wrap" aria-hidden="true">
                          <svg className="payment-method-option__icon" viewBox="0 0 24 24" fill="none">
                            <rect x="3" y="5" width="18" height="14" rx="2" />
                            <path d="M3 10h18M7 15h3" />
                          </svg>
                        </span>
                        <span className="payment-method-option__copy">
                          <strong>Cartão de crédito ou débito</strong>
                          <small className="payment-method-option__hint">Checkout seguro</small>
                        </span>
                        {selectedPaymentMethod === 'credit_card' && (
                          <span className="payment-method-option__details">
                            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                              <rect x="5" y="10" width="14" height="11" rx="2" />
                              <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3" />
                            </svg>
                            <span>Você informará os dados do cartão no checkout seguro do Mercado Pago.</span>
                          </span>
                        )}
                      </label>
                      <label className={`payment-method-option payment-method-option--pix${selectedPaymentMethod === 'pix' ? ' payment-method-option--selected' : ''}`}>
                        <input
                          type="radio"
                          name="paymentMethod"
                          value="pix"
                          checked={selectedPaymentMethod === 'pix'}
                          onChange={() => setSelectedPaymentMethod('pix')}
                        />
                        <span className="payment-method-option__icon-wrap" aria-hidden="true">
                          <svg className="payment-method-option__icon payment-method-option__icon--pix" viewBox="0 0 24 24">
                            <path d="M10.6 3.4a2 2 0 0 1 2.8 0L16 6l-4 4-4-4 2.6-2.6ZM20.6 10.6a2 2 0 0 1 0 2.8L18 16l-4-4 4-4 2.6 2.6ZM13.4 20.6a2 2 0 0 1-2.8 0L8 18l4-4 4 4-2.6 2.6ZM3.4 13.4a2 2 0 0 1 0-2.8L6 8l4 4-4 4-2.6-2.6Z" />
                          </svg>
                        </span>
                        <span className="payment-method-option__copy">
                          <strong>Pix</strong>
                          <small className="payment-method-option__hint">Pagamento instantâneo</small>
                        </span>
                      </label>
                    </fieldset>
                  )}
                </>
              )}

              <div className={`dialog-actions${bookingFormStep === 'payment' ? ' dialog-actions--payment' : ' dialog-actions--booking-details'}`}>
                {bookingFormStep === 'details' ? (
                  <button
                    type="submit"
                    className="button button--primary"
                    disabled={
                      !canContinueToReview
                      || isSelectedTripDeparturePassed
                      || promotionState.validating
                    }
                  >
                    Continuar para cupom e regras
                  </button>
                ) : bookingFormStep === 'review' ? (
                  <button
                    type="submit"
                    className="button button--primary"
                    disabled={
                      !canContinueToPayment
                      || promotionState.validating
                      || isSelectedTripDeparturePassed
                    }
                  >
                    Continuar para pagamento
                  </button>
                ) : (
                  <>
                    <button
                      type="submit"
                      className="button button--primary"
                      disabled={
                        isSubmittingBooking
                        || !canContinueToPayment
                        || isSelectedTripDeparturePassed
                      }
                    >
                      {isSubmittingBooking
                        ? 'Preparando pagamento...'
                        : estimatedPayableTotal === 0
                          ? 'Confirmar reserva sem pagamento'
                          : selectedPaymentMethod === 'credit_card'
                            ? 'Pagar com cartão'
                            : 'Gerar Pix'}
                    </button>
                  </>
                )}
              </div>
            </form>
              </>
            )}
          </>
        )}
      </dialog>
      <BrandFooter above="customer" />
      <CustomerBottomNav
        clientSlug={client.slug}
        whatsappContactUrl={whatsappContactUrl}
      />
    </div>
  );
}

export default ClientPage;
