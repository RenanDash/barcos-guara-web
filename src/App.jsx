import { useEffect, useRef, useState } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
} from 'react-router-dom';
import ClientPage from './pages/ClientPage';
import LoginPage from './pages/LoginPage';
import ManagementPage from './pages/ManagementPage';
import DashboardPage from './pages/DashboardPage';
import MasterAdminPage from './pages/MasterAdminPage';
import HomePage from './pages/HomePage';
import CustomerPortalPage from './pages/CustomerPortalPage';
import AccountantPage from './pages/AccountantPage';
import ManagerDataPage from './pages/ManagerDataPage';
import ManagerCalendarPage from './pages/ManagerCalendarPage';
import LoadingScreen from './components/LoadingScreen';
import ManagementError from './components/ManagementError';
import { MANAGER_SESSION_KEY } from './data/managerAuth';
import { getClients, getManagerSlug } from './data/supabaseData';

function NavigationScrollReset() {
  const { pathname, search, hash } = useLocation();
  const locationKey = `${pathname}${search}${hash}`;
  const previousLocationKey = useRef(locationKey);

  useEffect(() => {
    if (previousLocationKey.current === locationKey) return;

    previousLocationKey.current = locationKey;
    const root = document.documentElement;
    const previousScrollBehavior = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';

    const resetScroll = () => {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    };

    resetScroll();
    const frame = window.requestAnimationFrame(() => {
      resetScroll();
      root.style.scrollBehavior = previousScrollBehavior;
    });

    return () => {
      window.cancelAnimationFrame(frame);
      root.style.scrollBehavior = previousScrollBehavior;
    };
  }, [locationKey]);

  return null;
}

function ClientRoute({ clients, loadingError, loading }) {
  const { clientSlug } = useParams();
  const client = clients.find((item) => item.slug === clientSlug);

  if (loading && !client) {
    return (
      <ClientPage
        client={{ slug: clientSlug, name: 'Agende sua viagem' }}
        initialClientLoading
      />
    );
  }
  if (loading) return <ClientPage client={client} />;
  if (loadingError) return <ManagementError message={loadingError} />;
  if (!client) {
    return <Navigate to="/" replace />;
  }

  return <ClientPage client={client} />;
}

function ManagementRoute({ clients, managerSlug, loading, onLogout, onClientUpdate }) {
  const managerClient = clients.find((client) => client.slug === managerSlug);

  if (loading) return <LoadingScreen message="Conectando ao banco..." />;
  if (!managerClient) {
    return <Navigate to="/login" replace />;
  }

  return (
    <ManagementPage
      client={managerClient}
      onLogout={onLogout}
      onClientUpdate={onClientUpdate}
    />
  );
}

function DashboardRoute({ clients, managerSlug, loading, onLogout }) {
  const managerClient = clients.find((client) => client.slug === managerSlug);

  if (loading) return <LoadingScreen message="Conectando ao banco..." />;
  if (!managerClient) {
    return <Navigate to="/login" replace />;
  }

  return <DashboardPage client={managerClient} onLogout={onLogout} />;
}

function AccountantRoute({ clients, managerSlug, loading, onLogout }) {
  const managerClient = clients.find((client) => client.slug === managerSlug);

  if (loading) return <LoadingScreen message="Conectando ao banco..." />;
  if (!managerClient) {
    return <Navigate to="/login" replace />;
  }

  return <AccountantPage client={managerClient} onLogout={onLogout} />;
}

function ManagerDataRoute({ clients, managerSlug, loading, mode, onLogout }) {
  const managerClient = clients.find((client) => client.slug === managerSlug);

  if (loading) return <LoadingScreen message="Conectando ao banco..." />;
  if (!managerClient) {
    return <Navigate to="/login" replace />;
  }

  return (
    <ManagerDataPage
      client={managerClient}
      mode={mode}
      onLogout={onLogout}
    />
  );
}

function ManagerCalendarRoute({ clients, managerSlug, loading, onLogout }) {
  const managerClient = clients.find((client) => client.slug === managerSlug);

  if (loading) return <LoadingScreen message="Conectando ao banco..." />;
  if (!managerClient) {
    return <Navigate to="/login" replace />;
  }

  return <ManagerCalendarPage client={managerClient} onLogout={onLogout} />;
}

