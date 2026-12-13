import { useEffect, useState } from 'react';
import ManagementError from './ManagementError';
import { formatCurrencyValue } from '../data/inputMasks';
import {
  getManagerPromotions,
  saveManagerPromotion,
} from '../data/promotionStorage';
import {
  isValidPromotionCode,
  normalizePromotionCode,
} from '../data/promotionRules';

function createEmptyPromotion() {
  return {
    id: null,
    code: '',
    discountType: 'percentage',
    discountValue: '',
    validityDays: '',
    maxUses: '',
    isActive: true,
  };
}

function promotionToDraft(promotion) {
  return {
    id: promotion.id,
    code: promotion.code,
    discountType: promotion.discountType,
    discountValue: String(promotion.discountValue),
    validityDays: promotion.validityDays === null ? '' : String(promotion.validityDays),
    maxUses: promotion.maxUses === null ? '' : String(promotion.maxUses),
    isActive: promotion.isActive,
  };
}

function formatPromotionDiscount(promotion) {
  return promotion.discountType === 'percentage'
    ? `${promotion.discountValue}% de desconto`
    : `${formatCurrencyValue(promotion.discountValue)} de desconto`;
}

function formatPromotionExpiry(value) {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(value));
}

function PromotionManagement({ clientSlug }) {
  const [promotions, setPromotions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [draft, setDraft] = useState(createEmptyPromotion);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    getManagerPromotions(clientSlug)
      .then((items) => {
        if (active) {
          setPromotions(items);
          setLoadError('');
        }
      })
      .catch((loadFailure) => {
        if (active) setLoadError(loadFailure.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [clientSlug]);

  const updateDraft = (field, value) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setError('');
    setMessage('');
  };

  const persistPromotion = async (promotion) => {
    const saved = await saveManagerPromotion(clientSlug, promotion);
    setPromotions((current) => {
      const previous = current.find((item) => item.id === saved.id);
      const next = { ...saved, usedCount: previous?.usedCount ?? 0 };
      return previous
        ? current.map((item) => (item.id === saved.id ? next : item))
        : [next, ...current];
    });
    return saved;
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');

    const code = normalizePromotionCode(draft.code);
    const discountValue = Number(draft.discountValue);
    const validityDays = draft.validityDays.trim() ? Number(draft.validityDays) : null;
    const maxUses = draft.maxUses.trim() ? Number(draft.maxUses) : null;

    if (!isValidPromotionCode(code)) {
      setError('O código deve ter 4 letras seguidas de 2 números, como AMOR26.');
      return;
    }
    if (
      !Number.isFinite(discountValue)
      || discountValue <= 0
      || (draft.discountType === 'percentage' && discountValue > 100)
      || (draft.discountType === 'fixed' && discountValue > 100000)
    ) {
      setError('Informe um desconto válido para o tipo escolhido.');
      return;
    }
    if (
      (validityDays !== null && (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > 3650))
      || (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1000000))
    ) {
      setError('Validade e limite devem ser números inteiros dentro dos intervalos indicados.');
      return;
    }

    setSaving(true);
    try {
      const saved = await persistPromotion({
        ...draft,
        code,
        discountValue,
        validityDays,
        maxUses,
      });
      setDraft(promotionToDraft(saved));
      setMessage(`Promoção ${saved.code} salva.`);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (promotion) => {
    setError('');
    setMessage('');
    setSaving(true);
    try {
      const saved = await persistPromotion({
        ...promotion,
        isActive: !promotion.isActive,
      });
      setMessage(
        saved.isActive
          ? `Promoção ${saved.code} ativada.`
          : `Promoção ${saved.code} desativada.`,
      );
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="promotion-management">
      {loadError && (
        <ManagementError message={`Não foi possível carregar as promoções: ${loadError}`} />
      )}
      {loading ? (
        <p className="management-empty" role="status">Carregando promoções...</p>
      ) : (
        <section className="promotion-management__list" aria-label="Promoções cadastradas">
          <div className="promotion-management__list-header">
            <h3>Promoções cadastradas</h3>
            <button
              className="button button--secondary"
              type="button"
              disabled={saving}
              onClick={() => {
                setDraft(createEmptyPromotion());
                setError('');
                setMessage('');
              }}
            >
              Nova promoção
            </button>
          </div>
          {promotions.length ? promotions.map((promotion) => {
            const expired = promotion.expiresAt
              && new Date(promotion.expiresAt).getTime() <= Date.now();
            const limitReached = promotion.maxUses !== null
              && promotion.usedCount >= promotion.maxUses;
            const status = !promotion.isActive
              ? 'Inativa'
              : expired
                ? 'Expirada'
                : limitReached
                  ? 'Limite atingido'
                  : 'Ativa';

            return (
              <article className="promotion-management__item" key={promotion.id}>
                <div className="promotion-management__item-copy">
                  <strong>{promotion.code}</strong>
                  <span>{formatPromotionDiscount(promotion)}</span>
                  <small>
                    {promotion.expiresAt
                      ? `Expira em ${formatPromotionExpiry(promotion.expiresAt)}`
                      : 'Sem prazo de validade'}
                    {promotion.maxUses !== null
                      && ` · ${promotion.usedCount} de ${promotion.maxUses} usos`}
                  </small>
                  <small className={`promotion-management__status${status === 'Ativa' ? ' promotion-management__status--active' : ''}`}>
                    {status}
                  </small>
                </div>
                <div className="promotion-management__item-actions">
                  <button
                    className="button button--secondary"
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setDraft(promotionToDraft(promotion));
                      setError('');
                      setMessage('');
                    }}
                  >
                    Editar
                  </button>
                  <button
                    className="button button--secondary"
                    type="button"
                    disabled={saving}
                    onClick={() => handleToggle(promotion)}
                  >
                    {promotion.isActive ? 'Desativar' : 'Ativar'}
                  </button>
                </div>
              </article>
            );
          }) : (
            <p className="management-empty">Nenhuma promoção cadastrada.</p>
          )}
        </section>
      )}

      <form className="promotion-management__form" onSubmit={handleSave}>
        <h3>{draft.id ? `Editar ${draft.code}` : 'Nova promoção'}</h3>
        <label>
          Código promocional
          <input
            type="text"
            value={draft.code}
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={6}
            pattern="[A-Za-z]{4}[0-9]{2}"
            placeholder="AMOR26"
            disabled={saving}
            onChange={(event) => updateDraft('code', event.target.value)}
            required
          />
          <small>Escolha 4 letras seguidas de 2 números.</small>
        </label>
        <div className="promotion-management__form-row">
          <label>
            Tipo de desconto
            <select
              value={draft.discountType}
              disabled={saving}
              onChange={(event) => updateDraft('discountType', event.target.value)}
            >
              <option value="percentage">Percentual</option>
              <option value="fixed">Valor fixo em reais</option>
            </select>
          </label>
          <label>
            Desconto
            <input
              type="number"
              min="0.01"
              max={draft.discountType === 'percentage' ? '100' : '100000'}
              step="0.01"
              value={draft.discountValue}
              disabled={saving}
              onChange={(event) => updateDraft('discountValue', event.target.value)}
              required
            />
          </label>
        </div>
        <div className="promotion-management__form-row">
          <label>
            Validade em dias
            <input
              type="number"
              min="1"
              max="3650"
              step="1"
              value={draft.validityDays}
              disabled={saving}
              onChange={(event) => updateDraft('validityDays', event.target.value)}
              placeholder="Sem limite"
            />
          </label>
          <label>
            Limite de usos
            <input
              type="number"
              min="1"
              max="1000000"
              step="1"
              value={draft.maxUses}
              disabled={saving}
              onChange={(event) => updateDraft('maxUses', event.target.value)}
              placeholder="Sem limite"
            />
          </label>
        </div>
        <label className="promotion-management__active">
          <input
            type="checkbox"
            checked={draft.isActive}
            disabled={saving}
            onChange={(event) => updateDraft('isActive', event.target.checked)}
          />
          Promoção ativa
        </label>
        <p className="promotion-management__hint">
          Validade e limite de usos são opcionais. A validade começa quando a promoção é criada; alterar o número de dias reinicia a contagem. Se informar os dois limites, a promoção encerra quando qualquer um for atingido. O limite de usos considera pagamentos confirmados e pagamentos pendentes ainda válidos.
        </p>
        <div className="dialog-actions">
          <button className="button button--primary" type="submit" disabled={saving}>
            {saving ? 'Salvando...' : draft.id ? 'Salvar promoção' : 'Criar promoção'}
          </button>
        </div>
        {error && <ManagementError message={error} />}
        {message && <p className="management-success" role="status">{message}</p>}
      </form>
    </div>
  );
}

export default PromotionManagement;
