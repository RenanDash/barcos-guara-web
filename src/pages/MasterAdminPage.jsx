import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ManagementError from '../components/ManagementError';
import SiteHeader from '../components/SiteHeader';
import useAdminTheme from '../hooks/useAdminTheme';
import { masterAdminRequest } from '../data/masterAdmin';
import { signOutManager } from '../data/supabaseData';
import '../styles/master-admin.css';

const navigation = [
  ['overview', 'Visão geral', '▦'],
  ['companies', 'Empresas', '⌂'],
  ['comparison', 'Comparativo', '⇄'],
  ['users', 'Usuários', '♙'],
  ['trips', 'Viagens', '↗'],
  ['finance', 'Financeiro', 'R$'],
  ['cancellations', 'Cancelamentos', '↶'],
  ['reports', 'Relatórios', '▤'],
  ['audit', 'Auditoria e atividades', '◷'],
  ['settings', 'Configurações', '⚙'],
];

const blankCompany = {
  slug: '',
  name: '',
  ownerName: '',
  email: '',
  phone: '',
  document: '',
  city: '',
};

function localDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function getDateRange(preset) {
  const end = new Date();
  const start = new Date(end);
  if (preset === 'today') {
    return { startDate: localDateKey(end), endDate: localDateKey(end) };
  }
  if (preset === 'last-7-days') start.setDate(start.getDate() - 6);
  else if (preset === 'last-30-days') start.setDate(start.getDate() - 29);
  else if (preset === 'current-month') start.setDate(1);
  else if (preset === 'previous-month') {
    start.setDate(1);
    start.setMonth(start.getMonth() - 1);
    end.setDate(0);
  } else if (preset === 'last-6-months') {
    start.setDate(1);
    start.setMonth(start.getMonth() - 5);
  } else if (preset === 'current-year') {
    start.setMonth(0, 1);
  }
  return { startDate: localDateKey(start), endDate: localDateKey(end) };
}

function companyName(company) {
  return company?.company?.nome ?? company?.client?.name ?? company?.slug ?? 'Empresa';
}

function money(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value));
}

function dateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat('pt-BR').format(date);
}

function exportCsv(filename, rows) {
  if (!rows.length) return;
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const quote = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const content = [
    columns.map(quote).join(';'),
    ...rows.map((row) => columns.map((column) => quote(row[column])).join(';')),
  ].join('\r\n');
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

function MetricCard({ label, value, note }) {
  return (
    <article className="master-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </article>
  );
}

function RankingBars({
  title,
  companies,
  metric,
  valueFormatter = (value) => String(value ?? '—'),
  ascending = false,
}) {
  const ranked = [...companies]
    .filter((company) => company.metrics?.[metric] !== null && company.metrics?.[metric] !== undefined)
    .sort((left, right) => ascending
      ? Number(left.metrics[metric]) - Number(right.metrics[metric])
      : Number(right.metrics[metric]) - Number(left.metrics[metric]))
    .slice(0, 8);
  const maximum = Math.max(1, ...ranked.map((company) => Number(company.metrics[metric]) || 0));
  return (
    <section className="master-panel">
      <div className="master-panel__heading">
        <h2>{title}</h2>
        <span>Dados consolidados do banco</span>
      </div>
      {ranked.length ? (
        <div className="master-ranking">
          {ranked.map((company, index) => (
            <div className="master-ranking__row" key={company.slug}>
              <span className="master-ranking__place">{index + 1}</span>
              <span className="master-ranking__name">{companyName(company)}</span>
              <span className="master-ranking__track">
                <span style={{ width: `${Math.max(3, (Number(company.metrics[metric]) / maximum) * 100)}%` }} />
              </span>
              <strong>{valueFormatter(company.metrics[metric])}</strong>
            </div>
          ))}
        </div>
      ) : <p className="master-empty">Ainda não há dados disponíveis para este indicador.</p>}
    </section>
  );
}

function GrowthBars({ points }) {
  const maximum = Math.max(1, ...points.flatMap((point) => [point.newUsers, point.tripsWithBookings]));
  return (
    <section className="master-panel">
      <div className="master-panel__heading"><h2>Crescimento da plataforma</h2><span>Últimos 12 meses</span></div>
      {points.length ? (
        <>
          <div className="master-growth-chart">
            {points.map((point) => (
              <div className="master-growth-chart__month" key={point.month} title={`${point.month}: ${point.newUsers} cadastros, ${point.tripsWithBookings} saídas`}>
                <div className="master-growth-chart__bars">
                  <span className="is-users" style={{ height: `${Math.max(point.newUsers ? 4 : 0, point.newUsers / maximum * 100)}%` }} />
                  <span className="is-trips" style={{ height: `${Math.max(point.tripsWithBookings ? 4 : 0, point.tripsWithBookings / maximum * 100)}%` }} />
                </div>
                <small>{point.month.slice(5)}</small>
              </div>
            ))}
          </div>
          <div className="master-chart-legend"><span className="is-users">Novos usuários</span><span className="is-trips">Saídas com reservas</span></div>
        </>
      ) : <p className="master-empty">Não há dados de crescimento disponíveis.</p>}
    </section>
  );
}

function TrendGraph({ title, series, companies, metric, valueFormatter = (value) => String(value ?? '—') }) {
  const slugs = series[0]?.metrics.map((item) => item.slug) ?? [];
  const allValues = series.flatMap((point) => point.metrics.map((item) => item[metric]))
    .filter((value) => value !== null && value !== undefined && Number.isFinite(Number(value)))
    .map(Number);
  const maximum = Math.max(1, ...allValues);
  const minimum = Math.min(0, ...allValues);
  const palette = ['#3785ca', '#e7963d', '#36a17b', '#a16bc5', '#df5c66', '#6076c3', '#3c9eac', '#bc7c55'];
  const chartWidth = 640;
  const chartHeight = 190;
  const left = 36;
  const right = 12;
  const top = 14;
  const bottom = 34;
  const pointsWidth = chartWidth - left - right;
  const pointsHeight = chartHeight - top - bottom;
  const xFor = (index) => left + (series.length <= 1 ? pointsWidth / 2 : index * pointsWidth / (series.length - 1));
  const yFor = (value) => top + pointsHeight - ((Number(value) - minimum) / (maximum - minimum || 1)) * pointsHeight;
  return (
    <section className="master-panel">
      <div className="master-panel__heading"><h2>{title}</h2><span>{series.length ? `${series[0].label} — ${series[series.length - 1].label}` : 'Sem dados'}</span></div>
      {allValues.length ? (
        <>
          <svg className="master-line-chart" viewBox={`0 0 ${chartWidth} ${chartHeight}`} role="img" aria-label={title}>
            {[0, 0.5, 1].map((fraction) => {
              const y = top + pointsHeight * fraction;
              const labelValue = maximum - (maximum - minimum) * fraction;
              return <g key={fraction}><line x1={left} x2={chartWidth - right} y1={y} y2={y} /><text x="0" y={y + 4}>{valueFormatter(labelValue)}</text></g>;
            })}
            {slugs.map((slug, companyIndex) => {
              let drawing = false;
              const path = series.map((bucket, index) => {
                const item = bucket.metrics.find((metricItem) => metricItem.slug === slug);
                const value = item?.[metric];
                if (value === null || value === undefined) {
                  drawing = false;
                  return null;
                }
                const command = drawing ? 'L' : 'M';
                drawing = true;
                return `${command}${xFor(index)},${yFor(value)}`;
              }).filter(Boolean).join(' ');
              return <path key={slug} d={path} stroke={palette[companyIndex % palette.length]} />;
            })}
            {[0, Math.floor((series.length - 1) / 2), series.length - 1].filter((value, index, list) => list.indexOf(value) === index).map((index) => (
              <text className="master-line-chart__label" key={series[index]?.key} x={xFor(index)} y={chartHeight - 8} textAnchor="middle">{series[index]?.label}</text>
            ))}
          </svg>
          <div className="master-chart-legend">
            {slugs.map((slug, index) => <span key={slug} style={{ '--legend-color': palette[index % palette.length] }}>{companies.find((company) => company.slug === slug)?.client?.name ?? slug}</span>)}
          </div>
        </>
      ) : <p className="master-empty">Não há dados disponíveis para este gráfico no período.</p>}
    </section>
  );
}

function ResultsPager({ page, total, onPageChange }) {
  const pageCount = Math.max(1, Math.ceil(total / 50));
  if (pageCount <= 1) return null;
  return (
    <div className="master-pager">
      <span>{total} resultados · página {page} de {pageCount}</span>
      <div>
        <button type="button" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Anterior</button>
        <button type="button" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)}>Próxima</button>
      </div>
    </div>
  );
}

