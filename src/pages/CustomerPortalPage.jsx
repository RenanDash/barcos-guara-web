import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import AccountMenu from '../components/AccountMenu';
import BrandFooter from '../components/BrandFooter';
import CustomerBottomNav from '../components/CustomerBottomNav';
import LoadingScreen from '../components/LoadingScreen';
import ManagementError from '../components/ManagementError';
import SiteHeader from '../components/SiteHeader';
import SectionHeading from '../components/SectionHeading';
import { getCustomerSupabase } from '../data/supabase';
import { isValidEmail, normalizeEmail } from '../data/inputMasks';
import { getWhatsAppContactUrl } from '../data/whatsapp';
import { getPrimaryColorStyle } from '../data/primaryColor';
import { formatCountLabel } from '../data/countLabel';
import {
  formatSaoPauloTime,
  formatTripTime,
  isTripDeparturePassed,
} from '../data/scheduleTime';
import {
  getVerifiedCustomerBookings,
  requestPasswordReset,
  resumeCustomerPendingPayment,
  signInCustomer,
  signInCustomerWithGoogle,
  signOutCustomer,
  signUpCustomer,
  updateCustomerPassword,
} from '../data/customerAuth';
import {
  createCustomerCancellation,
  getCustomerCancellationRequests,
  getPublicCancellationPolicy,
  previewBookingCancellation,
  resumeBookingCancellation,
} from '../data/cancellationStorage';
import {
  formatCancellationPolicyNotice,
  getCancellationStatusLabel,
} from '../data/cancellationRules';

const paymentLabels = {
  not_required: 'Pagamento não registrado',
  pending: 'Aguardando pagamento',
  paid: 'Pago',
  failed: 'Pagamento recusado',
  expired: 'Pagamento expirado',
  refunded: 'Estornado',
  refund_pending: 'Estorno em análise',
};

const paymentStatusFilters = [
  { status: 'paid', label: 'Pago' },
  { status: 'all', label: 'Todas' },
  { status: 'pending', label: 'Pendente' },
  { status: 'expired', label: 'Expirado' },
  { status: 'failed', label: 'Recusado' },
  { status: 'refunded', label: 'Estornado' },
  { status: 'refund_pending', label: 'Estorno em análise' },
  { status: 'not_required', label: 'Sem cobrança' },
];

const BOOKING_STATUS_REFRESH_SECONDS = 10;
const managerEmailSuffix = '@manager.barcos-guara.invalid';

function isCustomerCredentialId(value) {
  const email = normalizeEmail(value);
  return isValidEmail(email) && !email.endsWith(managerEmailSuffix);
}

async function saveBrowserPasswordCredential(email, password) {
  const PasswordCredential = window.PasswordCredential;
  if (
    !isCustomerCredentialId(email)
    || !window.isSecureContext
    || typeof PasswordCredential !== 'function'
    || typeof navigator.credentials?.store !== 'function'
  ) {
    return;
  }

  try {
    await navigator.credentials.store(new PasswordCredential({ id: email, password }));
  } catch (credentialError) {
    console.error('Não foi possível salvar a credencial do passageiro no navegador:', credentialError.message);
  }
}

function formatTravelDate(date) {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeZone: 'UTC' })
    .format(new Date(`${date}T12:00:00Z`));
}

function formatBookingDateTime(value) {
  if (typeof value !== 'string' || !value) return 'Indisponível';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Indisponível';
  const formattedDate = new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(date);
  return `${formattedDate}, ${formatSaoPauloTime(date)}`;
}

