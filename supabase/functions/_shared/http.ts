const appBaseUrl = Deno.env.get("APP_BASE_URL") || "https://teste2.d2yvfdx5qxxyov.amplifyapp.com";

export const corsHeaders = {
  "Access-Control-Allow-Origin": appBaseUrl ? new URL(appBaseUrl).origin : "null",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function handleOptions(request: Request): Response | null {
  if (request.method !== "OPTIONS") return null;
  return new Response("ok", { headers: corsHeaders });
}

export function redirectResponse(url: URL): Response {
  return new Response(null, {
    status: 303,
    headers: { Location: url.toString() },
  });
}

export function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required function secret: ${name}`);
  return value;
}
