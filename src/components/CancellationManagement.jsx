import { useEffect, useState } from 'react';
import ManagementError from './ManagementError';
import SectionHeading from './SectionHeading';
import {
  confirmManagerCancellationRefund,
  getManagerCancellationPolicy,
  getManagerCancellationRequests,
  saveManagerCancellationPolicy,
} from '../data/cancellationStorage';
import {
  formatCancellationPolicy,
  getCancellationStatusLabel,
} from '../data/cancellationRules';
import { formatCountLabel } from '../data/countLabel';

function formatCurrency(value) {
  if (value === null || value === undefined) return 'Valor a analisar';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

function formatTravelDate(date) {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
}

function CancellationManagement({ clientSlug }) {
  const [policy, setPolicy] = useState({
    refundPercentage: '0',
    minimumDays: '0',
    minimumHours: '0',
    configured: false,
  });
  const [loadingPolicy, setLoadingPolicy] = useState(true);
  const [policyError, setPolicyError] = useState('');
  const [policyMessage, setPolicyMessage] = useState('');
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [requests, setRequests] = useState([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [requestsError, setRequestsError] = useState('');
  const [amountDrafts, setAmountDrafts] = useState({});
  const [savingRequestId, setSavingRequestId] = useState('');

  const refreshRequests = async (isActive = () => true) => {
    if (!isActive()) return;
    setLoadingRequests(true);
    try {
      const items = await getManagerCancellationRequests(clientSlug);
      if (!isActive()) return;
      setRequests(items);
      setRequestsError('');
      setAmountDrafts((current) => {
        const next = { ...current };
        items.forEach((item) => {
          if (next[item.id] === undefined) {
            next[item.id] = item.actualRefundAmount === null
              ? item.refundAmount === null
                ? ''
                : String(item.refundAmount)
              : String(item.actualRefundAmount);
          }
        });
        return next;
      });
    } catch (error) {
      if (isActive()) setRequestsError(error.message);
    } finally {
      if (isActive()) setLoadingRequests(false);
    }
  };

  useEffect(() => {
    let active = true;
    getManagerCancellationPolicy(clientSlug)
      .then((result) => {
        if (!active) return;
        setPolicy({
          refundPercentage: String(result.refundPercentage),
          minimumDays: String(result.minimumDays),
          minimumHours: String(result.minimumHours),
          configured: result.configured,
        });
        setPolicyError('');
      })
      .catch((error) => {
        if (active) setPolicyError(error.message);
      })
      .finally(() => {
        if (active) setLoadingPolicy(false);
      });

    refreshRequests(() => active);
    return () => {
      active = false;
    };
  }, [clientSlug]);

  const handleSavePolicy = async (event) => {
    event.preventDefault();
    setPolicyError('');
    setPolicyMessage('');
    const refundPercentage = Number(policy.refundPercentage);
    const minimumDays = Number(policy.minimumDays);
    const minimumHours = Number(policy.minimumHours);
    if (
      !Number.isFinite(refundPercentage)
      || refundPercentage < 0
      || refundPercentage > 100
      || !Number.isInteger(minimumDays)
      || minimumDays < 0
      || minimumDays > 3650
      || !Number.isInteger(minimumHours)
      || minimumHours < 0
      || minimumHours > 23
    ) {
      setPolicyError('Informe um percentual entre 0% e 100% e um prazo válido.');
      return;
    }

    setSavingPolicy(true);
    try {
      const saved = await saveManagerCancellationPolicy(clientSlug, {
        refundPercentage,
        minimumDays,
        minimumHours,
      });
      setPolicy({
        refundPercentage: String(saved.refundPercentage),
        minimumDays: String(saved.minimumDays),
        minimumHours: String(saved.minimumHours),
        configured: true,
      });
      setPolicyMessage('Política salva. Ela será aplicada somente às novas reservas.');
    } catch (error) {
      setPolicyError(error.message);
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleConfirmRefund = async (request) => {
    const draft = amountDrafts[request.id];
    const actualAmount = Number(draft);
    if (
      typeof draft !== 'string'
      || draft.trim() === ''
      || !Number.isFinite(actualAmount)
      || actualAmount < 0
      || actualAmount > 100000
      || Math.round(actualAmount * 100) / 100 !== actualAmount
    ) {
      setRequestsError('Informe o valor efetivamente devolvido, entre R$ 0,00 e R$ 100.000,00, com até duas casas decimais.');
      return;
    }

    setRequestsError('');
    setSavingRequestId(request.id);
    try {
      await confirmManagerCancellationRefund(clientSlug, request.id, actualAmount);
      await refreshRequests();
    } catch (error) {
      setRequestsError(error.message);
    } finally {
      setSavingRequestId('');
    }
  };

  const refundPercentage = Number(policy.refundPercentage);
  const minimumDays = Number(policy.minimumDays);
  const minimumHours = Number(policy.minimumHours);
  const policyValuesValid = Number.isFinite(refundPercentage)
    && refundPercentage >= 0
    && refundPercentage <= 100
    && Number.isInteger(minimumDays)
    && minimumDays >= 0
    && minimumDays <= 3650
    && Number.isInteger(minimumHours)
    && minimumHours >= 0
    && minimumHours <= 23;
  const policySummary = !loadingPolicy && !policyError && policyValuesValid
    ? formatCancellationPolicy({ refundPercentage, minimumDays, minimumHours })
    : '';

  return (
    <div className="cancellation-management">
      <section className="cancellation-management__section">
        <SectionHeading
          as="h3"
          label="Regra atual de cancelamento"
          info="A regra atual é usada para calcular o reembolso de todas as reservas, inclusive as já realizadas. Sem regra configurada, o reembolso é R$ 0,00."
        >
          Regra atual de cancelamento
        </SectionHeading>
        {loadingPolicy ? (
          <p className="management-empty" role="status">Carregando política...</p>
        ) : (
          <form className="cancellation-management__form" onSubmit={handleSavePolicy}>
            <label>
              Percentual de reembolso
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={policy.refundPercentage}
                disabled={savingPolicy}
                onChange={(event) => {
                  setPolicy((current) => ({ ...current, refundPercentage: event.target.value }));
                  setPolicyError('');
                  setPolicyMessage('');
                }}
                required
              />
            </label>
            <div className="cancellation-management__time-fields">
              <label>
                Dias
                <input
                  type="number"
                  min="0"
                  max="3650"
                  step="1"
                  value={policy.minimumDays}
                  disabled={savingPolicy}
                  onChange={(event) => {
                    setPolicy((current) => ({ ...current, minimumDays: event.target.value }));
                    setPolicyError('');
                    setPolicyMessage('');
                  }}
                  required
                />
              </label>
              <label>
                Horas
                <input
                  type="number"
                  min="0"
                  max="23"
                  step="1"
                  value={policy.minimumHours}
                  disabled={savingPolicy}
                  onChange={(event) => {
                    setPolicy((current) => ({ ...current, minimumHours: event.target.value }));
                    setPolicyError('');
                    setPolicyMessage('');
                  }}
                  required
                />
              </label>
            </div>
            {policySummary && (
              <SectionHeading
                as="h3"
                label="Resumo da regra configurada"
                info={policySummary}
              >
                Resumo da regra
              </SectionHeading>
            )}
            {policyError && <ManagementError message={policyError} />}
            {policyMessage && <p className="management-success" role="status">{policyMessage}</p>}
            <div className="dialog-actions">
              <button className="button button--primary" type="submit" disabled={savingPolicy}>
                {savingPolicy ? 'Salvando...' : 'Salvar política'}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="cancellation-management__section">
        <div className="cancellation-management__queue-header">
          <SectionHeading
            as="h3"
            label="Devoluções que precisam de ação"
            info="Confirme somente o valor que foi efetivamente devolvido fora do Mercado Pago ou após revisar uma solicitação sinalizada."
          >
            Devoluções que precisam de ação
          </SectionHeading>
          <button
            className="button button--secondary"
            type="button"
            disabled={loadingRequests}
            onClick={() => refreshRequests()}
          >
            Atualizar
          </button>
        </div>
        {requestsError && <ManagementError message={requestsError} />}
        {loadingRequests ? (
          <p className="management-empty" role="status">Carregando solicitações...</p>
        ) : requests.length === 0 ? (
          <p className="management-empty">Nenhuma devolução aguarda ação.</p>
        ) : (
          <div className="cancellation-management__requests">
            {requests.map((request) => (
              <article className="cancellation-management__request" key={request.id}>
                <strong>{request.customerName || 'Passageiro'}</strong>
                <span>{request.route} · {formatTravelDate(request.travelDate)} · {request.departure}</span>
                <span>
                  {formatCountLabel(request.passengerCount, 'passagem', 'passagens')}
                  {request.seatNumbers?.length
                    ? ` · lugares ${request.seatNumbers.join(', ')}`
                    : ''}
                </span>
                {request.source === 'manager_trip' && (
                  <span>Cancelamento da viagem pela empresa</span>
                )}
                <span>Reembolso esperado: {formatCurrency(request.refundAmount)}</span>
                {request.failureReason && (
                  <ManagementError message={request.failureReason} />
                )}
                <label>
                  Valor efetivamente devolvido
                  <input
                    type="number"
                    min="0"
                    max="100000"
                    step="0.01"
                    value={amountDrafts[request.id] ?? ''}
                    disabled={savingRequestId === request.id}
                    onChange={(event) => {
                      setAmountDrafts((current) => ({
                        ...current,
                        [request.id]: event.target.value,
                      }));
                      setRequestsError('');
                    }}
                    required
                  />
                </label>
                <div className="dialog-actions">
                  <button
                    className="button button--primary"
                    type="button"
                    disabled={savingRequestId === request.id}
                    onClick={() => handleConfirmRefund(request)}
                  >
                    {savingRequestId === request.id ? 'Confirmando...' : 'Confirmar devolução'}
                  </button>
                </div>
                <small>{getCancellationStatusLabel(request.status)}</small>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default CancellationManagement;
