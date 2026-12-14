import assert from "node:assert/strict";
import test from "node:test";
import { getCheckoutBackUrls } from "./checkout-return-url.js";

test("builds checkout return URLs for the test and production sites only", () => {
  assert.deepEqual(
    getCheckoutBackUrls("https://taxi-nautico-teste.web.app", "renanzinho"),
    {
      success: "https://taxi-nautico-teste.web.app/renanzinho?payment_return=1&checkout_result=success",
      pending: "https://taxi-nautico-teste.web.app/renanzinho?payment_return=1&checkout_result=pending",
      failure: "https://taxi-nautico-teste.web.app/renanzinho?payment_return=1&checkout_result=failure",
    },
  );
  assert.deepEqual(
    getCheckoutBackUrls("https://taxinautico.com.br", "renanzinho"),
    {
      success: "https://taxinautico.com.br/renanzinho?payment_return=1&checkout_result=success",
      pending: "https://taxinautico.com.br/renanzinho?payment_return=1&checkout_result=pending",
      failure: "https://taxinautico.com.br/renanzinho?payment_return=1&checkout_result=failure",
    },
  );
});

test("rejects unknown origins, including the old Amplify host and origin paths", () => {
  assert.equal(getCheckoutBackUrls("https://main.d1abc2def3.amplifyapp.com", "renanzinho"), null);
  assert.equal(getCheckoutBackUrls("https://taxi-nautico-teste.web.app/path", "renanzinho"), null);
  assert.equal(getCheckoutBackUrls(null, "renanzinho"), null);
});
