import { createClient, type SupabaseClient, type User } from "https://esm.sh/@supabase/supabase-js@2";
import { requiredEnv } from "./http.ts";

export function createAdminClient(): SupabaseClient {
  return createClient(
    requiredEnv("SUPABASE_URL"),
    requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

export async function requireManager(
  request: Request,
): Promise<{ user: User; clientSlug: string; admin: SupabaseClient }> {
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) throw new Error("AUTH_REQUIRED");

  const admin = createAdminClient();
  const { data: { user }, error: authError } = await admin.auth.getUser(
    authorization.slice("Bearer ".length),
  );
  if (authError || !user) throw new Error("AUTH_REQUIRED");

  const { data: profile, error } = await admin
    .from("manager_profiles")
    .select("client_slug")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new Error("Could not verify manager profile.");
  if (!profile) throw new Error("MANAGER_PROFILE_REQUIRED");

  const [{ data: client, error: clientError }, { data: company, error: companyError }] =
    await Promise.all([
      admin.from("clients").select("data").eq("slug", profile.client_slug).maybeSingle(),
      admin.from("companies").select("data").eq("client_slug", profile.client_slug).maybeSingle(),
    ]);
  if (clientError || companyError) throw new Error("Could not verify company status.");
  const clientStatus = String(client?.data?.status ?? "active").toLowerCase();
  const companyStatus = String(company?.data?.situacao ?? "ativa").toLowerCase();
  if (
    ["suspended", "inactive", "disabled"].includes(clientStatus)
    || ["suspensa", "suspended", "inativa", "inactive", "disabled"].includes(companyStatus)
  ) {
    throw new Error("MANAGER_PROFILE_REQUIRED");
  }

  return { user, clientSlug: profile.client_slug, admin };
}
