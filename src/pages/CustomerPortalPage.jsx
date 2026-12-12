import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import BrandFooter from '../components/BrandFooter';
import { getCustomerSupabase } from '../data/supabase';
import { normalizeEmail } from '../data/inputMasks';
import {
  getVerifiedCustomerBookings,
  requestPasswordReset,
  signInCustomer,
  signInCustomerWithGoogle,
  signOutCustomer,
  signUpCustomer,
  updateCustomerPassword,
} from '../data/customerAuth';

const paymentLabels = {
  not_required: 'Pagamento não registrado',
  pending: 'Aguardando pagamento',
  paid: 'Pago',
  failed: 'Pagamento recusado',
  expired: 'Pagamento expirado',
  refunded: 'Estornado',
  refund_pending: 'Estorno em análise',
};

const managerEmailSuffix = '@manager.barcos-guara.invalid';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isCustomerCredentialId(value) {
  const email = normalizeEmail(value);
  return emailPattern.test(email) && !email.endsWith(managerEmailSuffix);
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

function CustomerPortalPage() {
  const location = useLocation();
  const clientSlug = new URLSearchParams(location.search).get('client');
  const purchaseEmail = typeof location.state?.email === 'string'
    ? normalizeEmail(location.state.email)
    : '';
  const purchaseName = typeof location.state?.name === 'string'
    ? location.state.name.trim()
    : '';
  const firstAccessRequested = location.state?.firstAccess === true;
  const clientHomePath = clientSlug ? `/${encodeURIComponent(clientSlug)}` : '/';
  const firstAccessDialogRef = useRef(null);
  const autoSignInAttemptedRef = useRef(false);
  const [user, setUser] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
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

  const loadBookings = async () => {
    const customerBookings = await getVerifiedCustomerBookings();
    setBookings(customerBookings);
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
      || isSignUp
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
    isSignUp,
    loading,
    purchaseEmail,
    showFirstAccess,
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
      if (isSignUp) {
        const result = await signUpCustomer(normalizedEmail, password, name, clientSlug);
        if (!result.session) {
          setMessage('Conta criada. Confirme o e-mail pelo link enviado para acessar as passagens.');
        } else {
          setUser(result.user);
          await loadBookings();
        }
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
    } catch (signOutError) {
      setError(signOutError.message);
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="container topbar__inner">
          <Link className="brand" to={clientHomePath}>
            <span className="brand__mark">⚓︎</span>
            <span>Táxi Náutico</span>
          </Link>
        </div>
      </header>

      <main className="container management-page">
        <section className="management-card">
          <div className="section-head">
            <h1>Minhas passagens</h1>
            <p>Entre para consultar suas viagens e o status dos pagamentos.</p>
          </div>

          {loading ? (
            <p>Carregando...</p>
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
              {error && <p className="management-error" role="alert">{error}</p>}
              <button className="button button--primary" disabled={submitting}>
                Atualizar senha
              </button>
            </form>
          ) : user ? (
            <>
              <div className="management-category__actions">
                <span>Conta: {normalizeEmail(user.email)}</span>
                <button className="button button--secondary" type="button" onClick={signOut}>
                  Sair
                </button>
              </div>
              {error && <p className="management-error" role="alert">{error}</p>}
              {bookings.length === 0 ? (
                <p className="management-empty">
                  Não encontramos passagens para este e-mail. As reservas aparecerão aqui quando o e-mail confirmado da conta for igual ao informado na compra.
                </p>
              ) : (
                <div className="management-trip-list">
                  {bookings.map((booking) => (
                    <article className="management-saved-trip" key={booking.id}>
                      <strong>{booking.route}</strong>
                      <span>{formatTravelDate(booking.travel_date)} · {booking.departure.slice(0, 5)}</span>
                      <span>{booking.passengers} passageiro(s)</span>
                      <span>{paymentLabels[booking.payment_status] ?? booking.payment_status}</span>
                      {booking.payment_amount !== null && (
                        <span>
                          Total: {new Intl.NumberFormat('pt-BR', {
                            style: 'currency',
                            currency: 'BRL',
                          }).format(booking.payment_amount)}
                        </span>
                      )}
                    </article>
                  ))}
                </div>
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
                  {isSignUp && (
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
                  )}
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
                      autoComplete={isSignUp
                        ? 'section-customer new-password'
                        : 'section-customer current-password'}
                      minLength={isSignUp ? 8 : undefined}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                    />
                  </label>
                  <button className="button button--primary" disabled={submitting}>
                    {submitting ? 'Aguarde...' : isSignUp ? 'Criar conta' : 'Entrar'}
                  </button>
                </form>
              )}

              {error && <p className="management-error" role="alert">{error}</p>}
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
                  {!isSignUp && (
                    <button className="text-button" type="button" onClick={() => setIsResetRequest(true)}>
                      Esqueci minha senha
                    </button>
                  )}
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => {
                      setIsSignUp((current) => !current);
                      setError('');
                      setMessage('');
                    }}
                  >
                    {isSignUp ? 'Já tenho uma conta' : 'Criar conta de passageiro'}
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
          <h2>Crie sua senha</h2>
          <p>Use o e-mail da compra para confirmar sua conta e consultar suas passagens.</p>
        </div>
        {error && <p className="management-error" role="alert">{error}</p>}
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
              setIsSignUp(false);
              setError('');
            }}
          >
            Já tenho uma conta. Entrar
          </button>
        )}
      </dialog>
      <BrandFooter />
    </div>
  );
}

export default CustomerPortalPage;