function formatCancellationCurrency(value) {
  if (value === null || value === undefined) return 'Valor a analisar';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

function formatPixExpirationTime(expiresAt) {
  if (typeof expiresAt !== 'string' || !expiresAt) return '';
  const expirationDate = new Date(expiresAt);
  if (Number.isNaN(expirationDate.getTime())) return '';
  return formatSaoPauloTime(expirationDate);
}

function CustomerPortalPage({ clients = [], initialClientLoading = false }) {
  const location = useLocation();
  const clientSlug = new URLSearchParams(location.search).get('client');
  const client = clients.find((item) => item.slug === clientSlug);
  const purchaseEmail = typeof location.state?.email === 'string'
    ? normalizeEmail(location.state.email)
    : '';
  const purchaseName = typeof location.state?.name === 'string'
    ? location.state.name.trim()
    : '';
  const firstAccessRequested = location.state?.firstAccess === true;
  const clientHomePath = clientSlug ? `/${encodeURIComponent(clientSlug)}` : '/';
  const whatsappContactUrl = getWhatsAppContactUrl(client?.whatsappNumber);
  const firstAccessDialogRef = useRef(null);
  const cancellationConfirmationDialogRef = useRef(null);
  const autoSignInAttemptedRef = useRef(false);
  const [user, setUser] = useState(null);
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const [isPasswordChangeOpen, setIsPasswordChangeOpen] = useState(false);
  const [newCustomerPassword, setNewCustomerPassword] = useState('');
  const [confirmCustomerPassword, setConfirmCustomerPassword] = useState('');
  const [passwordChangeError, setPasswordChangeError] = useState('');
  const [passwordChangeMessage, setPasswordChangeMessage] = useState('');
  const [isSavingCustomerPassword, setIsSavingCustomerPassword] = useState(false);
  const [bookings, setBookings] = useState([]);
  const [cancellationRequests, setCancellationRequests] = useState([]);
  const [selectedCancellationBookingId, setSelectedCancellationBookingId] = useState('');
  const [cancellationDrafts, setCancellationDrafts] = useState({});
  const [cancellationQuotes, setCancellationQuotes] = useState({});
  const [cancellationDialogPolicyState, setCancellationDialogPolicyState] = useState({
    policy: null,
    error: '',
    loading: false,
  });
  const [cancellationErrors, setCancellationErrors] = useState({});
  const [cancellationMessages, setCancellationMessages] = useState({});
  const [loadingCancellationId, setLoadingCancellationId] = useState('');
  const [submittingCancellationId, setSubmittingCancellationId] = useState('');
  const [cancellationConfirmationBookingId, setCancellationConfirmationBookingId] = useState('');
  const [pendingPixBookingId, setPendingPixBookingId] = useState('');
  const [pendingPix, setPendingPix] = useState(null);
  const [pendingPixLoadingId, setPendingPixLoadingId] = useState('');
  const [pendingPixError, setPendingPixError] = useState('');
  const [copiedPendingPix, setCopiedPendingPix] = useState(false);
  const [copiedBookingId, setCopiedBookingId] = useState('');
  const [bookingIdCopyError, setBookingIdCopyError] = useState('');
  const [bookingRefreshCountdown, setBookingRefreshCountdown] = useState(BOOKING_STATUS_REFRESH_SECONDS);
  const [isRefreshingBookings, setIsRefreshingBookings] = useState(false);
  const [bookingRefreshError, setBookingRefreshError] = useState('');
  const [selectedPaymentStatus, setSelectedPaymentStatus] = useState('paid');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [isResetRequest, setIsResetRequest] = useState(false);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(
    new URLSearchParams(window.location.search).has('password_reset'),
  );
  const [name, setName] = useState(purchaseName);
  const [email, setEmail] = useState(purchaseEmail);
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [showFirstAccess, setShowFirstAccess] = useState(firstAccessRequested);
  const hasPendingPayments = bookings.some((booking) => booking.payment_status === 'pending');
  const hasPendingCancellations = cancellationRequests.some((request) => (
    ['refund_pending', 'manual_refund_pending', 'review_required', 'refund_failed']
      .includes(request.status)
  ));
  const hasOpenPendingPix = Boolean(
    pendingPixBookingId && pendingPix && pendingPixLoadingId === '',
  );
  const cancellationConfirmationBooking = bookings.find(
    (booking) => booking.id === cancellationConfirmationBookingId,
  );
  const cancellationConfirmationQuote = cancellationQuotes[cancellationConfirmationBookingId];
  const cancellationDialogBooking = bookings.find(
    (booking) => booking.id === selectedCancellationBookingId,
  );
  const cancellationDialogClientSlug = cancellationDialogBooking?.client_slug ?? '';
  const cancellationDialogQuote = cancellationQuotes[selectedCancellationBookingId];
  const cancellationDialogPassengerCount = Number(
    cancellationDrafts[selectedCancellationBookingId] ?? 1,
  );
  const cancellationDialogCompletedCount = cancellationRequests
    .filter((request) => (
      request.booking_id === selectedCancellationBookingId
      && ['cancelled_no_refund', 'refunded_partial', 'refunded_full'].includes(request.status)
    ))
    .reduce((total, request) => total + Number(request.passenger_count), 0);
  const cancellationDialogActivePassengerCount = cancellationDialogBooking
    ? Math.max(
      Number(cancellationDialogBooking.passengers) - cancellationDialogCompletedCount,
      0,
    )
    : 0;

  useEffect(() => {
    if (!user || bookings.length === 0) return undefined;

    const intervalId = window.setInterval(() => setCurrentTime(new Date()), 15_000);
    return () => window.clearInterval(intervalId);
  }, [user, bookings.length]);

  const loadBookings = async () => {
    const [customerBookings, customerCancellationRequests] = await Promise.all([
      getVerifiedCustomerBookings(clientSlug),
      getCustomerCancellationRequests(),
    ]);
    setBookings(customerBookings);
    setCancellationRequests(customerCancellationRequests);
  };

  useEffect(() => {
    if (purchaseEmail) setEmail(purchaseEmail);
    if (purchaseName) setName(purchaseName);
  }, [purchaseEmail, purchaseName]);

  useEffect(() => {
    const dialog = firstAccessDialogRef.current;
    if (showFirstAccess && dialog && !dialog.open) dialog.showModal();
    if (!showFirstAccess && dialog?.open) dialog.close();
  }, [showFirstAccess]);

  useEffect(() => {
    const dialog = cancellationConfirmationDialogRef.current;
    if (selectedCancellationBookingId && dialog && !dialog.open) dialog.showModal();
    if (!selectedCancellationBookingId && dialog?.open) dialog.close();
  }, [selectedCancellationBookingId]);

  useEffect(() => {
    if (!selectedCancellationBookingId) return undefined;

    let active = true;
    setCancellationDialogPolicyState({ policy: null, error: '', loading: true });

    if (!cancellationDialogClientSlug) {
      setCancellationDialogPolicyState({
        policy: null,
        error: 'Não foi possível identificar a operadora desta reserva.',
        loading: false,
      });
      return () => {
        active = false;
      };
    }

    getPublicCancellationPolicy(cancellationDialogClientSlug)
      .then((policy) => {
        if (active) {
          setCancellationDialogPolicyState({ policy, error: '', loading: false });
        }
      })
      .catch((policyError) => {
        if (active) {
          setCancellationDialogPolicyState({
            policy: null,
            error: policyError.message,
            loading: false,
          });
        }
      });

    return () => {
      active = false;
    };
  }, [selectedCancellationBookingId, cancellationDialogClientSlug]);

  useEffect(() => {
    if (!selectedCancellationBookingId) return undefined;

    let active = true;
    setLoadingCancellationId(selectedCancellationBookingId);
    setCancellationErrors((current) => ({
      ...current,
      [selectedCancellationBookingId]: '',
    }));
    setCancellationMessages((current) => ({
      ...current,
      [selectedCancellationBookingId]: '',
    }));

    previewBookingCancellation(
      selectedCancellationBookingId,
      cancellationDialogPassengerCount,
    )
      .then((quote) => {
        if (!active) return;
        setCancellationQuotes((current) => ({
          ...current,
          [selectedCancellationBookingId]: quote,
        }));
        if (!quote.canCancel) {
          setCancellationErrors((current) => ({
            ...current,
            [selectedCancellationBookingId]: quote.reason
              || 'Não foi possível cancelar estas passagens.',
          }));
        }
      })
      .catch((previewError) => {
        if (!active) return;
        setCancellationQuotes((current) => ({
          ...current,
          [selectedCancellationBookingId]: null,
        }));
        setCancellationErrors((current) => ({
          ...current,
          [selectedCancellationBookingId]: previewError.message,
        }));
      })
      .finally(() => {
        if (!active) return;
        setLoadingCancellationId((current) => (
          current === selectedCancellationBookingId ? '' : current
        ));
      });

    return () => {
      active = false;
    };
  }, [selectedCancellationBookingId, cancellationDialogPassengerCount]);

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      try {
        const { data: { session }, error: sessionError } = await (
          getCustomerSupabase().auth.getSession()
        );
        if (sessionError) throw sessionError;
        const matchesPurchaseEmail = !purchaseEmail
          || session?.user.email?.toLowerCase() === purchaseEmail;
        if (session && !isPasswordRecovery && matchesPurchaseEmail) {
          if (active) setUser(session.user);
          if (active) setShowFirstAccess(false);
          await loadBookings();
        } else if (session && !matchesPurchaseEmail) {
          if (active) setUser(null);
        }
      } catch (loadError) {
        if (active) setError(loadError.message);
      } finally {
        if (active) setLoading(false);
      }
    };

    initialize();
    const { data: { subscription } } = getCustomerSupabase().auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      } else if (
        session
        && !isPasswordRecovery
        && (!purchaseEmail || session.user.email?.toLowerCase() === purchaseEmail)
      ) {
        setUser(session.user);
        setShowFirstAccess(false);
        if (event === 'SIGNED_IN') {
          window.setTimeout(() => {
            loadBookings().catch((loadError) => {
              if (active) setError(loadError.message);
            });
          }, 0);
        }
      } else if (
        !session
        || (session && purchaseEmail && session.user.email?.toLowerCase() !== purchaseEmail)
      ) {
        setUser(null);
      }
    });

    return () => {
      active = false;
      subscription?.unsubscribe();
    };
  }, [purchaseEmail]);

  useEffect(() => {
    if (
      loading
      || user
      || isPasswordRecovery
      || isResetRequest
      || showFirstAccess
      || autoSignInAttemptedRef.current
    ) {
      return undefined;
    }

    const PasswordCredential = window.PasswordCredential;
    if (
      !window.isSecureContext
      || typeof PasswordCredential !== 'function'
      || typeof navigator.credentials?.get !== 'function'
    ) {
      return undefined;
    }

    autoSignInAttemptedRef.current = true;
    let active = true;
    navigator.credentials.get({ password: true, mediation: 'silent' })
      .then(async (credential) => {
        if (
          !active
          || !credential
          || credential.type !== 'password'
          || !isCustomerCredentialId(credential.id)
          || typeof credential.password !== 'string'
          || !credential.password
        ) {
          return;
        }

        const credentialEmail = credential.id.trim().toLowerCase();
        if (purchaseEmail && credentialEmail !== purchaseEmail) return;

        setSubmitting(true);
        setEmail(credentialEmail);
        setError('');
        try {
          const signedInUser = await signInCustomer(credentialEmail, credential.password);
          if (active) {
            setUser(signedInUser);
            await loadBookings();
          }
        } catch (autoSignInError) {
          if (active) setError(`Não foi possível entrar com a conta salva: ${autoSignInError.message}`);
        } finally {
          if (active) setSubmitting(false);
        }
      })
      .catch((credentialError) => {
        if (!active) return;
        if (['AbortError', 'NotAllowedError'].includes(credentialError.name)) return;
        console.error('Não foi possível consultar as credenciais salvas do passageiro:', credentialError.message);
      });

    return () => {
      active = false;
    };
  }, [
    isPasswordRecovery,
    isResetRequest,
    loading,
    purchaseEmail,
    showFirstAccess,
    user,
  ]);

  useEffect(() => {
    if (
      loading
      || !user
      || isPasswordRecovery
      || (!hasPendingPayments && !hasPendingCancellations)
    ) {
      setBookingRefreshCountdown(BOOKING_STATUS_REFRESH_SECONDS);
      setIsRefreshingBookings(false);
      return undefined;
    }

    let active = true;
    let refreshInProgress = false;
    let refreshOnResume = false;
    let secondsRemaining = BOOKING_STATUS_REFRESH_SECONDS;
    setBookingRefreshCountdown(secondsRemaining);
    setBookingRefreshError('');

    const refreshBookings = async () => {
      if (!active || document.visibilityState === 'hidden') return;
      if (refreshInProgress) {
        refreshOnResume = true;
        return;
      }

      refreshInProgress = true;
      setIsRefreshingBookings(true);
      try {
        const [customerBookings, customerRequests] = await Promise.all([
          getVerifiedCustomerBookings(clientSlug),
          getCustomerCancellationRequests(),
        ]);
        if (!active) return;

        const pendingCardBookings = customerBookings.filter(
          (booking) => booking.payment_status === 'pending'
            && booking.payment_method === 'credit_card',
        );
        const cardStatusResults = await Promise.allSettled(
          pendingCardBookings.map(async (booking) => ({
            bookingId: booking.id,
            status: (await resumeCustomerPendingPayment(booking.id)).status,
          })),
        );
        if (!active) return;

        const cardStatuses = new Map();
        const cardStatusErrors = [];
        cardStatusResults.forEach((result) => {
          if (result.status === 'fulfilled') {
            cardStatuses.set(result.value.bookingId, result.value.status);
          } else {
            cardStatusErrors.push(
              result.reason instanceof Error
                ? result.reason.message
                : 'Não foi possível atualizar um pagamento pendente.',
            );
          }
        });

        const refreshedBookings = customerBookings.map((booking) => (
          cardStatuses.has(booking.id)
            ? { ...booking, payment_status: cardStatuses.get(booking.id) }
            : booking
        ));
        setBookings(refreshedBookings);
        setCancellationRequests(customerRequests);
        setBookingRefreshError(cardStatusErrors[0] ?? '');

        const currentBooking = refreshedBookings.find(
          (booking) => booking.id === pendingPixBookingId,
        );
        if (
          hasOpenPendingPix
          && currentBooking?.payment_status === 'pending'
          && currentBooking.payment_method === 'pix'
        ) {
          const payment = await resumeCustomerPendingPayment(pendingPixBookingId);
          if (!active) return;
          if (payment.status === 'pending') {
            setPendingPix(payment);
          } else {
            setBookings((currentBookings) => currentBookings.map((booking) => (
              booking.id === pendingPixBookingId
                ? { ...booking, payment_status: payment.status }
                : booking
            )));
            setPendingPixBookingId('');
            setPendingPix(null);
            setPendingPixError('');
            setCopiedPendingPix(false);
          }
        } else if (pendingPixBookingId && currentBooking?.payment_status !== 'pending') {
          setPendingPixBookingId('');
          setPendingPix(null);
          setPendingPixError('');
          setCopiedPendingPix(false);
        }

        const pendingAutomaticRefunds = customerRequests.filter(
          (request) => request.status === 'refund_pending' && request.payment_mode === 'automatic',
        );
        if (pendingAutomaticRefunds.length > 0) {
          await Promise.all(pendingAutomaticRefunds.map(
            (request) => resumeBookingCancellation(request.id),
          ));
          if (!active) return;
          setCancellationRequests(await getCustomerCancellationRequests());
        }
      } catch (refreshError) {
        if (active) {
          setBookingRefreshError(
            refreshError instanceof Error
              ? refreshError.message
              : 'Não foi possível atualizar as passagens.',
          );
        }
      } finally {
        if (active) {
          refreshInProgress = false;
          secondsRemaining = BOOKING_STATUS_REFRESH_SECONDS;
          setBookingRefreshCountdown(secondsRemaining);
          setIsRefreshingBookings(false);
          if (refreshOnResume && document.visibilityState === 'visible') {
            refreshOnResume = false;
            secondsRemaining = 0;
            setBookingRefreshCountdown(secondsRemaining);
            refreshBookings();
          }
        }
      }
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'hidden' || refreshInProgress) return;
      if (secondsRemaining > 0) secondsRemaining -= 1;
      setBookingRefreshCountdown(secondsRemaining);
      if (secondsRemaining > 0) return;

      refreshBookings();
    }, 1000);
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      secondsRemaining = 0;
      setBookingRefreshCountdown(secondsRemaining);
      if (refreshInProgress) {
        refreshOnResume = true;
        return;
      }
      refreshBookings();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [
    hasOpenPendingPix,
    hasPendingCancellations,
    hasPendingPayments,
    isPasswordRecovery,
    loading,
    pendingPixBookingId,
    clientSlug,
    user,
  ]);

  const submit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    setMessage('');
    try {
      const normalizedEmail = normalizeEmail(email);
      if (isPasswordRecovery) {
        const updatedUser = await updateCustomerPassword(password);
        await saveBrowserPasswordCredential(normalizeEmail(updatedUser.email ?? normalizedEmail), password);
        setIsPasswordRecovery(false);
        const clientQuery = clientSlug
          ? `?client=${encodeURIComponent(clientSlug)}`
          : '';
        window.history.replaceState({}, '', `/minhas-passagens${clientQuery}`);
        setMessage('Senha atualizada. Você já pode consultar suas passagens.');
        await loadBookings();
        setUser(updatedUser);
        return;
      }
      if (isResetRequest) {
        await requestPasswordReset(normalizedEmail, clientSlug);
        setMessage('Se houver uma conta com esse e-mail, enviaremos as instruções de recuperação.');
        return;
      }
      const signedInUser = await signInCustomer(normalizedEmail, password);
      await saveBrowserPasswordCredential(normalizedEmail, password);
      setUser(signedInUser);
      await loadBookings();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSubmitting(false);
    }
  };

  const createFirstAccessAccount = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    setMessage('');
    try {
      const normalizedEmail = normalizeEmail(email);
      const result = await signUpCustomer(normalizedEmail, password, name, clientSlug);
      await saveBrowserPasswordCredential(normalizedEmail, password);
      setPassword('');
      if (!result.session) {
        setMessage('Conta criada. Confirme o e-mail pelo link enviado para acessar as passagens.');
      } else {
        setUser(result.user);
        setShowFirstAccess(false);
        await loadBookings();
      }
    } catch (submitError) {
      setError(/already registered|already exists/i.test(submitError.message)
        ? 'Este e-mail já possui uma conta. Feche esta janela e entre com sua senha.'
        : submitError.message);
    } finally {
      setSubmitting(false);
    }
  };

  const signOut = async () => {
    setError('');
    try {
      if (typeof navigator.credentials?.preventSilentAccess === 'function') {
        try {
          await navigator.credentials.preventSilentAccess();
        } catch (credentialError) {
          console.error('Não foi possível bloquear o login silencioso do navegador:', credentialError.message);
        }
      }
      await signOutCustomer();
      setUser(null);
      setBookings([]);
      setIsPasswordChangeOpen(false);
      setPendingPixBookingId('');
      setPendingPix(null);
      setPendingPixError('');
    } catch (signOutError) {
      setError(signOutError.message);
    }
  };

  const changeCustomerPassword = async (event) => {
    event.preventDefault();
    setPasswordChangeError('');
    setPasswordChangeMessage('');
    if (newCustomerPassword !== confirmCustomerPassword) {
      setPasswordChangeError('As senhas não coincidem.');
      return;
    }

    setIsSavingCustomerPassword(true);
    try {
      const updatedUser = await updateCustomerPassword(newCustomerPassword);
      const updatedEmail = updatedUser?.email ?? user?.email;
      if (updatedEmail) {
        await saveBrowserPasswordCredential(
          normalizeEmail(updatedEmail),
          newCustomerPassword,
        );
      }
      setNewCustomerPassword('');
      setConfirmCustomerPassword('');
      setIsPasswordChangeOpen(false);
      setPasswordChangeMessage('Senha atualizada com sucesso.');
    } catch (passwordError) {
      setPasswordChangeError(passwordError.message);
    } finally {
      setIsSavingCustomerPassword(false);
    }
  };

  const closeAccountMenu = () => {
    setIsPasswordChangeOpen(false);
    setNewCustomerPassword('');
    setConfirmCustomerPassword('');
    setPasswordChangeError('');
    setPasswordChangeMessage('');
  };

  const openPendingPix = async (booking) => {
    if (pendingPixBookingId === booking.id && pendingPix) {
      setPendingPixBookingId('');
      setPendingPix(null);
      setPendingPixError('');
      setCopiedPendingPix(false);
      return;
    }

    setPendingPixBookingId(booking.id);
    setPendingPix(null);
    setPendingPixError('');
    setCopiedPendingPix(false);
    setPendingPixLoadingId(booking.id);
    try {
      const payment = await resumeCustomerPendingPix(booking.id);
      if (payment.status !== 'pending') {
        setSelectedPaymentStatus(paymentLabels[payment.status] ? payment.status : 'all');
        await loadBookings();
        setPendingPixError('O status foi atualizado. Este Pix não está mais pendente.');
        return;
      }
      if (!payment.pixCopyPaste || !payment.qrCodeBase64) {
        throw new Error('Não foi possível recuperar o Pix pendente. Tente novamente.');
      }
      setPendingPix(payment);
    } catch (pixError) {
      setPendingPixError(pixError.message);
    } finally {
      setPendingPixLoadingId('');
    }
  };

  const copyPendingPix = async () => {
    if (!pendingPix?.pixCopyPaste) return;
    try {
      await navigator.clipboard.writeText(pendingPix.pixCopyPaste);
      setCopiedPendingPix(true);
      setPendingPixError('');
    } catch {
      setPendingPixError('Não foi possível copiar. Selecione e copie o código Pix manualmente.');
    }
  };

  const copyBookingId = async (bookingId) => {
    try {
      await navigator.clipboard.writeText(bookingId);
      setCopiedBookingId(bookingId);
      setBookingIdCopyError('');
    } catch {
      setCopiedBookingId('');
      setBookingIdCopyError(bookingId);
    }
  };

  const openCancellationDialog = (booking) => {
    setSelectedCancellationBookingId(booking.id);
    setCancellationDialogPolicyState({ policy: null, error: '', loading: true });
    setCancellationDrafts((current) => ({
      ...current,
      [booking.id]: current[booking.id] ?? '1',
    }));
    setCancellationQuotes((current) => ({
      ...current,
      [booking.id]: null,
    }));
    setCancellationErrors((current) => ({
      ...current,
      [booking.id]: '',
    }));
    setCancellationMessages((current) => ({
      ...current,
      [booking.id]: '',
    }));
    setCancellationConfirmationBookingId('');
  };

  const closeCancellationDialog = () => {
    if (cancellationConfirmationBookingId) {
      setCancellationConfirmationBookingId('');
      return;
    }
    setLoadingCancellationId((current) => (
      current === selectedCancellationBookingId ? '' : current
    ));
    setCancellationDialogPolicyState({ policy: null, error: '', loading: false });
    setSelectedCancellationBookingId('');
  };

  const handleCancellationRequest = async (booking) => {
    const quote = cancellationQuotes[booking.id];
    if (!quote?.canCancel) return;

    setSubmittingCancellationId(booking.id);
    setCancellationErrors((current) => ({ ...current, [booking.id]: '' }));
    setCancellationMessages((current) => ({ ...current, [booking.id]: '' }));
    try {
      const result = await createCustomerCancellation(
        booking.id,
        Number(cancellationDrafts[booking.id] ?? 1),
      );
      await loadBookings();
      setCancellationQuotes((current) => ({ ...current, [booking.id]: null }));
      setCancellationMessages((current) => ({
        ...current,
        [booking.id]: getCancellationStatusLabel(result.status),
      }));
      setCancellationConfirmationBookingId('');
      setSelectedCancellationBookingId('');
    } catch (requestError) {
      setCancellationErrors((current) => ({ ...current, [booking.id]: requestError.message }));
    } finally {
      setSubmittingCancellationId('');
    }
  };

  const handleCancellationStatusRefresh = async (request, bookingId) => {
    setLoadingCancellationId(bookingId);
    setCancellationErrors((current) => ({ ...current, [bookingId]: '' }));
    try {
      const result = await resumeBookingCancellation(request.id);
      await loadBookings();
      setCancellationMessages((current) => ({
        ...current,
        [bookingId]: getCancellationStatusLabel(result.status),
      }));
    } catch (refreshError) {
      setCancellationErrors((current) => ({ ...current, [bookingId]: refreshError.message }));
    } finally {
      setLoadingCancellationId('');
    }
  };

  const bookingCounts = bookings.reduce((counts, booking) => {
    counts.all += 1;
    counts[booking.payment_status] = (counts[booking.payment_status] ?? 0) + 1;
    return counts;
  }, { all: 0 });
  const visiblePaymentStatus = bookingCounts[selectedPaymentStatus] > 0
    ? selectedPaymentStatus
    : 'all';
  const visiblePaymentStatusFilters = paymentStatusFilters.filter(
    ({ status }) => bookingCounts[status] > 0,
  );
  const visibleBookings = visiblePaymentStatus === 'all'
    ? bookings
    : bookings.filter((booking) => booking.payment_status === visiblePaymentStatus);
  const pendingPixExpiration = pendingPix
    ? formatPixExpirationTime(pendingPix.expiresAt)
    : '';
  const userDisplayName = [
    user?.user_metadata?.full_name,
    user?.user_metadata?.name,
    user?.email?.split('@')[0],
  ].find((value) => typeof value === 'string' && value.trim())?.trim() || 'Usuário';
  const userFirstName = userDisplayName.split(/\s+/)[0];
  const canChangePassword = user?.app_metadata?.provider !== 'google';

  return (
    <div
      className="app-shell app-shell--customer"
      style={getPrimaryColorStyle(client?.primaryColor)}
    >
      <SiteHeader
        brandTo={clientHomePath}
        brandExtras={client?.name && <span className="brand__client-name">{client.name}</span>}
        innerClassName="customer-topbar__inner"
        actions={user && !isPasswordRecovery ? (
          <>
            <AccountMenu
              name={userFirstName}
              onSignOut={signOut}
              onClose={closeAccountMenu}
              wide={canChangePassword}
            >
              {canChangePassword && (
                <>
                  <button
                    className="account-menu__action"
                    type="button"
                    aria-expanded={isPasswordChangeOpen}
                    aria-controls={isPasswordChangeOpen ? 'customer-password-change-form' : undefined}
                    onClick={() => {
                      setPasswordChangeError('');
                      setPasswordChangeMessage('');
                      setIsPasswordChangeOpen((isOpen) => !isOpen);
                    }}
                  >
                    Alterar senha
                  </button>
                  {isPasswordChangeOpen && (
                    <form
                      className="account-menu__password-form"
                      id="customer-password-change-form"
                      onSubmit={changeCustomerPassword}
                    >
                      <label>
                        Nova senha
                        <input
                          type="password"
                          name="newCustomerPassword"
                          autoComplete="new-password"
                          minLength={8}
                          value={newCustomerPassword}
                          onChange={(event) => setNewCustomerPassword(event.target.value)}
                          required
                        />
                      </label>
                      <label>
                        Confirmar nova senha
                        <input
                          type="password"
                          name="confirmCustomerPassword"
                          autoComplete="new-password"
                          minLength={8}
                          value={confirmCustomerPassword}
                          onChange={(event) => setConfirmCustomerPassword(event.target.value)}
                          required
                        />
                      </label>
                      {passwordChangeError && (
                        <ManagementError message={passwordChangeError} />
                      )}
                      <button
                        className="button button--primary account-menu__save-password"
                        type="submit"
                        disabled={isSavingCustomerPassword}
                      >
                        {isSavingCustomerPassword ? 'Salvando...' : 'Salvar senha'}
                      </button>
                    </form>
                  )}
                </>
              )}
              {passwordChangeMessage && (
                <p className="account-menu__message" role="status">
                  {passwordChangeMessage}
                </p>
              )}
            </AccountMenu>
          </>
        ) : null}
      />

      <main className="container management-page customer-portal-page">
        <section className="management-card">
          <div className="section-head">
            <SectionHeading
              as="h1"
              label="Minhas passagens"
              info="Entre para consultar suas viagens e o status dos pagamentos."
            >
              Minhas passagens
            </SectionHeading>
          </div>

          {loading || initialClientLoading ? (
            <LoadingScreen message="Aguarde um momento..." inline />
          ) : isPasswordRecovery ? (
            <form className="management-form" onSubmit={submit}>
              <label>
                Nova senha
                <input
                  type="password"
                  name="customerNewPassword"
                  autoComplete="section-customer new-password"
                  minLength={8}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              </label>
              {error && <ManagementError message={error} />}
              <button className="button button--primary" disabled={submitting}>
                Atualizar senha
              </button>
            </form>
          ) : user ? (
            <>
              <p className="customer-account-label">
                Conta: <strong>{normalizeEmail(user.email)}</strong>
              </p>
              {error && <ManagementError message={error} />}
              {bookings.length === 0 ? (
                <p className="management-empty">
                  Não encontramos passagens para este e-mail. As reservas aparecerão aqui quando o e-mail confirmado da conta for igual ao informado na compra.
                </p>
              ) : (
                <>
                  <div
                    className="customer-booking-filters"
                    role="group"
                    aria-label="Filtrar passagens por pagamento"
                  >
                    {visiblePaymentStatusFilters.map(({ status, label }) => (
                      <button
                        className={`customer-booking-filter${visiblePaymentStatus === status ? ' customer-booking-filter--active' : ''}`}
                        type="button"
                        key={status}
                        aria-pressed={visiblePaymentStatus === status}
                        onClick={() => setSelectedPaymentStatus(status)}
                      >
                        <span>{label}</span>
                        <span className="customer-booking-filter__count">
                          {bookingCounts[status] ?? 0}
                        </span>
                      </button>
                    ))}
                  </div>
                  {(hasPendingPayments || hasPendingCancellations) && (
                    <div className="customer-booking-refresh">
                      <p className="customer-booking-refresh__label">
                        <span>
                          {isRefreshingBookings
                            ? 'Atualizando reservas e devoluções...'
                            : 'Próxima atualização em'}
                        </span>
                        <strong>
                          {isRefreshingBookings
                            ? 'Agora'
                            : `${bookingRefreshCountdown}s`}
                        </strong>
                      </p>
                      <div
                        className="customer-booking-refresh__track"
                        role="progressbar"
                        aria-label="Tempo até a próxima atualização"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(
                          ((BOOKING_STATUS_REFRESH_SECONDS - bookingRefreshCountdown)
                            / BOOKING_STATUS_REFRESH_SECONDS) * 100,
                        )}
                        aria-valuetext={isRefreshingBookings
                          ? 'Atualizando reservas e devoluções'
                          : `Atualiza em ${bookingRefreshCountdown} segundos`}
                      >
                        <span
                          className="customer-booking-refresh__progress"
                          style={{
                            width: `${Math.round(
                              ((BOOKING_STATUS_REFRESH_SECONDS - bookingRefreshCountdown)
                                / BOOKING_STATUS_REFRESH_SECONDS) * 100,
                            )}%`,
                          }}
                        />
                      </div>
                      {bookingRefreshError && (
                        <ManagementError message={`Não foi possível atualizar o status: ${bookingRefreshError}`} />
                      )}
                    </div>
                  )}
                  {visibleBookings.length === 0 ? (
                    <p className="management-empty">Nenhuma passagem neste status.</p>
                  ) : (
                    <div className="management-trip-list">
                      {visibleBookings.map((booking) => {
                        const isTravelPast = isTripDeparturePassed(
                          booking.travel_date,
                          booking.departure,
                          currentTime,
                        );
                        const hasBookingNumber = booking.booking_number !== null
                          && booking.booking_number !== undefined;
                        const bookingReference = hasBookingNumber
                          ? `#${booking.booking_number}`
                          : booking.id;
                        const bookingReferenceLabel = hasBookingNumber
                          ? 'Id da passagem'
                          : 'ID da passagem';
                        const bookingCancellations = cancellationRequests.filter(
                          (request) => request.booking_id === booking.id,
                        );
                        const completedCancellationCount = bookingCancellations
                          .filter((request) => ['cancelled_no_refund', 'refunded_partial', 'refunded_full']
                            .includes(request.status))
                          .reduce((total, request) => total + request.passenger_count, 0);
                        const activePassengerCount = Math.max(
                          Number(booking.passengers) - completedCancellationCount,
                          0,
                        );
                        const hasOpenCancellation = bookingCancellations.some(
                          (request) => ['refund_pending', 'manual_refund_pending', 'review_required', 'refund_failed']
                            .includes(request.status),
                        );
                        const canRequestCancellation = !isTravelPast
                          && activePassengerCount > 0
                          && !hasOpenCancellation
                          && ['paid', 'not_required'].includes(booking.payment_status);

                        return (
                          <article
                            className={`management-saved-trip customer-booking-trip customer-booking-trip--${isTravelPast ? 'past' : 'upcoming'}`}
                            key={booking.id}
                          >
                            <header className="customer-booking-ticket__header">
                              <div>
                                <strong>{booking.route}</strong>
                                <span>
                                  {formatTravelDate(booking.travel_date)} · {formatTripTime(booking.departure)}
                                </span>
                              </div>
                              <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
                                <path d="M7 29h34L35 17H13L7 29Z" />
                                <path d="M24 7v18m-8-6h16M5 35c4-3 8-3 12 0s8 3 12 0 8-3 14 0" />
                              </svg>
                            </header>
                            <div className="customer-booking-ticket__details">
                              <div className="customer-booking-reference">
                                <div className="customer-booking-reference__details">
                                  <span>{bookingReferenceLabel}</span>
                                  <code>{bookingReference}</code>
                                </div>
                                <button
                                  className="button button--secondary customer-booking-reference__copy"
                                  type="button"
                                  onClick={() => copyBookingId(bookingReference)}
                                >
                                  {copiedBookingId === bookingReference
                                    ? 'Copiado!'
                                    : hasBookingNumber
                                      ? 'Copiar número'
                                      : 'Copiar ID'}
                                </button>
                              </div>
                              {bookingIdCopyError === bookingReference && (
                                <ManagementError message="Não foi possível copiar. Selecione e copie o código manualmente." />
                              )}
                              <div className="customer-booking-created">
                                <span>Pedido feito em</span>
                                <time dateTime={booking.created_at}>
                                  {formatBookingDateTime(booking.created_at)}
                                </time>
                              </div>
                              <span>{formatCountLabel(booking.passengers, 'passageiro', 'passageiros')}</span>
                              <span>
                                {booking.payment_status === 'not_required' && booking.promotion_code_snapshot
                                  ? 'Cupom aplicado · sem cobrança'
                                  : paymentLabels[booking.payment_status] ?? booking.payment_status}
                              </span>
                              {booking.payment_amount !== null && (
                                <span>
                                  Total: {new Intl.NumberFormat('pt-BR', {
                                    style: 'currency',
                                    currency: 'BRL',
                                  }).format(booking.payment_amount)}
                                </span>
                              )}
                              {booking.promotion_code_snapshot && (
                                <span>
                                  Cupom {booking.promotion_code_snapshot} · desconto{' '}
                                  {new Intl.NumberFormat('pt-BR', {
                                    style: 'currency',
                                    currency: 'BRL',
                                  }).format(booking.promotion_discount ?? 0)}
                                </span>
                              )}
                              {booking.payment_status === 'pending' && booking.payment_method === 'pix' && (
                                <>
                                  <button
                                    className="button button--secondary customer-pending-pix__toggle"
                                    type="button"
                                    disabled={pendingPixLoadingId !== ''}
                                    aria-expanded={pendingPixBookingId === booking.id && pendingPix !== null}
                                    aria-controls={`pending-pix-${booking.id}`}
                                    onClick={() => openPendingPix(booking)}
                                  >
                                    {pendingPixLoadingId === booking.id
                                      ? 'Buscando Pix...'
                                      : pendingPixBookingId === booking.id && pendingPix
                                        ? 'Ocultar Pix'
                                        : 'Ver Pix pendente'}
                                  </button>
                                  {pendingPixBookingId === booking.id && pendingPix && (
                                    <section
                                      className="customer-pending-pix"
                                      id={`pending-pix-${booking.id}`}
                                      aria-label="Pix pendente"
                                    >
                                      <p>Escaneie o QR Code ou copie o código Pix.</p>
                                      {pendingPixExpiration && (
                                        <p className="customer-pending-pix__expires">
                                          QR Code válido até às <strong>{pendingPixExpiration}</strong>.
                                        </p>
                                      )}
                                      {pendingPix.qrCodeBase64 && (
                                        <img
                                          className="booking-payment__qr"
                                          src={`data:image/png;base64,${pendingPix.qrCodeBase64}`}
                                          alt="QR Code Pix da passagem"
                                          width="240"
                                          height="240"
                                        />
                                      )}
                                      <p className="booking-payment__total">
                                        <span>Total do pedido</span>
                                        <strong>
                                          {new Intl.NumberFormat('pt-BR', {
                                            style: 'currency',
                                            currency: 'BRL',
                                          }).format(pendingPix.amount)}
                                        </strong>
                                      </p>
                                      <textarea
                                        className="customer-pending-pix__code"
                                        aria-label="Pix Copia e Cola"
                                        readOnly
                                        rows={3}
                                        value={pendingPix.pixCopyPaste}
                                      />
                                      <button
                                        className="button button--primary booking-payment__copy"
                                        type="button"
                                        onClick={copyPendingPix}
                                      >
                                        {copiedPendingPix ? 'Pix copiado!' : 'Copiar Pix Copia e Cola'}
                                      </button>
                                      <p className="customer-pending-pix__status" role="status">
                                        Aguardando confirmação do pagamento.
                                      </p>
                                    </section>
                                  )}
                                  {pendingPixBookingId === booking.id && pendingPixLoadingId === '' && pendingPixError && (
                                    <ManagementError message={pendingPixError} />
                                  )}
                                </>
                              )}
                              {bookingCancellations.length > 0 && (
                                <section className="customer-cancellation-history" aria-label="Histórico de cancelamentos">
                                  <strong>Cancelamentos</strong>
                                  {bookingCancellations.map((request) => (
                                    <div className="customer-cancellation-history__item" key={request.id}>
                                      {request.source === 'manager_trip' && (
                                        <span>Viagem cancelada pela empresa</span>
                                      )}
                                      <span>
                                        {formatCountLabel(request.passenger_count, 'passagem', 'passagens')}
                                        {' · '}{getCancellationStatusLabel(request.status)}
                                      </span>
                                      <span>
                                        Reembolso: {formatCancellationCurrency(
                                          request.actual_refund_amount ?? request.refund_amount,
                                        )}
                                      </span>
                                      {request.failure_reason && (
                                        <ManagementError message={request.failure_reason} />
                                      )}
                                      {request.status === 'refund_pending' && request.payment_mode === 'automatic' && (
                                        <button
                                          className="button button--secondary"
                                          type="button"
                                          disabled={loadingCancellationId === booking.id}
                                          onClick={() => handleCancellationStatusRefresh(request, booking.id)}
                                        >
                                          {loadingCancellationId === booking.id
                                            ? 'Atualizando...'
                                            : 'Atualizar status do reembolso'}
                                        </button>
                                      )}
                                    </div>
                                  ))}
                                </section>
                              )}
                              {canRequestCancellation && (
                                <button
                                  className="button button--danger customer-cancellation__toggle"
                                  type="button"
                                  aria-expanded={selectedCancellationBookingId === booking.id}
                                  aria-controls="customer-cancellation-dialog"
                                  onClick={() => openCancellationDialog(booking)}
                                >
                                  {activePassengerCount === 1 ? 'Cancelar passagem' : 'Cancelar passagens'}
                                </button>
                              )}
                              {cancellationMessages[booking.id] && (
                                <p className="management-success" role="status">
                                  {cancellationMessages[booking.id]}
                                </p>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </>
          ) : (
            <>
              {isResetRequest ? (
                <form className="management-form" onSubmit={submit}>
                  <label>
                    E-mail da conta
                    <input
                      type="email"
                      name="customerRecoveryEmail"
                      autoComplete="section-customer email"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={email}
                      onChange={(event) => setEmail(normalizeEmail(event.target.value))}
                      required
                    />
                  </label>
                  <button className="button button--primary" disabled={submitting}>
                    Enviar recuperação
                  </button>
                </form>
              ) : (
                <form className="management-form" onSubmit={submit} autoComplete="on">
                  <label>
                    E-mail
                    <input
                      type="email"
                      name="customerEmail"
                      autoComplete="section-customer username"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={email}
                      onChange={(event) => setEmail(normalizeEmail(event.target.value))}
                      required
                    />
                  </label>
                  <label>
                    Senha
                    <input
                      type="password"
                      name="customerPassword"
                      autoComplete="section-customer current-password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                    />
                  </label>
                  <button className="button button--primary" disabled={submitting}>
                    {submitting ? 'Aguarde...' : 'Entrar'}
                  </button>
                </form>
              )}

              {error && <ManagementError message={error} />}
              {message && <p className="management-success" role="status">{message}</p>}
              {!isResetRequest && (
                <>
                  <button
                    className="customer-google-button"
                    type="button"
                    onClick={async () => {
                      setError('');
                      try {
                        await signInCustomerWithGoogle(clientSlug);
                      } catch (googleError) {
                        setError(googleError.message);
                      }
                    }}
                  >
                    <svg viewBox="0 0 48 48" aria-hidden="true">
                      <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-2 4.7-4.3 6.1l6.9 5.3c4-3.7 6-9.1 6-15.1Z" />
                      <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.9-5.3c-1.9 1.3-4.1 2-6.6 2-5.1 0-9.4-3.4-10.9-8.1l-7 5.4C9.5 39.5 16.2 44 24 44Z" />
                      <path fill="#FBBC05" d="M13.1 27.7c-.8-2.4-.8-5 0-7.4l-7-5.4c-3 5.7-3 12.5 0 18.2l7-5.4Z" />
                      <path fill="#EA4335" d="M24 9.2c3 0 5.8 1 7.9 3.1l5.9-5.9C34.1 3.1 29.5 1 24 1 16.2 1 9.5 5.5 6.1 12.3l7 5.4c1.5-4.7 5.8-8.5 10.9-8.5Z" />
                    </svg>
                    Continuar com Google
                  </button>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => setIsResetRequest(true)}
                  >
                    Esqueci minha senha
                  </button>
                </>
              )}
              {isResetRequest && (
                <button className="text-button" type="button" onClick={() => setIsResetRequest(false)}>
                  Voltar ao login
                </button>
              )}
              <p className="management-registration-item__hint">
                Para ver reservas anteriores, entre com o mesmo e-mail confirmado que foi informado na compra.
              </p>
            </>
          )}
        </section>
      </main>
      <dialog
        className="booking-dialog booking-dialog--closable customer-cancellation-dialog"
        ref={cancellationConfirmationDialogRef}
        id="customer-cancellation-dialog"
        aria-labelledby="customer-cancellation-dialog-title"
        onCancel={(event) => {
          event.preventDefault();
          closeCancellationDialog();
        }}
      >
        <div className="section-head">
          <button
            className="booking-dialog__close"
            type="button"
            aria-label="Fechar diálogo de cancelamento"
            onClick={closeCancellationDialog}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
          <h2 id="customer-cancellation-dialog-title">
            {cancellationConfirmationBookingId ? 'Confirmar cancelamento' : 'Cancelar passagens'}
          </h2>
        </div>
        {!cancellationConfirmationBookingId && cancellationDialogBooking && (
          <section
            className="customer-cancellation customer-cancellation--dialog"
            aria-label="Solicitar cancelamento de passagens"
          >
            {cancellationDialogPolicyState.loading ? (
              <p role="status">Carregando regra atual de cancelamento...</p>
            ) : cancellationDialogPolicyState.policy ? (
              <p>{formatCancellationPolicyNotice(cancellationDialogPolicyState.policy)}</p>
            ) : (
              <ManagementError
                message={`Não foi possível carregar a regra atual: ${cancellationDialogPolicyState.error}`}
              />
            )}
            <label>
              Quantidade de passagens
              <select
                value={cancellationDialogPassengerCount}
                disabled={submittingCancellationId === cancellationDialogBooking.id}
                onChange={(event) => {
                  setCancellationDrafts((current) => ({
                    ...current,
                    [cancellationDialogBooking.id]: event.target.value,
                  }));
                  setCancellationQuotes((current) => ({
                    ...current,
                    [cancellationDialogBooking.id]: null,
                  }));
                  setCancellationErrors((current) => ({
                    ...current,
                    [cancellationDialogBooking.id]: '',
                  }));
                }}
              >
                {Array.from(
                  { length: cancellationDialogActivePassengerCount },
                  (_, index) => index + 1,
                ).map((count) => (
                  <option value={count} key={count}>
                    {count} {count === 1 ? 'passagem' : 'passagens'}
                  </option>
                ))}
              </select>
            </label>
            {loadingCancellationId === cancellationDialogBooking.id && (
              <p role="status">Calculando prévia do reembolso...</p>
            )}
            {cancellationDialogQuote && (
              <div className="customer-cancellation__quote" role="status">
                <span>Passagens: {cancellationDialogPassengerCount}</span>
                <span>
                  Reembolso previsto: {formatCancellationCurrency(cancellationDialogQuote.refundAmount)}
                </span>
                {cancellationDialogQuote.requiresManualReview && (
                  <span>O valor será analisado pelo gerente antes da confirmação.</span>
                )}
                {!cancellationDialogQuote.canCancel && cancellationDialogQuote.reason && (
                  <span>{cancellationDialogQuote.reason}</span>
                )}
              </div>
            )}
            {cancellationErrors[cancellationDialogBooking.id] && (
              <ManagementError message={cancellationErrors[cancellationDialogBooking.id]} />
            )}
            {cancellationDialogQuote?.canCancel
              && cancellationDialogPolicyState.policy
              && !cancellationDialogPolicyState.loading && (
              <button
                className="button button--danger"
                type="button"
                disabled={submittingCancellationId === cancellationDialogBooking.id}
                onClick={() => setCancellationConfirmationBookingId(cancellationDialogBooking.id)}
              >
                Continuar para confirmação
              </button>
            )}
          </section>
        )}
        {cancellationConfirmationBooking && cancellationConfirmationQuote?.canCancel ? (
          <>
            <p>
              Confirme o cancelamento de{' '}
              {Number(cancellationDrafts[cancellationConfirmationBooking.id] ?? 1)}{' '}
              {Number(cancellationDrafts[cancellationConfirmationBooking.id] ?? 1) === 1
                ? 'passagem'
                : 'passagens'}.
            </p>
            <div className="customer-cancellation__quote" role="status">
              <span>
                Passagens: {Number(cancellationDrafts[cancellationConfirmationBooking.id] ?? 1)}
              </span>
              <span>
                Reembolso previsto: {formatCancellationCurrency(cancellationConfirmationQuote.refundAmount)}
              </span>
              {cancellationConfirmationQuote.requiresManualReview && (
                <span>O valor será analisado pelo gerente antes da confirmação.</span>
              )}
            </div>
            {cancellationErrors[cancellationConfirmationBooking.id] && (
              <ManagementError message={cancellationErrors[cancellationConfirmationBooking.id]} />
            )}
            <div className="dialog-actions dialog-actions--payment">
              <button
                className="button button--danger"
                type="button"
                disabled={submittingCancellationId === cancellationConfirmationBooking.id}
                onClick={() => handleCancellationRequest(cancellationConfirmationBooking)}
              >
                {submittingCancellationId === cancellationConfirmationBooking.id
                  ? 'Enviando solicitação...'
                  : 'Confirmar cancelamento'}
              </button>
            </div>
          </>
        ) : null}
      </dialog>
      <dialog
        className="booking-dialog customer-first-access-dialog"
        ref={firstAccessDialogRef}
        onCancel={(event) => {
          event.preventDefault();
          setShowFirstAccess(false);
        }}
      >
        <div className="section-head">
          <button
            className="booking-dialog__close"
            type="button"
            aria-label="Fechar criação de senha"
            onClick={() => setShowFirstAccess(false)}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
          <SectionHeading
            as="h2"
            label="Crie sua senha"
            info="Use o e-mail da compra para confirmar sua conta e consultar suas passagens."
            usePortal={false}
          >
            Crie sua senha
          </SectionHeading>
        </div>
        {error && <ManagementError message={error} />}
        {message ? (
          <p className="management-success" role="status">{message}</p>
        ) : (
          <form className="management-form" onSubmit={createFirstAccessAccount}>
            <label>
              Nome
              <input
                name="customerName"
                autoComplete="section-customer name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </label>
            <label>
              E-mail da compra
              <input
                type="email"
                name="customerEmail"
                autoComplete="section-customer email"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                readOnly
              />
            </label>
            <label>
              Crie uma senha
              <input
                type="password"
                name="customerPassword"
                autoComplete="section-customer new-password"
                minLength={8}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
            <button className="button button--primary" disabled={submitting}>
              {submitting ? 'Criando conta...' : 'Criar senha e receber confirmação'}
            </button>
          </form>
        )}
        {!message && (
          <button
            className="text-button customer-first-access-dialog__login"
            type="button"
            onClick={() => {
              setShowFirstAccess(false);
              setError('');
            }}
          >
            Já tenho uma conta. Entrar
          </button>
        )}
      </dialog>
      <BrandFooter above="customer" />
      <CustomerBottomNav
        clientSlug={clientSlug}
        whatsappContactUrl={whatsappContactUrl}
      />
    </div>
  );
}

export default CustomerPortalPage;
