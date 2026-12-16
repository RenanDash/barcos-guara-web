import assert from "node:assert/strict";
import test from "node:test";
import {
  estimateMercadoPagoFeeAmount,
  getMercadoPagoCollectorFeeAmount,
} from "./mercadoPagoFee.ts";

test("sums Mercado Pago fees paid by the collector", () => {
  assert.equal(getMercadoPagoCollectorFeeAmount([
    { type: "mercadopago_fee", amount: 1.25, fee_payer: "collector" },
    { type: "mercadopago_fee", amount: 0.8, fee_payer: "collector" },
    { type: "application_fee", amount: 4, fee_payer: "collector" },
    { type: "mercadopago_fee", amount: 3, fee_payer: "payer" },
  ]), 2.05);
});

test("returns null when the payment has no collector Mercado Pago fee", () => {
  assert.equal(getMercadoPagoCollectorFeeAmount(null), null);
});

test("rejects invalid Mercado Pago fee amounts", () => {
  assert.throws(
    () => getMercadoPagoCollectorFeeAmount([
      { type: "mercadopago_fee", amount: -1, fee_payer: "collector" },
    ]),
    /invalid fee data/i,
  );
});

test("estimates fees only for supported Pix and credit payments", () => {
  assert.equal(estimateMercadoPagoFeeAmount("pix", "pix", 100), 0.99);
  assert.equal(estimateMercadoPagoFeeAmount("credit_card", "credit_card", 100), 4.98);
  assert.equal(estimateMercadoPagoFeeAmount("credit_card", "debit_card", 100), null);
  assert.equal(estimateMercadoPagoFeeAmount("pix", "pix", Number.NaN), null);
});