function App() {
  const [clientsState, setClientsState] = useState({
    clients: [],
    loading: true,
    error: '',
    authError: '',
  });
  const [managerSlug, setManagerSlug] = useState(sessionStorage.getItem(MANAGER_SESSION_KEY));

  const handleClientUpdate = (updatedClient) => {
    setClientsState((current) => ({
      ...current,
      clients: current.clients.map((client) => (
        client.slug === updatedClient.slug ? updatedClient : client
      )),
    }));
  };

  useEffect(() => {
    let active = true;
    Promise.allSettled([getClients(), getManagerSlug()])
      .then(([clientsResult, managerResult]) => {
        if (active) {
          const clients = clientsResult.status === 'fulfilled' ? clientsResult.value : [];
          const authenticatedSlug = managerResult.status === 'fulfilled'
            ? managerResult.value
            : null;
          setClientsState({
            clients,
            loading: false,
            error: clientsResult.status === 'rejected' ? clientsResult.reason.message : '',
            authError: managerResult.status === 'rejected' ? managerResult.reason.message : '',
          });
          setManagerSlug(authenticatedSlug);
          if (authenticatedSlug) {
            sessionStorage.setItem(MANAGER_SESSION_KEY, authenticatedSlug);
          } else {
            sessionStorage.removeItem(MANAGER_SESSION_KEY);
          }
        }
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <NavigationScrollReset />
      <Routes>
        <Route
          path="/"
          element={clientsState.loading
            ? <LoadingScreen message="Aguarde um momento..." />
            : <HomePage clients={clientsState.clients} clientsError={clientsState.error} />}
        />
        <Route
          path="/login"
          element={clientsState.loading
            ? <LoadingScreen message="Conectando ao banco..." />
            : clientsState.error || clientsState.authError
              ? <ManagementError message={clientsState.error || clientsState.authError} />
              : <LoginPage
                clients={clientsState.clients}
                managerSlug={managerSlug}
                onLogin={setManagerSlug}
              />}
        />
        <Route
          path="/minhas-passagens"
          element={(
            <CustomerPortalPage
              clients={clientsState.clients}
              initialClientLoading={clientsState.loading}
            />
          )}
        />
        <Route
          path="/gerenciamento"
          element={(
            <ManagementRoute
              clients={clientsState.clients}
              managerSlug={managerSlug}
              loading={clientsState.loading}
              onLogout={() => setManagerSlug(null)}
              onClientUpdate={handleClientUpdate}
            />
          )}
        />
        <Route
          path="/gerenciamento/dashboard"
          element={(
            <DashboardRoute
              clients={clientsState.clients}
              managerSlug={managerSlug}
              loading={clientsState.loading}
              onLogout={() => setManagerSlug(null)}
            />
          )}
        />
        <Route
          path="/gerenciamento/contabilidade"
          element={(
            <AccountantRoute
              clients={clientsState.clients}
              managerSlug={managerSlug}
              loading={clientsState.loading}
              onLogout={() => setManagerSlug(null)}
            />
          )}
        />
        <Route
          path="/gerenciamento/reservas"
          element={(
            <ManagerDataRoute
              clients={clientsState.clients}
              managerSlug={managerSlug}
              loading={clientsState.loading}
              mode="reservations"
              onLogout={() => setManagerSlug(null)}
            />
          )}
        />
        <Route
          path="/gerenciamento/passageiros"
          element={(
            <ManagerDataRoute
              clients={clientsState.clients}
              managerSlug={managerSlug}
              loading={clientsState.loading}
              mode="passengers"
              onLogout={() => setManagerSlug(null)}
            />
          )}
        />
        <Route
          path="/gerenciamento/calendario"
          element={(
            <ManagerCalendarRoute
              clients={clientsState.clients}
              managerSlug={managerSlug}
              loading={clientsState.loading}
              onLogout={() => setManagerSlug(null)}
            />
          )}
        />
        <Route path="/gerenciamento/master" element={<MasterAdminPage />} />
        <Route path="/:clientSlug" element={<ClientRoute clients={clientsState.clients} loading={clientsState.loading} loadingError={clientsState.error} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
