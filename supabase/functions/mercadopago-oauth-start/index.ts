import { handleOptions, jsonResponse, requiredEnv } from "../_shared/http.ts";
import { requireManager } from "../_shared/supabase.ts";

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

Deno.serve(async (request) => {
  const options = handleOptions(request);
  if (options) return options;
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const { user, clientSlug, admin } = await requireManager(request);
    const stateBytes = crypto.getRandomValues(new Uint8Array(32));
    const verifierBytes = crypto.getRandomValues(new Uint8Array(32));
    const state = base64Url(stateBytes);
    const codeVerifier = base64Url(verifierBytes);
    const challengeDigest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(codeVerifier),
    );
    const codeChallenge = base64Url(new Uint8Array(challengeDigest));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    const { error: cleanupError } = await admin
      .from("mercadopago_oauth_states")
      .delete()
      .lt("expires_at", new Date().toISOString());
    if (cleanupError) throw new Error("Could not prepare Mercado Pago authorization.");

    const { error: saveError } = await admin
      .from("mercadopago_oauth_states")
      .insert({
        state,
        client_slug: clientSlug,
        user_id: user.id,
        code_verifier: codeVerifier,
        expires_at: expiresAt,
      });
    if (saveError) throw new Error("Could not save Mercado Pago authorization state.");

    const authorizationUrl = new URL("https://auth.mercadopago.com/authorization");
    authorizationUrl.search = new URLSearchParams({
      client_id: requiredEnv("MP_CLIENT_ID"),
      response_type: "code",
      platform_id: "mp",
      state,
      redirect_uri: requiredEnv("MP_REDIRECT_URI"),
      scope: "offline_access",
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    }).toString();

    return jsonResponse({ authorizationUrl: authorizationUrl.toString() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not start authorization.";
    const status = message === "AUTH_REQUIRED" ? 401 : 400;
    return jsonResponse({ error: message }, status);
  }
});
