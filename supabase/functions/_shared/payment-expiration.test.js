import assert from "node:assert/strict";
import test from "node:test";
import { getPaymentExpiration, isPaymentExpired } from "./payment-expiration.js";

test("Pix payment expires after fifteen minutes", () => {
  assert.equal(
    getPaymentExpiration("pix", Date.parse("2026-12-13T23:00:00.000Z")),
    "2026-12-13T23:15:00.000Z",
  );
});

test("credit card payment keeps its fifteen-minute expiration", () => {
  assert.equal(
    getPaymentExpiration("credit_card", Date.parse("2026-12-13T23:00:00.000Z")),
    "2026-12-13T23:15:00.000Z",
  );
});

test("payment expiration becomes due at the exact deadline", () => {
  const deadline = "2026-12-13T23:15:00.000Z";
  assert.equal(isPaymentExpired(deadline, Date.parse(deadline)), true);
  assert.equal(isPaymentExpired(deadline, Date.parse("2026-12-13T23:14:59.999Z")), false);
  assert.equal(isPaymentExpired("invalid", Date.parse("2026-12-13T23:30:00.000Z")), false);
});