function MasterAdminPage() {
  const navigate = useNavigate();
  const theme = useAdminTheme();
  const [section, setSection] = useState('overview');
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [summary, setSummary] = useState(null);
  const [growth, setGrowth] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [selectedCompany, setSelectedCompany] = useState(null);
  const [companyDetail, setCompanyDetail] = useState(null);
  const [companyForm, setCompanyForm] = useState(blankCompany);
  const [companyFormOpen, setCompanyFormOpen] = useState(false);
  const [users, setUsers] = useState([]);
  const [userDetail, setUserDetail] = useState(null);
  const [trips, setTrips] = useState([]);
  const [cancellations, setCancellations] = useState([]);
  const [audit, setAudit] = useState([]);
  const [search, setSearch] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [tripStartDate, setTripStartDate] = useState('');
  const [tripEndDate, setTripEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [listTotal, setListTotal] = useState(0);
  const [period, setPeriod] = useState('last-30-days');
  const [customRange, setCustomRange] = useState(getDateRange('last-30-days'));
  const [selectedSlugs, setSelectedSlugs] = useState([]);
  const [comparison, setComparison] = useState(null);
  const [tripDetail, setTripDetail] = useState(null);

  const loadOverview = useCallback(async () => {
    const data = await masterAdminRequest('overview');
    setSummary(data.summary);
    setGrowth(data.growth);
    setCompanies(data.companies);
    setSelectedSlugs((current) => current.length ? current : data.companies.map((item) => item.slug));
  }, []);

  const loadSection = useCallback(async (nextSection = section, nextPage = 1) => {
    setLoading(true);
    setError('');
    setNotice('');
    setPage(nextPage);
    try {
      if (nextSection === 'overview') {
        await loadOverview();
      } else if (nextSection === 'companies') {
        const data = await masterAdminRequest('companies.list');
        setCompanies(data.companies);
      } else if (nextSection === 'users') {
        const data = await masterAdminRequest('users.list', {
          search,
          companySlug: companyFilter || undefined,
          status: statusFilter || undefined,
          createdFrom: createdFrom || undefined,
          createdTo: createdTo || undefined,
          page: nextPage,
        });
        setUsers(data.items);
        setListTotal(data.total);
      } else if (nextSection === 'trips') {
        const data = await masterAdminRequest('trips.list', {
          search,
          companySlug: companyFilter || undefined,
          status: statusFilter || undefined,
          startDate: tripStartDate || undefined,
          endDate: tripEndDate || undefined,
          page: nextPage,
        });
        setTrips(data.items);
        setListTotal(data.total);
      } else if (nextSection === 'cancellations') {
        const data = await masterAdminRequest('cancellations.list', {
          search,
          companySlug: companyFilter || undefined,
          page: nextPage,
        });
        setCancellations(data.items);
        setListTotal(data.total);
      } else if (nextSection === 'audit') {
        const data = await masterAdminRequest('audit.list');
        setAudit(data.items);
      } else if (nextSection === 'comparison' || nextSection === 'finance' || nextSection === 'reports') {
        const range = period === 'custom' ? customRange : getDateRange(period);
        const data = await masterAdminRequest('comparison', {
          ...range,
          slugs: selectedSlugs.length ? selectedSlugs : companies.map((item) => item.slug),
        });
        setComparison(data);
        setCompanies(data.companies);
      }
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [companies, companyFilter, createdFrom, createdTo, customRange, loadOverview, period, search, section, selectedSlugs, statusFilter, tripEndDate, tripStartDate]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const isMaster = await masterAdminRequest('authorize');
        if (!isMaster.isMaster || isMaster.mfaRequired) {
          if (!isMaster.mfaRequired) await signOutManager();
          navigate('/login', { replace: true });
          return;
        }
        if (active) {
          setAuthorized(true);
          await loadOverview();
        }
      } catch (authorizationError) {
        if (active) setError(authorizationError.message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadOverview, navigate]);

  const compareMetrics = comparison?.metrics ?? [];
  const companyBySlug = useMemo(
    () => new Map(companies.map((company) => [company.slug, company])),
    [companies],
  );

  const handleSection = (nextSection) => {
    setSection(nextSection);
    setError('');
    if (authorized) loadSection(nextSection);
  };

  const handleSearch = async (event) => {
    event.preventDefault();
    await loadSection(section, 1);
  };

  const handleLogout = async () => {
    setLoading(true);
    try {
      await signOutManager();
      navigate('/login', { replace: true });
    } catch (logoutError) {
      setError(logoutError.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCompanyCreate = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const result = await masterAdminRequest('company.create', companyForm);
      setCompanyForm(blankCompany);
      setCompanyFormOpen(false);
      setNotice(`Empresa criada. O convite de acesso foi enviado para o responsável.`);
      await loadOverview();
      setSelectedCompany(result.slug);
      const detail = await masterAdminRequest('company.detail', { slug: result.slug });
      setCompanyDetail(detail);
    } catch (createError) {
      setError(createError.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCompanyStatus = async (company, active) => {
    setLoading(true);
    setError('');
    try {
      await masterAdminRequest('company.set-status', { slug: company.slug, active });
      setNotice(active ? 'Empresa reativada.' : 'Empresa suspensa. O bloqueio de acesso é validado no banco.');
      await loadOverview();
      const detail = await masterAdminRequest('company.detail', { slug: company.slug });
      setCompanyDetail(detail);
    } catch (statusError) {
      setError(statusError.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCompanySelect = async (company) => {
    setSelectedCompany(company.slug);
    setError('');
    setCompanyDetail(null);
    try {
      const detail = await masterAdminRequest('company.detail', { slug: company.slug });
      setCompanyDetail(detail);
    } catch (detailError) {
      setError(detailError.message);
    }
  };

  const handleCompanyUpdate = async (event) => {
    event.preventDefault();
    if (!selectedCompany) return;
    setLoading(true);
    setError('');
    try {
      await masterAdminRequest('company.update', { ...companyForm, slug: selectedCompany });
      setNotice('Dados da empresa atualizados.');
      await loadOverview();
      const detail = await masterAdminRequest('company.detail', { slug: selectedCompany });
      setCompanyDetail(detail);
    } catch (updateError) {
      setError(updateError.message);
    } finally {
      setLoading(false);
    }
  };

  const openCompanyEditor = (company) => {
    setSelectedCompany(company.slug);
    setCompanyFormOpen(true);
    setCompanyForm({
      slug: company.slug,
      name: company.company?.nome ?? company.client?.name ?? '',
      ownerName: company.company?.nomeProprietario ?? '',
      email: company.company?.email ?? '',
      phone: company.company?.telefone ?? '',
      document: company.company?.documento ?? '',
      city: company.company?.cidade ?? company.client?.city ?? '',
    });
    setCompanyFormOpen(true);
  };

  const handleTripSelect = async (trip) => {
    setError('');
    try {
      const data = await masterAdminRequest('trip.detail', { id: trip.id });
      setTripDetail(data);
    } catch (detailError) {
      setError(detailError.message);
    }
  };

  const handleUserSelect = async (user) => {
    setError('');
    setUserDetail(null);
    try {
      const data = await masterAdminRequest('user.detail', { id: user.id });
      setUserDetail(data);
    } catch (detailError) {
      setError(detailError.message);
    }
  };

  const exportCurrent = () => {
    if (section === 'companies') {
      exportCsv('empresas-master.csv', companies.map((company) => ({
        slug: company.slug,
        empresa: companyName(company),
        status: company.status,
        responsavel: company.company?.nomeProprietario ?? '',
        email: company.company?.email ?? '',
        viagens: company.metrics?.totalTripsWithBookings ?? '',
        faturamentoBruto: company.metrics?.grossRevenue ?? '',
      })));
    } else if (section === 'users') {
      exportCsv('usuarios-master.csv', users);
    } else if (section === 'trips') {
      exportCsv('viagens-master.csv', trips);
    } else if (section === 'cancellations') {
      exportCsv('cancelamentos-master.csv', cancellations);
    } else if (comparison) {
      exportCsv('comparativo-master.csv', compareMetrics.map((item) => ({
        empresa: companyBySlug.get(item.slug)?.client?.name ?? item.slug,
        ...item,
      })));
    } else if (section === 'audit') {
      exportCsv('auditoria-master.csv', audit);
    }
  };

  const sectionName = navigation.find(([key]) => key === section)?.[1] ?? 'Visão geral';
  const range = period === 'custom' ? customRange : getDateRange(period);

  if (!authorized && !loading && error) {
    return <main className="master-guard"><ManagementError message={error} /><button className="button button--primary" onClick={() => navigate('/login')}>Voltar ao login</button></main>;
  }

  return (
    <div className="master-shell" data-admin-theme={theme}>
      <aside className="master-sidebar">
        <a className="master-brand" href="/" aria-label="Táxi Náutico">
          <span className="master-brand__mark">⚓︎</span>
          <span><strong>Táxi Náutico</strong><small>MASTER CONSOLE</small></span>
        </a>
        <nav className="master-nav" aria-label="Menu MASTER">
          {navigation.map(([key, label, icon]) => (
            <button
              className={`master-nav__item${section === key ? ' is-active' : ''}`}
              key={key}
              type="button"
              onClick={() => handleSection(key)}
              aria-current={section === key ? 'page' : undefined}
            >
              <span aria-hidden="true">{icon}</span>{label}
            </button>
          ))}
        </nav>
        <button className="master-nav__logout" type="button" onClick={handleLogout} disabled={loading}>
          <span aria-hidden="true">↪</span>Sair da conta
        </button>
        <div className="master-sidebar__foot">Acesso restrito · atividade auditada</div>
      </aside>

      <main className="master-main">
        <SiteHeader
          className="master-topbar"
          innerClassName="master-topbar__inner"
          actions={(
            <div className="master-topbar__content">
              <div>
                <span className="master-eyebrow">Administração da plataforma</span>
                <h1>{sectionName}</h1>
              </div>
              <div className="master-topbar__actions">
                <button className="button button--secondary" type="button" onClick={exportCurrent}>Exportar CSV</button>
                <button className="button button--secondary" type="button" onClick={() => window.print()}>Salvar PDF</button>
                <span className="master-secure-badge"><span /> MASTER</span>
              </div>
            </div>
          )}
        />

        <section className="master-content">
          {error && <ManagementError message={error} />}
          {notice && <p className="master-notice" role="status">{notice}</p>}
          {loading && <p className="master-loading" role="status">Atualizando dados administrativos…</p>}

          {section === 'overview' && (
            <>
              <div className="master-intro">
                <div><h2>Visão geral da operação</h2><p>Indicadores consolidados a partir dos cadastros e movimentações disponíveis.</p></div>
                <button className="button button--primary" type="button" onClick={() => { setSection('companies'); setCompanyFormOpen(true); }}>+ Nova empresa</button>
              </div>
              <div className="master-metrics-grid">
                <MetricCard label="Empresas cadastradas" value={summary?.companies ?? '—'} note={`${summary?.activeCompanies ?? 0} ativas · ${summary?.suspendedCompanies ?? 0} suspensas`} />
                <MetricCard label="Usuários cadastrados" value={summary?.users ?? '—'} note={`${summary?.activeUsers ?? 0} contas sem suspensão`} />
                <MetricCard label="Viagens com reservas" value={summary?.tripsWithBookings ?? '—'} note="Contagem de saídas com reservas" />
                <MetricCard label="Viagens concluídas" value="—" note="O banco não registra status operacional da viagem" />
                <MetricCard label="Viagens em andamento" value="—" note="Sem status operacional confiável" />
                <MetricCard label="Viagens canceladas" value={summary?.cancelledTrips ?? '—'} note="Cancelamentos de saída registrados" />
                <MetricCard label="Volume pago" value={money(summary?.grossRevenue)} note="Pagamentos confirmados, antes de reembolsos" />
                <MetricCard label="Reembolsos concluídos" value={money(summary?.refundedAmount)} note="Valores efetivamente registrados" />
              </div>
              <div className="master-panels-grid">
                <RankingBars title="Empresas por faturamento" companies={companies} metric="grossRevenue" valueFormatter={money} />
                <RankingBars title="Empresas por viagens com reservas" companies={companies} metric="totalTripsWithBookings" />
              </div>
              <RankingBars title="Empresas com mais cancelamentos" companies={companies} metric="bookingCancellations" />
              <GrowthBars points={growth} />
            </>
          )}

          {section === 'companies' && (
            <>
              <div className="master-intro">
                <div><h2>Empresas da plataforma</h2><p>{companies.length} registros · detalhes e métricas por empresa.</p></div>
                <button className="button button--primary" type="button" onClick={() => { setCompanyForm(blankCompany); setCompanyFormOpen((open) => !open); }}>
                  {companyFormOpen ? 'Fechar cadastro' : '+ Criar empresa'}
                </button>
              </div>
              {companyFormOpen && (
                <form className="master-form master-panel" onSubmit={selectedCompany ? handleCompanyUpdate : handleCompanyCreate}>
                  <div className="master-panel__heading"><h2>{selectedCompany ? 'Editar empresa' : 'Nova empresa'}</h2><span>O responsável receberá um convite seguro por e-mail.</span></div>
                  <div className="master-form__grid">
                    {!selectedCompany && <label>Identificador da empresa<input value={companyForm.slug} onChange={(event) => setCompanyForm({ ...companyForm, slug: event.target.value })} required pattern="[a-zA-Z0-9-]+" autoComplete="off" /></label>}
                    <label>Nome da empresa<input value={companyForm.name} onChange={(event) => setCompanyForm({ ...companyForm, name: event.target.value })} required maxLength={120} /></label>
                    <label>Responsável<input value={companyForm.ownerName} onChange={(event) => setCompanyForm({ ...companyForm, ownerName: event.target.value })} required maxLength={120} /></label>
                    <label>E-mail do responsável<input type="email" value={companyForm.email} onChange={(event) => setCompanyForm({ ...companyForm, email: event.target.value })} required={!selectedCompany} /></label>
                    <label>Telefone<input type="tel" value={companyForm.phone} onChange={(event) => setCompanyForm({ ...companyForm, phone: event.target.value })} /></label>
                    <label>CNPJ / documento<input value={companyForm.document} onChange={(event) => setCompanyForm({ ...companyForm, document: event.target.value })} /></label>
                    <label>Cidade<input value={companyForm.city} onChange={(event) => setCompanyForm({ ...companyForm, city: event.target.value })} /></label>
                  </div>
                  <div className="master-form__actions">
                    <button className="button button--primary" type="submit" disabled={loading}>{selectedCompany ? 'Salvar alterações' : 'Criar e enviar convite'}</button>
                    {selectedCompany && <button className="button button--secondary" type="button" onClick={() => { setSelectedCompany(null); setCompanyForm(blankCompany); setCompanyFormOpen(false); }}>Cancelar edição</button>}
                  </div>
                </form>
              )}
              <div className="master-panel master-table-wrap">
                <table className="master-table">
                  <thead><tr><th>Empresa</th><th>Responsável</th><th>Status</th><th>Viagens</th><th>Faturamento bruto</th><th>Ações</th></tr></thead>
                  <tbody>
                    {companies.map((company) => (
                      <tr key={company.slug} className={selectedCompany === company.slug ? 'is-selected' : ''}>
                        <td><button className="master-table__link" type="button" onClick={() => handleCompanySelect(company)}>{companyName(company)}<small>{company.slug}</small></button></td>
                        <td>{company.company?.nomeProprietario ?? '—'}<small>{company.company?.email ?? 'Sem e-mail cadastrado'}</small></td>
                        <td><span className={`master-status${company.status === 'ativa' ? ' is-active' : ' is-suspended'}`}>{company.status}</span></td>
                        <td>{company.metrics?.totalTripsWithBookings ?? '—'}</td>
                        <td>{company.metrics?.paidBookings ? money(company.metrics.grossRevenue) : '—'}</td>
                        <td className="master-table__actions">
                          <button type="button" onClick={() => openCompanyEditor(company)}>Editar</button>
                          <button type="button" onClick={() => handleCompanyStatus(company, company.status !== 'ativa')} disabled={loading}>
                            {company.status === 'ativa' ? 'Suspender' : 'Reativar'}
                          </button>
                        </td>
                      </tr>
                    ))}
                    {!companies.length && <tr><td colSpan="6">Nenhuma empresa cadastrada.</td></tr>}
                  </tbody>
                </table>
              </div>
              {companyDetail && (
                <section className="master-panel master-detail">
                  <div className="master-panel__heading"><h2>{companyName(companyDetail.company)}</h2><span>Dados cadastrais e histórico disponível</span></div>
                  <div className="master-detail__grid">
                    <p><span>Identificador</span><strong>{companyDetail.company.slug}</strong></p>
                    <p><span>Cadastro (conta responsável)</span><strong>{dateTime(companyDetail.company.createdAt)}</strong></p>
                    <p><span>Responsável</span><strong>{companyDetail.company.company?.nomeProprietario ?? '—'}</strong></p>
                    <p><span>Usuários vinculados</span><strong>{companyDetail.users.length}</strong></p>
                    <p><span>Viagens com reservas</span><strong>{companyDetail.company.metrics.totalTripsWithBookings}</strong></p>
                    <p><span>Faturamento líquido registrado</span><strong>{money(companyDetail.company.metrics.netRevenue)}</strong></p>
                  </div>
                  <div className="master-panels-grid">
                    <TrendGraph title="Evolução mensal do faturamento" series={companyDetail.trend} companies={[companyDetail.company]} metric="netRevenue" valueFormatter={money} />
                    <TrendGraph title="Evolução mensal das saídas" series={companyDetail.trend} companies={[companyDetail.company]} metric="trips" />
                  </div>
                  <h3>Usuários vinculados</h3>
                  <div className="master-table-wrap"><table className="master-table"><thead><tr><th>Nome</th><th>E-mail</th><th>Cadastro</th><th>Última atividade</th></tr></thead><tbody>{companyDetail.users.map((user) => <tr key={user.id}><td>{user.name || '—'}</td><td>{user.email}</td><td>{dateTime(user.createdAt)}</td><td>{dateTime(user.lastActivityAt)}</td></tr>)}{!companyDetail.users.length && <tr><td colSpan="4">Nenhum usuário vinculado disponível.</td></tr>}</tbody></table></div>
                  <h3>Atividade administrativa</h3>
                  <ul className="master-activity-list">{companyDetail.audit.map((item) => <li key={item.id}><strong>{item.action}</strong><span>{dateTime(item.created_at)}</span></li>)}</ul>
                </section>
              )}
            </>
          )}

          {(section === 'comparison' || section === 'finance' || section === 'reports') && (
            <>
              <div className="master-intro">
                <div><h2>{section === 'comparison' ? 'Comparativo entre empresas' : section === 'finance' ? 'Visão financeira' : 'Relatórios operacionais'}</h2><p>As empresas selecionadas são comparadas no mesmo intervalo.</p></div>
                <button className="button button--primary" type="button" onClick={() => loadSection(section)}>Aplicar filtros</button>
              </div>
              <div className="master-panel master-filters">
                <label>Período<select value={period} onChange={(event) => setPeriod(event.target.value)}>
                  <option value="today">Hoje</option><option value="last-7-days">Últimos 7 dias</option><option value="last-30-days">Últimos 30 dias</option>
                  <option value="current-month">Este mês</option><option value="previous-month">Mês anterior</option><option value="last-6-months">Últimos 6 meses</option><option value="current-year">Este ano</option><option value="custom">Personalizado</option>
                </select></label>
                {period === 'custom' && (
                  <>
                    <label>Início<input type="date" value={customRange.startDate} onChange={(event) => setCustomRange({ ...customRange, startDate: event.target.value })} /></label>
                    <label>Fim<input type="date" value={customRange.endDate} onChange={(event) => setCustomRange({ ...customRange, endDate: event.target.value })} /></label>
                  </>
                )}
                <div className="master-company-picks" aria-label="Empresas incluídas">
                  {companies.map((company) => <label key={company.slug}><input type="checkbox" checked={selectedSlugs.includes(company.slug)} onChange={(event) => setSelectedSlugs(event.target.checked ? [...selectedSlugs, company.slug] : selectedSlugs.filter((slug) => slug !== company.slug))} />{companyName(company)}</label>)}
                </div>
              </div>
              <p className="master-period-note">Período: {range.startDate} a {range.endDate}. Reembolsos concluídos são descontados do faturamento líquido; lucro só aparece quando há despesas registradas.</p>
              <div className="master-smart-insights">
                {[
                  ['Maior faturamento líquido', [...compareMetrics].sort((a, b) => Number(b.netRevenue ?? -Infinity) - Number(a.netRevenue ?? -Infinity))[0], 'netRevenue', money],
                  ['Maior volume de viagens', [...compareMetrics].sort((a, b) => b.trips - a.trips)[0], 'trips', (value) => value],
                  ['Maior crescimento', [...compareMetrics].filter((item) => item.revenueGrowth !== null).sort((a, b) => b.revenueGrowth - a.revenueGrowth)[0], 'revenueGrowth', (value) => `${Number(value).toFixed(1)}%`],
                  ['Mais cancelamentos', [...compareMetrics].sort((a, b) => b.cancelledTrips - a.cancelledTrips)[0], 'cancelledTrips', (value) => value],
                ].map(([label, winner, field, format]) => <article key={label}><span>{label}</span><strong>{winner && winner[field] !== null ? companyBySlug.get(winner.slug)?.client?.name ?? winner.slug : '—'}</strong><small>{winner && winner[field] !== null ? format(winner[field]) : 'Dados indisponíveis'}</small></article>)}
              </div>
              {compareMetrics.some((item) => item.revenueGrowth !== null && item.revenueGrowth <= -20) && <p className="master-alert">Atenção: uma ou mais empresas tiveram queda de faturamento de 20% ou mais em relação ao período anterior de mesma duração.</p>}
              <div className="master-panels-grid">
                <TrendGraph title="Faturamento líquido por período" series={comparison?.series ?? []} companies={companies} metric="netRevenue" valueFormatter={money} />
                <TrendGraph title="Viagens com reservas por período" series={comparison?.series ?? []} companies={companies} metric="trips" />
                <TrendGraph title="Cancelamentos de viagens por período" series={comparison?.series ?? []} companies={companies} metric="cancelledTrips" />
                <TrendGraph title="Lucro operacional por período" series={comparison?.series ?? []} companies={companies} metric="profit" valueFormatter={money} />
              </div>
              <div className="master-panels-grid">
                <RankingBars title="Ranking de faturamento líquido" companies={compareMetrics.map((metric) => ({ ...companyBySlug.get(metric.slug), slug: metric.slug, metrics: { netRevenue: metric.netRevenue } }))} metric="netRevenue" valueFormatter={money} />
                <RankingBars title="Ranking de volume de viagens" companies={compareMetrics.map((metric) => ({ ...companyBySlug.get(metric.slug), slug: metric.slug, metrics: { trips: metric.trips } }))} metric="trips" />
                <RankingBars title="Ranking de lucro operacional" companies={compareMetrics.map((metric) => ({ ...companyBySlug.get(metric.slug), slug: metric.slug, metrics: { profit: metric.profit } }))} metric="profit" valueFormatter={money} />
                <RankingBars title="Ranking de clientes" companies={compareMetrics.map((metric) => ({ ...companyBySlug.get(metric.slug), slug: metric.slug, metrics: { customers: metric.customers } }))} metric="customers" />
                <RankingBars title="Ranking de ticket médio" companies={compareMetrics.map((metric) => ({ ...companyBySlug.get(metric.slug), slug: metric.slug, metrics: { averageTicket: metric.averageTicket } }))} metric="averageTicket" valueFormatter={money} />
                <RankingBars title="Menor taxa de cancelamento" companies={compareMetrics.map((metric) => ({ ...companyBySlug.get(metric.slug), slug: metric.slug, metrics: { cancellationRate: metric.cancellationRate } }))} metric="cancellationRate" ascending valueFormatter={(value) => `${Number(value).toFixed(1)}%`} />
                <RankingBars title="Maior crescimento de faturamento" companies={compareMetrics.map((metric) => ({ ...companyBySlug.get(metric.slug), slug: metric.slug, metrics: { revenueGrowth: metric.revenueGrowth } }))} metric="revenueGrowth" valueFormatter={(value) => `${Number(value).toFixed(1)}%`} />
              </div>
              <div className="master-panel master-table-wrap">
                <table className="master-table">
                  <thead><tr><th>Indicador</th>{compareMetrics.map((item) => <th key={item.slug}>{companyBySlug.get(item.slug)?.client?.name ?? item.slug}</th>)}</tr></thead>
                  <tbody>
                    {[
                      ['Faturamento bruto', 'grossRevenue', money],
                      ['Reembolsos realizados', 'refundedAmount', money],
                      ['Faturamento líquido', 'netRevenue', money],
                      ['Lucro operacional', 'profit', money],
                      ['Viagens com reservas', 'trips', String],
                      ['Viagens concluídas', 'completedTrips', String],
                      ['Viagens canceladas', 'cancelledTrips', String],
                      ['Clientes no período', 'customers', String],
                      ['Ticket médio pago', 'averageTicket', money],
                      ['Taxa de cancelamento', 'cancellationRate', (value) => value === null ? '—' : `${Number(value).toFixed(1)}%`],
                      ['Crescimento do faturamento', 'revenueGrowth', (value) => value === null ? '—' : `${Number(value).toFixed(1)}%`],
                    ].map(([label, key, format]) => <tr key={key}><th>{label}</th>{compareMetrics.map((item) => <td key={item.slug}>{item[key] === null ? '—' : format(item[key])}</td>)}</tr>)}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {section === 'users' && (
            <>
              <div className="master-intro"><div><h2>Usuários cadastrados</h2><p>Dados disponíveis no Supabase Auth e histórico de reservas.</p></div></div>
              <form className="master-panel master-filters" onSubmit={handleSearch}>
                <label>Buscar nome, e-mail ou telefone<input value={search} onChange={(event) => setSearch(event.target.value)} /></label>
                <label>Empresa<select value={companyFilter} onChange={(event) => setCompanyFilter(event.target.value)}><option value="">Todas</option>{companies.map((item) => <option key={item.slug} value={item.slug}>{companyName(item)}</option>)}</select></label>
                <label>Status<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">Todos</option><option value="active">Ativo</option><option value="suspended">Suspenso</option></select></label>
                <label>Cadastro a partir de<input type="date" value={createdFrom} onChange={(event) => setCreatedFrom(event.target.value)} /></label>
                <label>Cadastro até<input type="date" value={createdTo} onChange={(event) => setCreatedTo(event.target.value)} /></label>
                <button className="button button--primary" type="submit">Pesquisar</button>
              </form>
              <div className="master-panel master-table-wrap"><table className="master-table">
                <thead><tr><th>Nome</th><th>E-mail / telefone</th><th>Tipo</th><th>Empresa</th><th>Viagens</th><th>Cadastro</th><th>Última atividade</th><th>Status</th></tr></thead>
                <tbody>{users.map((user) => <tr key={user.id}><td><button className="master-table__link" type="button" onClick={() => handleUserSelect(user)}>{user.name || 'Ver perfil'}</button></td><td>{user.email ?? '—'}<small>{user.phone ?? ''}</small></td><td>{user.type}</td><td>{user.companyNames?.join(', ') || '—'}</td><td>{user.trips}</td><td>{dateTime(user.createdAt)}</td><td>{dateTime(user.lastActivityAt)}</td><td><span className={`master-status${user.status === 'active' ? ' is-active' : ' is-suspended'}`}>{user.status}</span></td></tr>)}
                  {!users.length && <tr><td colSpan="8">Nenhum usuário encontrado.</td></tr>}
                </tbody>
              </table></div>
              <ResultsPager page={page} total={listTotal} onPageChange={(nextPage) => loadSection('users', nextPage)} />
              {userDetail && <section className="master-panel master-detail"><div className="master-panel__heading"><h2>Perfil do usuário</h2><button className="master-text-button" type="button" onClick={() => setUserDetail(null)}>Fechar perfil</button></div><div className="master-detail__grid"><p><span>Nome</span><strong>{userDetail.user.name || '—'}</strong></p><p><span>E-mail</span><strong>{userDetail.user.email ?? '—'}</strong></p><p><span>Telefone</span><strong>{userDetail.user.phone ?? '—'}</strong></p><p><span>Cadastro</span><strong>{dateTime(userDetail.user.createdAt)}</strong></p><p><span>Última atividade</span><strong>{dateTime(userDetail.user.lastActivityAt)}</strong></p><p><span>Empresas relacionadas</span><strong>{userDetail.companies.map((slug) => companyBySlug.get(slug)?.client?.name ?? slug).join(', ') || '—'}</strong></p></div><h3>Histórico de viagens</h3><div className="master-table-wrap"><table className="master-table"><thead><tr><th>Reserva</th><th>Empresa</th><th>Rota</th><th>Data</th><th>Pagamento</th><th>Valor</th></tr></thead><tbody>{userDetail.bookings.map((item) => <tr key={item.id}><td>{item.id}</td><td>{companyBySlug.get(item.client_slug)?.client?.name ?? item.client_slug}</td><td>{item.route}</td><td>{item.travel_date} {item.departure}</td><td>{item.payment_status}</td><td>{money(item.payment_amount)}</td></tr>)}{!userDetail.bookings.length && <tr><td colSpan="6">Nenhuma viagem associada.</td></tr>}</tbody></table></div><h3>Cancelamentos do usuário</h3><ul className="master-activity-list">{userDetail.cancellations.map((item) => <li key={item.id}><strong>{item.status}</strong><span>{dateTime(item.completed_at ?? item.created_at)} · {money(item.actual_refund_amount)}</span></li>)}</ul></section>}
            </>
          )}

          {section === 'trips' && (
            <>
              <div className="master-intro"><div><h2>Viagens e reservas</h2><p>O schema registra reservas; cada linha corresponde a uma reserva e inclui a saída vinculada.</p></div></div>
              <form className="master-panel master-filters" onSubmit={handleSearch}>
                <label>Buscar passageiro, empresa, rota ou ID<input value={search} onChange={(event) => setSearch(event.target.value)} /></label>
                <label>Empresa<select value={companyFilter} onChange={(event) => setCompanyFilter(event.target.value)}><option value="">Todas</option>{companies.map((item) => <option key={item.slug} value={item.slug}>{companyName(item)}</option>)}</select></label>
                <label>Status<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">Todos</option><option value="scheduled">Futura/agendada</option><option value="past">Data passada</option><option value="cancelled">Cancelada</option><option value="paid">Paga</option><option value="pending">Pendente</option></select></label>
                <label>Viagem a partir de<input type="date" value={tripStartDate} onChange={(event) => setTripStartDate(event.target.value)} /></label>
                <label>Viagem até<input type="date" value={tripEndDate} onChange={(event) => setTripEndDate(event.target.value)} /></label>
                <button className="button button--primary" type="submit">Pesquisar</button>
              </form>
              <div className="master-panel master-table-wrap"><table className="master-table">
                <thead><tr><th>ID da reserva</th><th>Passageiro</th><th>Empresa</th><th>Origem / destino</th><th>Data / hora</th><th>Valor</th><th>Pagamento</th><th>Status da saída</th></tr></thead>
                <tbody>{trips.map((trip) => <tr key={trip.id} onClick={() => handleTripSelect(trip)} className="master-table__clickable"><td>{trip.id}</td><td>{trip.customer_name}<small>{trip.customer_email}</small></td><td>{trip.companyName}</td><td>{trip.route}</td><td>{trip.travel_date}<small>{trip.departure}</small></td><td>{money(trip.payment_amount)}</td><td>{trip.payment_status}<small>{trip.payment_method ?? '—'}</small></td><td>{trip.tripStatus === 'past' ? 'Data passada · conclusão não registrada' : trip.tripStatus === 'scheduled' ? 'Futura/agendada' : 'Cancelada'}</td></tr>)}
                  {!trips.length && <tr><td colSpan="8">Nenhuma viagem ou reserva encontrada.</td></tr>}
                </tbody>
              </table></div>
              <ResultsPager page={page} total={listTotal} onPageChange={(nextPage) => loadSection('trips', nextPage)} />
              {tripDetail && <section className="master-panel master-detail"><div className="master-panel__heading"><h2>Detalhes da viagem</h2><button className="master-text-button" type="button" onClick={() => setTripDetail(null)}>Fechar detalhes</button></div><div className="master-table-wrap"><table className="master-table"><thead><tr><th>Reserva</th><th>Passageiro</th><th>Data</th><th>Valor</th><th>Pagamento</th></tr></thead><tbody>{tripDetail.reservations.map((item) => <tr key={item.id}><td>{item.id}</td><td>{item.customer_name}<small>{item.customer_email}</small></td><td>{item.travel_date} {item.departure}</td><td>{money(item.payment_amount)}</td><td>{item.payment_status}</td></tr>)}</tbody></table></div><h3>Histórico de cancelamentos</h3><ul className="master-activity-list">{tripDetail.cancellationHistory.map((item) => <li key={item.id}><strong>{item.status}</strong><span>{dateTime(item.created_at)} · reembolso {money(item.actual_refund_amount)}</span></li>)}{tripDetail.tripCancellation && <li><strong>Saída cancelada</strong><span>{dateTime(tripDetail.tripCancellation.cancelled_at)}</span></li>}</ul></section>}
            </>
          )}

          {section === 'cancellations' && (
            <>
              <div className="master-intro"><div><h2>Cancelamentos e reembolsos</h2><p>Valores de reembolso exibidos conforme confirmação registrada no banco.</p></div></div>
              <form className="master-panel master-filters" onSubmit={handleSearch}>
                <label>Buscar ID, cliente, empresa ou rota<input value={search} onChange={(event) => setSearch(event.target.value)} /></label>
                <label>Empresa<select value={companyFilter} onChange={(event) => setCompanyFilter(event.target.value)}><option value="">Todas</option>{companies.map((item) => <option key={item.slug} value={item.slug}>{companyName(item)}</option>)}</select></label>
                <button className="button button--primary" type="submit">Pesquisar</button>
              </form>
              <div className="master-panel master-table-wrap"><table className="master-table"><thead><tr><th>Tipo</th><th>Solicitação</th><th>Passageiro</th><th>Empresa</th><th>Viagem</th><th>Status</th><th>Valor estimado</th><th>Reembolso real</th><th>Data</th></tr></thead><tbody>
                {cancellations.map((item) => <tr key={`${item.type}-${item.id}`}><td>{item.type === 'trip' ? 'Saída' : 'Reserva'}</td><td>{item.id}</td><td>{item.customerName ?? '—'}<small>{item.customerEmail ?? ''}</small></td><td>{item.companyName}</td><td>{item.route ?? '—'}<small>{item.travelDate ?? ''}</small></td><td>{item.status}</td><td>{money(item.refund_amount)}</td><td>{money(item.actual_refund_amount)}</td><td>{dateTime(item.completed_at ?? item.created_at)}</td></tr>)}
                {!cancellations.length && <tr><td colSpan="9">Nenhum cancelamento encontrado.</td></tr>}
              </tbody></table></div>
              <ResultsPager page={page} total={listTotal} onPageChange={(nextPage) => loadSection('cancellations', nextPage)} />
            </>
          )}

          {section === 'audit' && (
            <>
              <div className="master-intro"><div><h2>Auditoria administrativa</h2><p>Ações MASTER registradas pelo backend; alterações operacionais de gerentes não são incluídas.</p></div></div>
              <div className="master-panel master-table-wrap"><table className="master-table"><thead><tr><th>Data</th><th>Ação</th><th>Tipo</th><th>Registro</th><th>Responsável</th><th>Detalhes</th></tr></thead><tbody>
                {audit.map((item) => <tr key={item.id}><td>{dateTime(item.created_at)}</td><td>{item.action}</td><td>{item.target_type}</td><td>{item.target_id ?? '—'}</td><td>{item.actor_user_id}</td><td>{JSON.stringify(item.details)}</td></tr>)}
                {!audit.length && <tr><td colSpan="6">Nenhuma ação administrativa registrada.</td></tr>}
              </tbody></table></div>
            </>
          )}

          {section === 'settings' && (
            <section className="master-panel master-settings">
              <h2>Segurança e configuração</h2>
              <p>O acesso é autorizado no backend por correspondência exata com <code>MASTER_ADMIN_EMAIL</code>; nenhuma função administrativa depende de permissões enviadas pelo navegador.</p>
              <p>Para exigir autenticação em dois fatores TOTP, ative MFA para a conta no Supabase Auth e configure <code>MASTER_ADMIN_REQUIRE_MFA=true</code> como secret das Edge Functions.</p>
              <p>Limites de tentativa e proteção de senha são aplicados pelo Supabase Auth. A recuperação usa o fluxo de e-mail do Supabase.</p>
              <div className="master-settings__info"><strong>Este painel não publica alterações.</strong><span>As migrações e a Edge Function MASTER precisam ser implantadas no projeto Supabase antes do primeiro acesso.</span></div>
            </section>
          )}
        </section>
      </main>
    </div>
  );
}

export default MasterAdminPage;
