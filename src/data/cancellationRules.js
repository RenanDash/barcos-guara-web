export function formatCancellationPolicy(policy) {
  const refundPercentage = Number(policy?.refundPercentage);
  const minimumDays = Number(policy?.minimumDays);
  const minimumHours = Number(policy?.minimumHours);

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
    throw new Error('A política de cancelamento retornada é inválida.');
  }

  if (refundPercentage === 0) {
    if (policy.configured === true) {
      return 'Você pode cancelar até o horário do embarque. A regra vigente não prevê reembolso.';
    }
    return 'Você pode cancelar até o horário do embarque. O reembolso padrão é R$ 0,00.';
  }

  const leadTime = [
    minimumDays > 0 ? `${minimumDays} dia${minimumDays === 1 ? '' : 's'}` : '',
    minimumHours > 0 ? `${minimumHours} hora${minimumHours === 1 ? '' : 's'}` : '',
  ].filter(Boolean).join(' e ');
  const refundRule = leadTime
    ? `Reembolso de ${refundPercentage}% para cancelamentos feitos com pelo menos ${leadTime} de antecedência`
    : `Reembolso de ${refundPercentage}% para cancelamentos feitos até o embarque`;

  return `Você pode cancelar até o horário do embarque. ${refundRule}; depois desse prazo, sem reembolso.`;
}

export function formatCancellationPolicyNotice(policy) {
  const formattedPolicy = formatCancellationPolicy(policy);
  if (policy.configured === false) {
    return `O gerente não configurou regras próprias. Aplica-se a regra padrão: ${formattedPolicy}`;
  }
  return formattedPolicy;
}

export function getCancellationStatusLabel(status) {
  const labels = {
    refund_pending: 'Reembolso em processamento',
    manual_refund_pending: 'Aguardando devolução pelo gerente',
    review_required: 'Em análise pelo gerente',
    refunded_partial: 'Cancelamento confirmado · reembolso parcial',
    refunded_full: 'Cancelamento confirmado · reembolso total',
    cancelled_no_refund: 'Cancelamento confirmado · sem reembolso',
    refund_failed: 'Reembolso não confirmado',
  };
  return labels[status] ?? 'Status de cancelamento desconhecido';
}
