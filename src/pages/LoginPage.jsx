import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import BrandFooter from '../components/BrandFooter';
import ManagementError from '../components/ManagementError';
import SectionHeading from '../components/SectionHeading';
import {
  MANAGER_SESSION_KEY,
  shouldRedirectToManagement,
} from '../data/managerAuth';
import {
  getPasswordRecoveryRedirectUrl,
  isPasswordRecoveryLocation,
} from '../data/loginRecovery';
import {
  getLocalData,
  getManagerSlug,
  importLocalData,
  signInManager,
  signInManagerWithGoogle,
  signOutManager,
} from '../data/supabaseData';
import { getMasterAuthorization } from '../data/masterAdmin';
import { formatSupabaseError, getSupabase } from '../data/supabase';

const MASTER_OAUTH_PENDING_KEY = 'barcos-guara-master-oauth-pending';

function LoginPage({ clients, managerSlug, onLogin }) {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [isRecovery, setIsRecovery] = useState(() => isPasswordRecoveryLocation(
    window.location.search,
    window.location.hash,
    sessionStorage.getItem(MASTER_OAUTH_PENDING_KEY) === 'true',
  ));
  const [mfaPrompt, setMfaPrompt] = useState(null);
  const [mfaCode, setMfaCode] = useState('');

  const startMasterMfa = useCallback(async (mustEnroll) => {
    const supabase = getSupabase();
    const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assuranceError) throw new Error(formatSupabaseError(assuranceError));
    if (assurance.currentLevel === 'aal2') return false;
    const { data: factorData, error: factorError } = await supabase.auth.mfa.listFactors();
    if (factorError) throw new Error(formatSupabaseError(factorError));
    const verifiedFactor = factorData.totp.find((factor) => factor.status === 'verified');
    if (verifiedFactor) {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
        factorId: verifiedFactor.id,
      });
      if (challengeError) throw new Error(formatSupabaseError(challengeError));
      setMfaPrompt({ mode: 'challenge', factorId: verifiedFactor.id, challengeId: challenge.id });
      return true;
    }
    if (!mustEnroll) return false;

    const { data: factor, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'Táxi Náutico MASTER',
    });
    if (enrollError) throw new Error(formatSupabaseError(enrollError));
    setMfaPrompt({
      mode: 'enroll',
      factorId: factor.id,
      qrCode: factor.totp.qr_code,
      secret: factor.totp.secret,
    });
    return true;
  }, []);

  const finishAuthenticatedLogin = useCallback(async () => {
    let masterCheckError = null;
    try {
      const access = await getMasterAuthorization();
      if (access.isMaster) {
        const mfaStarted = await startMasterMfa(access.mfaRequired);
        if (mfaStarted) return;
        navigate('/gerenciamento/master', { replace: true });
        return;
      }
    } catch (masterError) {
      masterCheckError = masterError;
    }

    const authenticatedSlug = await getManagerSlug();
    if (authenticatedSlug) {
      sessionStorage.setItem(MANAGER_SESSION_KEY, authenticatedSlug);
      onLogin(authenticatedSlug);
      navigate('/gerenciamento/dashboard', { replace: true });
      return;
    }
    await signOutManager();
    throw masterCheckError ?? new Error('Esta conta não está autorizada para o gerenciamento.');
  }, [navigate, onLogin, startMasterMfa]);

  useEffect(() => {
    const supabase = getSupabase();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setIsRecovery(true);
    });

    const isOAuthPending = sessionStorage.getItem(MASTER_OAUTH_PENDING_KEY) === 'true';
    if (isOAuthPending) {
      let active = true;
      setLoading(true);
      (async () => {
        try {
          const { data: { session }, error: sessionError } = await supabase.auth.getSession();
          if (sessionError) throw new Error(formatSupabaseError(sessionError));
          if (!session) return;
          await finishAuthenticatedLogin();
        } catch (callbackError) {
          if (active) setError(callbackError.message);
        } finally {
          sessionStorage.removeItem(MASTER_OAUTH_PENDING_KEY);
          if (active) setLoading(false);
        }
      })();
      return () => {
        active = false;
        subscription.unsubscribe();
      };
    }

    if (!isRecovery && !managerSlug) {
      let active = true;
      (async () => {
        try {
          const { data: { session }, error: sessionError } = await supabase.auth.getSession();
          if (sessionError) throw new Error(formatSupabaseError(sessionError));
          if (!session) return;
          const access = await getMasterAuthorization();
          if (access.isMaster && active) {
            setLoading(true);
            await finishAuthenticatedLogin();
          }
        } catch (sessionError) {
          if (active && sessionError.message !== 'Esta conta não está autorizada para o gerenciamento.') {
            setError(sessionError.message);
          }
        } finally {
          if (active) setLoading(false);
        }
      })();
      return () => {
        active = false;
        subscription.unsubscribe();
      };
    }

    return () => subscription.unsubscribe();
  }, [finishAuthenticatedLogin, isRecovery, managerSlug]);

  if (shouldRedirectToManagement(managerSlug, clients, isRecovery)) {
    return <Navigate to="/gerenciamento/dashboard" replace />;
  }

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);

    try {
      const loginId = username.trim();
      if (loginId.includes('@')) {
        const { error: authError } = await getSupabase().auth.signInWithPassword({
          email: loginId.toLowerCase(),
          password,
        });
        if (authError) throw new Error(formatSupabaseError(authError));
        await finishAuthenticatedLogin();
        return;
      }

      const authenticatedSlug = await signInManager(loginId, password);
      sessionStorage.setItem(MANAGER_SESSION_KEY, authenticatedSlug);

      const importKey = `barcos-guara-local-imported-${authenticatedSlug}`;
      if (!localStorage.getItem(importKey)) {
        const localData = getLocalData(authenticatedSlug);
        const hasLocalData = Object.values(localData).some((value) => value !== undefined);
        if (hasLocalData) await importLocalData(authenticatedSlug, localData);
        localStorage.setItem(importKey, 'true');
      }

      onLogin(authenticatedSlug);
      navigate('/gerenciamento/dashboard', { replace: true });
    } catch (loginError) {
      try {
        await signOutManager();
      } catch (signOutError) {
        console.error('Não foi possível encerrar a sessão após a falha no login:', signOutError.message);
      }
      sessionStorage.removeItem(MANAGER_SESSION_KEY);
      setError(loginError.message);
    } finally {
      setLoading(false);
    }
  };

  const handleMfaSubmit = async (event) => {
    event.preventDefault();
    if (!mfaPrompt || !mfaCode.trim()) return;
    setError('');
    setLoading(true);
    try {
      let challengeId = mfaPrompt.challengeId;
      if (mfaPrompt.mode === 'enroll') {
        const { data: challenge, error: challengeError } = await getSupabase().auth.mfa.challenge({
          factorId: mfaPrompt.factorId,
        });
        if (challengeError) throw new Error(formatSupabaseError(challengeError));
        challengeId = challenge.id;
      }
      const { error: verifyError } = await getSupabase().auth.mfa.verify({
        factorId: mfaPrompt.factorId,
        challengeId,
        code: mfaCode.trim(),
      });
      if (verifyError) throw new Error(formatSupabaseError(verifyError));
      setMfaPrompt(null);
      setMfaCode('');
      await finishAuthenticatedLogin();
    } catch (mfaError) {
      setError(mfaError.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError('');
    setNotice('');
    setLoading(true);
    sessionStorage.setItem(MASTER_OAUTH_PENDING_KEY, 'true');
    try {
      await signInManagerWithGoogle();
    } catch (loginError) {
      sessionStorage.removeItem(MASTER_OAUTH_PENDING_KEY);
      setError(loginError.message);
      setLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    setError('');
    setNotice('');
    const email = username.trim().toLowerCase();
    if (!email.includes('@')) {
      setError('Informe o e-mail da conta para solicitar a recuperação de senha.');
      return;
    }
    setLoading(true);
    try {
      const { error: resetError } = await getSupabase().auth.resetPasswordForEmail(email, {
        redirectTo: getPasswordRecoveryRedirectUrl(window.location.origin),
      });
      if (resetError) throw new Error(formatSupabaseError(resetError));
      setNotice('Se o e-mail estiver cadastrado, você receberá as instruções de recuperação.');
    } catch (resetError) {
      setError(resetError.message);
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordUpdate = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const { error: updateError } = await getSupabase().auth.updateUser({ password: newPassword });
      if (updateError) throw new Error(formatSupabaseError(updateError));
      await signOutManager();
      sessionStorage.removeItem(MANAGER_SESSION_KEY);
      onLogin(null);
      setIsRecovery(false);
      setNewPassword('');
      setPassword('');
      navigate('/login', { replace: true });
      setNotice('Senha atualizada. Entre novamente com a nova senha.');
    } catch (updateError) {
      setError(updateError.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="container topbar__inner">
          <Link className="brand" to="/">
            <span className="brand__mark">⚓︎</span>
            <span>Táxi Náutico</span>
          </Link>
        </div>
      </header>

      <main className="container management-page">
        <section className="management-card login-card">
          <div className="section-head">
          <SectionHeading
            as="h1"
            label="Acesso administrativo"
            info="Entre como gerente ou use a conta MASTER autorizada no backend."
          >
            Acesso administrativo
          </SectionHeading>
          </div>

          {isRecovery ? (
            <form className="management-form" onSubmit={handlePasswordUpdate}>
              <label>
                Nova senha
                <input
                  type="password"
                  name="newPassword"
                  autoComplete="new-password"
                  minLength={8}
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  required
                />
              </label>
              {error && <ManagementError message={error} />}
              {notice && <p className="management-success" role="status">{notice}</p>}
              <button className="button button--primary" type="submit" disabled={loading}>
                {loading ? 'Salvando...' : 'Atualizar senha'}
              </button>
            </form>
          ) : mfaPrompt ? (
            <form className="management-form" onSubmit={handleMfaSubmit}>
              {mfaPrompt.mode === 'enroll' && (
                <div className="login-mfa-setup">
                  <p>Adicione esta conta a um aplicativo autenticador para habilitar o código de segurança.</p>
                  {mfaPrompt.qrCode && <img src={mfaPrompt.qrCode} alt="QR code para configurar autenticação em dois fatores" />}
                  <span>Se não puder ler o QR code, use esta chave no aplicativo:</span>
                  <code>{mfaPrompt.secret}</code>
                </div>
              )}
              {mfaPrompt.mode === 'challenge' && <p className="login-mfa-description">Confirme sua identidade com o código do aplicativo autenticador.</p>}
              <label>
                Código de verificação
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={8}
                  value={mfaCode}
                  onChange={(event) => setMfaCode(event.target.value)}
                  required
                />
              </label>
              {error && <ManagementError message={error} />}
              <button className="button button--primary" type="submit" disabled={loading}>
                {loading ? 'Verificando...' : 'Confirmar código'}
              </button>
            </form>
          ) : (
            <form className="management-form" onSubmit={handleSubmit}>
              <label>
                Usuário ou e-mail
                <input
                  name="managerUsername"
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  required
                />
              </label>

              <label>
                Senha
                <input
                  type="password"
                  name="managerPassword"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              </label>

              {error && <ManagementError message={error} />}
              {notice && <p className="management-success" role="status">{notice}</p>}

              <button className="button button--primary" type="submit" disabled={loading}>
                {loading ? 'Conectando...' : 'Entrar'}
              </button>
              <button
                className="button button--secondary"
                type="button"
                disabled={loading}
                onClick={handleGoogleLogin}
              >
                Continuar com Google
              </button>
              <button
                className="login-card__recovery"
                type="button"
                disabled={loading}
                onClick={handlePasswordReset}
              >
                Esqueci minha senha
              </button>
            </form>
          )}
        </section>
      </main>
      <BrandFooter />
    </div>
  );
}

export default LoginPage;
