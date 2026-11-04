import { handleOptions, jsonResponse } from "../_shared/http.ts";
import { requireManager } from "../_shared/supabase.ts";

Deno.serve(async (request) => {
  const options = handleOptions(request);
  if (options) return options;
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const { clientSlug, admin } = await requireManager(request);
    const { data, error } = await admin
      .from("mercadopago_connections")
      .select("mp_user_id, updated_at")
      .eq("client_slug", clientSlug)
      .maybeSingle();
    if (error) throw new Error("Could not read Mercado Pago connection status.");
    return jsonResponse({
      connected: Boolean(data),
      accountId: data?.mp_user_id ?? null,
      connectedAt: data?.updated_at ?? null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not read connection status.";
    return jsonResponse({ error: message }, message === "AUTH_REQUIRED" ? 401 : 400);
  }
});
