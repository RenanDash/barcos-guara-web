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

