import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requiredEnv } from "./http.ts";

export interface MercadoPagoToken {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user_id: number | string;
}

export async function getMercadoPagoAccessToken(
  admin: SupabaseClient,
  clientSlug: string,
): Promise<{ accessToken: string; mpUserId: string }> {
  const { data: connection, error } = await admin
    .from("mercadopago_connections")
    .select("mp_user_id, access_token, refresh_token, token_expires_at")
    .eq("client_slug", clientSlug)
    .maybeSingle();

  if (error) throw new Error("Could not load the Mercado Pago connection.");
  if (!connection) throw new Error("MERCADO_PAGO_NOT_CONNECTED");

  if (new Date(connection.token_expires_at).getTime() > Date.now() + 5 * 60 * 1000) {
    return { accessToken: connection.access_token, mpUserId: connection.mp_user_id };
  }

  const body = new URLSearchParams({
    client_id: requiredEnv("MP_CLIENT_ID"),
    client_secret: requiredEnv("MP_CLIENT_SECRET"),
    grant_type: "refresh_token",
    refresh_token: connection.refresh_token,
  });
  const response = await fetch("https://api.mercadopago.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  if (!response.ok) {
    throw new Error("MERCADO_PAGO_RECONNECT_REQUIRED");
  }

  const tokens = await response.json() as MercadoPagoToken;
  const refreshed = {
    mp_user_id: String(tokens.user_id),
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    token_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  };
  const { error: saveError } = await admin
    .from("mercadopago_connections")
    .update(refreshed)
    .eq("client_slug", clientSlug);
  if (saveError) throw new Error("Could not update Mercado Pago authorization.");

  return { accessToken: tokens.access_token, mpUserId: String(tokens.user_id) };
}
