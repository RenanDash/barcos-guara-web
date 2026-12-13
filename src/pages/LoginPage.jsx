import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import BrandFooter from '../components/BrandFooter';
import ManagementError from '../components/ManagementError';
import SectionHeading from '../components/SectionHeading';
import { MANAGER_SESSION_KEY } from '../data/managerAuth';
import {
  getLocalData,
  importLocalData,
  signInManager,
  signOutManager,
} from '../data/supabaseData';

function LoginPage({ clients, managerSlug, onLogin }) {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (managerSlug && clients.some((client) => client.slug === managerSlug)) {
    return <Navigate to="/gerenciamento" replace />;
  }

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);

    try {
      const authenticatedSlug = await signInManager(username, password);
      sessionStorage.setItem(MANAGER_SESSION_KEY, authenticatedSlug);

      const importKey = `barcos-guara-local-imported-${authenticatedSlug}`;
      if (!localStorage.getItem(importKey)) {
        const localData = getLocalData(authenticatedSlug);
        const hasLocalData = Object.values(localData).some((value) => value !== undefined);
        if (hasLocalData) {
          await importLocalData(authenticatedSlug, localData);
        }
        localStorage.setItem(importKey, 'true');
      }

      onLogin(authenticatedSlug);
      navigate('/gerenciamento', { replace: true });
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
            label="Gerenciamento"
            info="Use o identificador e a senha de gerenciamento da sua conta."
          >
            Gerenciamento
          </SectionHeading>
          </div>

          <form className="management-form" onSubmit={handleSubmit}>
            <label>
              Usuário
              <input
                name="managerUsername"
                autoComplete="section-management username"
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
                autoComplete="section-management current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>

            {error && <ManagementError message={error} />}

            <button className="button button--primary" type="submit" disabled={loading}>
              {loading ? 'Conectando...' : 'Entrar'}
            </button>
          </form>
        </section>
      </main>
      <BrandFooter />
    </div>
  );
}

export default LoginPage;
