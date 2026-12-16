export interface MercadoPagoFeeDetail {
  type: string;
  amount: number;
  fee_payer?: string;
}

export function getMercadoPagoCollectorFeeAmount(
  feeDetails?: MercadoPagoFeeDetail[] | null,
): number | null {
  const fees = feeDetails?.filter((fee) => (
    fee.type === "mercadopago_fee" && fee.fee_payer === "collector"
  )) ?? [];
  if (!fees.length) return null;

  const total = fees.reduce((sum, fee) => {
    if (!Number.isFinite(fee.amount) || fee.amount < 0) {
      throw new Error("Mercado Pago returned invalid fee data.");
    }
    return sum + fee.amount;
  }, 0);
  return Math.round(total * 100) / 100;
}

export function estimateMercadoPagoFeeAmount(
  paymentMethod: string,
  paymentType: string | null | undefined,
  paymentAmount: number,
): number | null {
  const rateBasisPoints = paymentMethod === "pix" && paymentType === "pix"
    ? 99
    : paymentMethod === "credit_card" && paymentType === "credit_card"
      ? 498
      : null;
  const paymentCents = Math.round(paymentAmount * 100);
  if (
    rateBasisPoints === null
    || !Number.isSafeInteger(paymentCents)
    || paymentCents < 0
  ) {
    return null;
  }

  const feeCents = Math.round((paymentCents * rateBasisPoints) / 10_000);
  return Number.isSafeInteger(feeCents) ? feeCents / 100 : null;
}
