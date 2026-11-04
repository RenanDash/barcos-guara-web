import { redirectResponse, requiredEnv } from "../_shared/http.ts";
import { createAdminClient } from "../_shared/supabase.ts";
import type { MercadoPagoToken } from "../_shared/mercadopago.ts";

function redirectToApp(result: "connected" | "error"): Response {
  const url = new URL("/gerenciamento", requiredEnv("APP_BASE_URL"));
  url.searchParams.set("mercadopago", result);
  return redirectResponse(url);
}

Deno.serve(async (request) => {
  if (request.method !== "GET") return new Response("Method not allowed.", { status: 405 });

  try {
    const url = new URL(request.url);
    const state = url.searchParams.get("state");
    const code = url.searchParams.get("code");
    if (!state || !code || url.searchParams.has("error")) return redirectToApp("error");

    const admin = createAdminClient();
    const { data: oauthState, error: stateError } = await admin
      .from("mercadopago_oauth_states")
      .select("state, client_slug, code_verifier, expires_at")
      .eq("state", state)
      .maybeSingle();
    if (stateError || !oauthState) return redirectToApp("error");

    const { error: deleteError } = await admin
      .from("mercadopago_oauth_states")
      .delete()
      .eq("state", state);
    if (deleteError || new Date(oauthState.expires_at).getTime() <= Date.now()) {
      return redirectToApp("error");
    }

    const redirectUri = requiredEnv("MP_REDIRECT_URI");
    const tokenResponse = await fetch("https://api.mercadopago.com/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: requiredEnv("MP_CLIENT_ID"),
        client_secret: requiredEnv("MP_CLIENT_SECRET"),
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        code_verifier: oauthState.code_verifier,
      }),
    });

    if (!tokenResponse.ok) return redirectToApp("error");
    const tokens = await tokenResponse.json() as MercadoPagoToken;
    const { error: saveError } = await admin
      .from("mercadopago_connections")
      .upsert({
        client_slug: oauthState.client_slug,
        mp_user_id: String(tokens.user_id),
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        token_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: "client_slug" });
    if (saveError) return redirectToApp("error");

    return redirectToApp("connected");
  } catch {
    return redirectToApp("error");
  }
});
