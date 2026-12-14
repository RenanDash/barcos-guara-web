import assert from "node:assert/strict";
import test from "node:test";
import { getPaymentExpiration } from "./payment-expiration.js";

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
