import { handleOptions, jsonResponse } from "../_shared/http.ts";
import { createAdminClient } from "../_shared/supabase.ts";
import { companyMetrics, periodMetrics } from "./metrics.js";

type AdminClient = ReturnType<typeof createAdminClient>;
type JsonRecord = Record<string, unknown>;

const pageSize = 500;
const suspendedStatuses = new Set(["suspensa", "suspended", "inativa", "inactive", "disabled"]);

function fail(code: string): never {
  throw new Error(code);
}

function requireRecord(value: unknown): JsonRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("INVALID_INPUT");
  return value as JsonRecord;
}

function text(value: unknown, maxLength = 200): string {
  if (typeof value !== "string") fail("INVALID_INPUT");
  const result = value.trim();
  if (!result || result.length > maxLength) fail("INVALID_INPUT");
  return result;
}

function optionalText(value: unknown, maxLength = 200): string | null {
  if (value === undefined || value === null || value === "") return null;
  return text(value, maxLength);
}

function normalizeEmail(value: unknown): string {
  const email = text(value, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("INVALID_EMAIL");
  return email;
}

function normalizeSlug(value: unknown): string {
  const slug = text(value, 64).toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(slug)) fail("INVALID_SLUG");
  return slug;
}

function validDate(value: unknown): string {
  const date = text(value, 10);
  const parsed = new Date(`${date}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
    || Number.isNaN(parsed.getTime())
    || parsed.toISOString().slice(0, 10) !== date
  ) {
    fail("INVALID_DATE_RANGE");
  }
  return date;
}

function decodeJwtClaims(token: string): JsonRecord {
  try {
    const encoded = token.split(".")[1];
    if (!encoded) return {};
    const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(normalized)) as JsonRecord;
  } catch {
    return {};
  }
}

async function authenticate(request: Request) {
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) fail("AUTH_REQUIRED");

  const token = authorization.slice("Bearer ".length);
  const admin = createAdminClient();
  const { data: { user }, error } = await admin.auth.getUser(token);
  if (error || !user) fail("AUTH_REQUIRED");
  return { admin, user, token };
}

function authorizeMaster(
  user: { email?: string | null; email_confirmed_at?: string | null },
  token: string,
) {
  const configuredEmail = Deno.env.get("MASTER_ADMIN_EMAIL")?.trim().toLowerCase();
  if (!configuredEmail) fail("MASTER_NOT_CONFIGURED");
  if (
    user.email?.trim().toLowerCase() !== configuredEmail
    || !user.email_confirmed_at
  ) {
    return { isMaster: false, mfaRequired: false };
  }
  if (Deno.env.get("MASTER_ADMIN_REQUIRE_MFA")?.toLowerCase() === "true") {
    const claims = decodeJwtClaims(token);
    return { isMaster: true, mfaRequired: claims.aal !== "aal2" };
  }
  return { isMaster: true, mfaRequired: false };
}

async function getAllRows<T>(
  createQuery: () => { range: (start: number, end: number) => PromiseLike<{ data: T[] | null; error: unknown }> },
): Promise<T[]> {
  const result: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await createQuery().range(offset, offset + pageSize - 1);
    if (error || !data) fail("MASTER_DATA_READ_FAILED");
    result.push(...data);
    if (data.length < pageSize) return result;
  }
}

async function recordAudit(
  admin: AdminClient,
  actorUserId: string,
  action: string,
  targetType: string,
  targetId: string | null,
  details: JsonRecord = {},
) {
  const { error } = await admin.from("master_audit_log").insert({
    actor_user_id: actorUserId,
    action,
    target_type: targetType,
    target_id: targetId,
    details,
  });
  if (error) fail("MASTER_AUDIT_WRITE_FAILED");
}

async function getPlatformData(admin: AdminClient) {
  const [clients, companies, managers, bookings, cancellations, tripCancellations, expenses, users] =
    await Promise.all([
      getAllRows(() => admin.from("clients").select("slug, data").order("slug")),
      getAllRows(() => admin.from("companies").select("client_slug, data")),
      getAllRows(() => admin.from("manager_profiles").select("user_id, client_slug")),
      getAllRows(() => admin.from("bookings").select(
        "id, client_slug, trip_id, trip_kind, travel_date, route, departure, customer_name, customer_email, customer_phone, passengers, payment_status, payment_amount, payment_method, payment_type, payment_confirmed_at, mercadopago_fee_amount, mercadopago_fee_estimated_amount, created_at",
      )),
      getAllRows(() => admin.from("booking_cancellations").select(
        "id, booking_id, client_slug, status, refund_amount, actual_refund_amount, created_at, completed_at",
      )),
      getAllRows(() => admin.from("manager_trip_cancellations").select(
        "id, client_slug, trip_id, trip_kind, travel_date, route, departure, cancelled_at",
      )),
      getAllRows(() => admin.from("expenses").select(
        "id, client_slug, expense_date, amount, recurring, amount_adjustments",
      )),
      listAuthUsers(admin),
    ]);

  return { clients, companies, managers, bookings, cancellations, tripCancellations, expenses, users };
}

async function listAuthUsers(admin: AdminClient) {
  const users = [];
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) fail("MASTER_USERS_READ_FAILED");
    users.push(...data.users);
    if (data.users.length < 1000) return users;
  }
  fail("MASTER_USER_LIMIT_EXCEEDED");
}

function clientRecords(data: Awaited<ReturnType<typeof getPlatformData>>) {
  const companiesBySlug = new Map(data.companies.map((item) => [item.client_slug, item.data]));
  const usersById = new Map(data.users.map((user) => [user.id, user]));
  return data.clients.map((client) => {
    const slug = String(client.slug);
    const company = (companiesBySlug.get(slug) ?? {}) as JsonRecord;
    const clientData = client.data && typeof client.data === "object"
      ? client.data as JsonRecord
      : {};
    const companyStatus = String(company.situacao ?? "").toLowerCase();
    const clientStatus = String(clientData.status ?? "").toLowerCase();
    const status = [companyStatus, clientStatus].some(isSuspendedStatus) ? "suspensa" : "ativa";
    const metrics = companyMetrics(slug, data.bookings, data.cancellations, data.tripCancellations);
    const manager = data.managers.find((item) => item.client_slug === slug);
    const managerUser = manager ? usersById.get(manager.user_id) : null;
    return {
      slug,
      client: client.data ?? {},
      company,
      status,
      managerCount: data.managers.filter((item) => item.client_slug === slug).length,
      managerEmail: managerUser?.email ?? null,
      createdAt: managerUser?.created_at ?? null,
      metrics,
    };
  });
}

function pageResults<T>(items: T[], pageValue: unknown) {
  const parsedPage = Number(pageValue ?? 1);
  const page = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const start = (page - 1) * 50;
  return { items: items.slice(start, start + 50), page, pageSize: 50, total: items.length };
}

function containsSearch(values: unknown[], search: string) {
  if (!search) return true;
  const needle = search.toLowerCase();
  return values.some((value) => String(value ?? "").toLowerCase().includes(needle));
}

function userName(user: { user_metadata?: unknown }) {
  const metadata = user.user_metadata && typeof user.user_metadata === "object"
    ? user.user_metadata as JsonRecord
    : {};
  return String(metadata.full_name ?? metadata.name ?? "");
}

function userStatus(user: { banned_until?: string | null }) {
  return user.banned_until ? "suspended" : "active";
}

function isSuspendedStatus(value: unknown) {
  return suspendedStatuses.has(String(value ?? "").toLowerCase());
}

function tripKey(booking: JsonRecord) {
  return `${booking.client_slug}|${booking.trip_kind}|${booking.trip_id}|${booking.travel_date}|${booking.departure}`;
}

function addDays(date: string, days: number) {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function buildTrend(
  slugs: string[],
  startDate: string,
  endDate: string,
  bookings: JsonRecord[],
  cancellations: JsonRecord[],
  expenses: JsonRecord[],
  tripCancellations: JsonRecord[],
) {
  const dayCount = Math.floor(
    (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000,
  ) + 1;
  if (dayCount < 1 || dayCount > 1825) fail("INVALID_DATE_RANGE");
  const grain = dayCount <= 45 ? "day" : dayCount <= 180 ? "week" : "month";
  const buckets = new Map<string, { startDate: string; endDate: string }>();
  for (let date = startDate; date <= endDate; date = addDays(date, 1)) {
    let key = date;
    if (grain === "week") {
      const current = new Date(`${date}T00:00:00Z`);
      current.setUTCDate(current.getUTCDate() - ((current.getUTCDay() + 6) % 7));
      key = current.toISOString().slice(0, 10);
    } else if (grain === "month") {
      key = date.slice(0, 7);
    }
    const bucket = buckets.get(key);
    if (bucket) bucket.endDate = date;
    else buckets.set(key, { startDate: date, endDate: date });
  }
  return [...buckets.entries()].map(([key, range]) => ({
    key,
    label: key,
    ...range,
    metrics: periodMetrics(
      slugs,
      range.startDate,
      range.endDate,
      bookings,
      cancellations,
      expenses,
      tripCancellations,
    ),
  }));
}

function platformGrowth(users: JsonRecord[], bookings: JsonRecord[]) {
  const end = new Date();
  const buckets = new Map<string, { users: number; trips: Set<string> }>();
  for (let offset = 11; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - offset, 1));
    const key = date.toISOString().slice(0, 7);
    buckets.set(key, { users: 0, trips: new Set() });
  }
  for (const user of users) {
    const month = String(user.created_at ?? "").slice(0, 7);
    const bucket = buckets.get(month);
    if (bucket) bucket.users += 1;
  }
  for (const booking of bookings) {
    const month = String(booking.travel_date ?? "").slice(0, 7);
    const bucket = buckets.get(month);
    if (bucket) bucket.trips.add(tripKey(booking));
  }
  return [...buckets.entries()].map(([month, values]) => ({
    month,
    newUsers: values.users,
    tripsWithBookings: values.trips.size,
  }));
}

async function createCompany(admin: AdminClient, actorId: string, value: unknown) {
  const input = requireRecord(value);
  const slug = normalizeSlug(input.slug);
  const name = text(input.name, 120);
  const ownerName = text(input.ownerName, 120);
  const email = normalizeEmail(input.email);
  const phone = optionalText(input.phone, 40);
  const document = optionalText(input.document, 32);
  const city = optionalText(input.city, 80);

  const { data: existing, error: existingError } = await admin
    .from("clients").select("slug").eq("slug", slug).maybeSingle();
  if (existingError) fail("MASTER_DATA_READ_FAILED");
  if (existing) fail("COMPANY_SLUG_EXISTS");

  const { data: invitation, error: invitationError } = await admin.auth.admin.inviteUserByEmail(
    email,
    { data: { full_name: ownerName } },
  );
  if (invitationError || !invitation.user) fail("MANAGER_INVITE_FAILED");

  let insertedClient = false;
  let insertedCompany = false;
  let insertedSchedule = false;
  let insertedProfile = false;
  try {
    const clientData = {
      slug,
      name,
      title: name,
      subtitle: "",
      description: "",
      capacity: 8,
      image: "",
      city: city ?? "",
      schedule: [],
      status: "active",
    };
    const companyData = {
      slugCliente: slug,
      nome: name,
      razaoSocial: null,
      nomeProprietario: ownerName,
      telefone: phone,
      whatsapp: phone,
      email,
      documento: document,
      endereco: null,
      cidade: city,
      estado: null,
      cep: null,
      situacao: "ativa",
      relacionamentoIniciadoEm: new Date().toISOString(),
      relacionamentoEncerradoEm: null,
      contratoIniciadoEm: null,
      contratoEncerradoEm: null,
      receitaBrutaAcumulada: null,
      despesasOperacionaisAcumuladas: null,
      lucroLiquidoAcumulado: null,
      viagensConcluidas: null,
      ultimaViagemEm: null,
      observacoes: null,
    };
    const { error: clientError } = await admin.from("clients").insert({ slug, data: clientData });
    if (clientError) fail("COMPANY_CREATE_FAILED");
    insertedClient = true;

    const { error: companyError } = await admin.from("companies").insert({
      client_slug: slug,
      data: companyData,
    });
    if (companyError) fail("COMPANY_CREATE_FAILED");
    insertedCompany = true;

    const { error: scheduleError } = await admin.from("schedules").insert({
      client_slug: slug,
      config: { weekly: [], tours: [], special: [] },
    });
    if (scheduleError) fail("COMPANY_CREATE_FAILED");
    insertedSchedule = true;

    const { error: profileError } = await admin.from("manager_profiles").insert({
      user_id: invitation.user.id,
      client_slug: slug,
    });
    if (profileError) fail("MANAGER_PROFILE_CREATE_FAILED");
    insertedProfile = true;

    await recordAudit(admin, actorId, "company.create", "company", slug, { managerInvited: true });
    return { slug, inviteSent: true };
  } catch (error) {
    const rollbackErrors: unknown[] = [];
    if (insertedProfile) {
      const { error: rollbackError } = await admin.from("manager_profiles")
        .delete().eq("user_id", invitation.user.id);
      if (rollbackError) rollbackErrors.push(rollbackError);
    }
    if (insertedSchedule) {
      const { error: rollbackError } = await admin.from("schedules").delete().eq("client_slug", slug);
      if (rollbackError) rollbackErrors.push(rollbackError);
    }
    if (insertedCompany) {
      const { error: rollbackError } = await admin.from("companies").delete().eq("client_slug", slug);
      if (rollbackError) rollbackErrors.push(rollbackError);
    }
    if (insertedClient) {
      const { error: rollbackError } = await admin.from("clients").delete().eq("slug", slug);
      if (rollbackError) rollbackErrors.push(rollbackError);
    }
    const { error: userDeleteError } = await admin.auth.admin.deleteUser(invitation.user.id);
    if (userDeleteError) rollbackErrors.push(userDeleteError);
    if (rollbackErrors.length) {
      console.error("master company rollback failed", { action: "company.create", rollbackSteps: rollbackErrors.length });
      fail("COMPANY_CREATE_ROLLBACK_FAILED");
    }
    throw error;
  }
}

async function updateCompany(admin: AdminClient, actorId: string, value: unknown) {
  const input = requireRecord(value);
  const slug = normalizeSlug(input.slug);
  const name = text(input.name, 120);
  const ownerName = optionalText(input.ownerName, 120);
  const email = input.email === undefined || input.email === null || input.email === ""
    ? undefined
    : normalizeEmail(input.email);
  const phone = optionalText(input.phone, 40);
  const document = optionalText(input.document, 32);
  const city = optionalText(input.city, 80);

  const [{ data: client, error: clientError }, { data: company, error: companyError }] =
    await Promise.all([
      admin.from("clients").select("data").eq("slug", slug).single(),
      admin.from("companies").select("data").eq("client_slug", slug).single(),
    ]);
  if (clientError || companyError) fail("COMPANY_NOT_FOUND");
  const clientData = { ...(client.data as JsonRecord), name, title: name, city: city ?? "" };
  const companyData = {
    ...(company.data as JsonRecord),
    nome: name,
    nomeProprietario: ownerName,
    email: email ?? (company.data as JsonRecord).email ?? null,
    telefone: phone,
    whatsapp: phone,
    documento: document,
    cidade: city,
  };
  const { error: updateClientError } = await admin.from("clients")
    .update({ data: clientData }).eq("slug", slug);
  if (updateClientError) fail("COMPANY_UPDATE_FAILED");
  const { error: updateCompanyError } = await admin.from("companies")
    .update({ data: companyData }).eq("client_slug", slug);
  if (updateCompanyError) {
    const { error: rollbackError } = await admin.from("clients")
      .update({ data: client.data }).eq("slug", slug);
    if (rollbackError) fail("COMPANY_UPDATE_ROLLBACK_FAILED");
    fail("COMPANY_UPDATE_FAILED");
  }
  await recordAudit(admin, actorId, "company.update", "company", slug, {
    changedFields: ["name", "ownerName", "email", "phone", "document", "city"],
  });
  return { slug };
}

async function setCompanyStatus(admin: AdminClient, actorId: string, value: unknown) {
  const input = requireRecord(value);
  const slug = normalizeSlug(input.slug);
  if (input.active !== true && input.active !== false) fail("INVALID_INPUT");

  const [{ data: client, error: clientError }, { data: company, error: companyError }] =
    await Promise.all([
      admin.from("clients").select("data").eq("slug", slug).single(),
      admin.from("companies").select("data").eq("client_slug", slug).single(),
    ]);
  if (clientError || companyError) fail("COMPANY_NOT_FOUND");
  const active = input.active;
  const { error: clientUpdateError } = await admin.from("clients").update({
    data: { ...(client.data as JsonRecord), status: active ? "active" : "suspended" },
  }).eq("slug", slug);
  if (clientUpdateError) fail("COMPANY_STATUS_UPDATE_FAILED");
  const { error: companyUpdateError } = await admin.from("companies").update({
    data: { ...(company.data as JsonRecord), situacao: active ? "ativa" : "suspensa" },
  }).eq("client_slug", slug);
  if (companyUpdateError) {
    const { error: rollbackError } = await admin.from("clients")
      .update({ data: client.data }).eq("slug", slug);
    if (rollbackError) fail("COMPANY_STATUS_ROLLBACK_FAILED");
    fail("COMPANY_STATUS_UPDATE_FAILED");
  }
  await recordAudit(admin, actorId, active ? "company.reactivate" : "company.suspend", "company", slug);
  return { slug, active };
}

function errorResponse(error: unknown) {
  const code = error instanceof Error ? error.message : "MASTER_REQUEST_FAILED";
  const status = code === "AUTH_REQUIRED" ? 401
    : code === "MASTER_FORBIDDEN" || code === "MASTER_MFA_REQUIRED" ? 403
      : code === "MASTER_NOT_CONFIGURED" ? 503
        : code.endsWith("_FAILED") || code === "MASTER_DATA_READ_FAILED" ? 500
          : 400;
  return jsonResponse({ error: code, message: errorMessage(code) }, status);
}

function errorMessage(code: string) {
  const messages: Record<string, string> = {
    AUTH_REQUIRED: "Entre novamente para continuar.",
    MASTER_FORBIDDEN: "Esta conta não está autorizada para o acesso MASTER.",
    MASTER_MFA_REQUIRED: "Ative a verificação em duas etapas da conta MASTER para continuar.",
    MASTER_NOT_CONFIGURED: "O acesso MASTER ainda não foi configurado no backend.",
    INVALID_INPUT: "Verifique os campos informados.",
    INVALID_EMAIL: "Informe um e-mail válido.",
    INVALID_SLUG: "Use um identificador com letras minúsculas, números e hífens.",
    INVALID_DATE_RANGE: "Informe um período válido.",
    COMPANY_SLUG_EXISTS: "Já existe uma empresa com esse identificador.",
    COMPANY_NOT_FOUND: "Empresa não encontrada.",
    MANAGER_INVITE_FAILED: "Não foi possível enviar o convite. Verifique se o e-mail já possui uma conta.",
    MANAGER_PROFILE_CREATE_FAILED: "Não foi possível vincular o responsável à empresa.",
    MASTER_AUDIT_WRITE_FAILED: "A alteração ocorreu, mas não foi possível registrar a auditoria. Verifique antes de repetir.",
    COMPANY_CREATE_FAILED: "Não foi possível criar a empresa; a operação foi revertida.",
    COMPANY_CREATE_ROLLBACK_FAILED: "A criação pode ter sido parcialmente aplicada. Verifique empresa e convite antes de repetir.",
    COMPANY_UPDATE_FAILED: "Não foi possível atualizar os dados da empresa.",
    COMPANY_STATUS_UPDATE_FAILED: "Não foi possível alterar o status da empresa.",
    USER_NOT_FOUND: "Usuário não encontrado.",
    COMPANY_UPDATE_ROLLBACK_FAILED: "A atualização ficou incompleta. Verifique a empresa antes de tentar novamente.",
    COMPANY_STATUS_ROLLBACK_FAILED: "A alteração de status ficou incompleta. Verifique a empresa antes de tentar novamente.",
    TRIP_NOT_FOUND: "Viagem não encontrada.",
    MASTER_DATA_READ_FAILED: "Não foi possível consultar os dados administrativos.",
    MASTER_USERS_READ_FAILED: "Não foi possível consultar os usuários cadastrados.",
    MASTER_USER_LIMIT_EXCEEDED: "O limite de consulta de usuários foi excedido.",
  };
  return messages[code] ?? "Não foi possível concluir a operação administrativa.";
}

Deno.serve(async (request) => {
  const options = handleOptions(request);
  if (options) return options;
  if (request.method !== "POST") return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405);

  let action = "unknown";
  try {
    const body = requireRecord(await request.json());
    action = text(body.action, 48);
    const { admin, user, token } = await authenticate(request);
    const masterAccess = await authorizeMaster(user, token);
    if (action === "authorize") {
      return jsonResponse(masterAccess);
    }
    if (!masterAccess.isMaster) fail("MASTER_FORBIDDEN");
    if (masterAccess.mfaRequired) fail("MASTER_MFA_REQUIRED");

    const payload = body.payload ?? {};
    if (action === "overview" || action === "companies.list" || action === "comparison") {
      const data = await getPlatformData(admin);
      const companies = clientRecords(data);
      if (action === "companies.list") return jsonResponse({ companies });
      if (action === "comparison") {
        const input = requireRecord(payload);
        const startDate = validDate(input.startDate);
        const endDate = validDate(input.endDate);
        if (startDate > endDate) fail("INVALID_DATE_RANGE");
        const requestedSlugs = Array.isArray(input.slugs)
          ? input.slugs.map(normalizeSlug)
          : companies.map((company) => company.slug);
        const slugs = requestedSlugs.filter((slug) => companies.some((company) => company.slug === slug));
        const metrics = periodMetrics(
          slugs,
          startDate,
          endDate,
          data.bookings,
          data.cancellations,
          data.expenses,
          data.tripCancellations,
        );
        const days = Math.floor(
          (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000,
        ) + 1;
        const previousEnd = addDays(startDate, -1);
        const previousStart = addDays(previousEnd, -(days - 1));
        const previousMetrics = periodMetrics(
          slugs,
          previousStart,
          previousEnd,
          data.bookings,
          data.cancellations,
          data.expenses,
          data.tripCancellations,
        );
        const previousBySlug = new Map(previousMetrics.map((item) => [item.slug, item]));
        const metricsWithGrowth = metrics.map((item) => {
          const previous = previousBySlug.get(item.slug);
          const revenueGrowth = previous?.grossRevenue
            ? ((Number(item.grossRevenue ?? 0) - Number(previous.grossRevenue)) / Number(previous.grossRevenue)) * 100
            : null;
          const tripGrowth = previous?.trips
            ? ((item.trips - previous.trips) / previous.trips) * 100
            : null;
          return { ...item, revenueGrowth, tripGrowth };
        });
        return jsonResponse({
          startDate,
          endDate,
          metrics: metricsWithGrowth,
          series: buildTrend(
            slugs,
            startDate,
            endDate,
            data.bookings,
            data.cancellations,
            data.expenses,
            data.tripCancellations,
          ),
          companies: companies.filter((company) => slugs.includes(company.slug)),
        });
      }

      const activeCompanies = companies.filter((company) => !isSuspendedStatus(company.status)).length;
      const activeUsers = data.users.filter((item) => !item.banned_until).length;
      const allTrips = new Set(data.bookings.map((booking) =>
        `${booking.client_slug}|${booking.trip_kind}|${booking.trip_id}|${booking.travel_date}|${booking.departure}`
      ));
      const financial = periodMetrics(
        companies.map((company) => company.slug),
        "0001-01-01",
        new Date().toISOString().slice(0, 10),
        data.bookings,
        data.cancellations,
        data.expenses,
        data.tripCancellations,
      );
      const hasRevenue = financial.some((item) => item.paymentCount > 0);
      const revenueComplete = financial.every((item) => item.paymentCount === 0 || item.grossRevenue !== null);
      const hasRefunds = financial.some((item) => item.refundCount > 0);
      const refundsComplete = financial.every((item) => item.refundCount === 0 || item.refundedAmount !== null);
      return jsonResponse({
        summary: {
          companies: companies.length,
          activeCompanies,
          suspendedCompanies: companies.length - activeCompanies,
          users: data.users.length,
          activeUsers,
          tripsWithBookings: allTrips.size,
          completedTripsAvailable: false,
          inProgressTripsAvailable: false,
          cancelledTrips: data.tripCancellations.length,
          grossRevenue: hasRevenue && revenueComplete
            ? financial.reduce((sum, item) => sum + (item.grossRevenue ?? 0), 0)
            : null,
          refundedAmount: hasRefunds && refundsComplete
            ? financial.reduce((sum, item) => sum + (item.refundedAmount ?? 0), 0)
            : null,
        },
        growth: platformGrowth(data.users, data.bookings),
        companies,
      });
    }

    if (action === "users.list" || action === "trips.list" || action === "cancellations.list") {
      const input = requireRecord(payload);
      const data = await getPlatformData(admin);
      const companies = clientRecords(data);
      const search = typeof input.search === "string" ? input.search.trim().slice(0, 100) : "";

      if (action === "users.list") {
        const managersByUser = new Map(data.managers.map((manager) => [manager.user_id, manager.client_slug]));
        const bookingCounts = new Map<string, Set<string>>();
        const bookingCompanies = new Map<string, Set<string>>();
        const bookingPhones = new Map<string, Set<string>>();
        for (const booking of data.bookings) {
          const email = String(booking.customer_email ?? "").toLowerCase();
          if (!email) continue;
          if (!bookingCounts.has(email)) bookingCounts.set(email, new Set());
          bookingCounts.get(email)?.add(tripKey(booking));
          if (!bookingCompanies.has(email)) bookingCompanies.set(email, new Set());
          bookingCompanies.get(email)?.add(String(booking.client_slug));
          const phone = String(booking.customer_phone ?? "").trim();
          if (phone) {
            if (!bookingPhones.has(email)) bookingPhones.set(email, new Set());
            bookingPhones.get(email)?.add(phone);
          }
        }
        let users = data.users.map((user) => {
          const managerSlug = managersByUser.get(user.id) ?? null;
          const email = String(user.email ?? "").toLowerCase();
          const trips = bookingCounts.get(email)?.size ?? 0;
          const phone = user.phone ?? ([...(bookingPhones.get(email) ?? [])].join(", ") || null);
          const companySlugs = managerSlug
            ? [managerSlug]
            : [...(bookingCompanies.get(email) ?? [])];
          return {
            id: user.id,
            name: userName(user),
            email: user.email ?? null,
            phone,
            createdAt: user.created_at,
            lastActivityAt: user.last_sign_in_at,
            status: userStatus(user),
            type: managerSlug ? "manager" : trips ? "passenger" : "user",
            companySlugs,
            companyNames: companySlugs.map((slug) =>
              companies.find((company) => company.slug === slug)?.client.name ?? slug
            ),
            trips,
          };
        });
        if (input.companySlug) {
          users = users.filter((user) => user.companySlugs.includes(input.companySlug));
        }
        if (input.status === "active" || input.status === "suspended") {
          users = users.filter((user) => user.status === input.status);
        }
        if (input.createdFrom) {
          const from = validDate(input.createdFrom);
          users = users.filter((user) => String(user.createdAt ?? "").slice(0, 10) >= from);
        }
        if (input.createdTo) {
          const to = validDate(input.createdTo);
          users = users.filter((user) => String(user.createdAt ?? "").slice(0, 10) <= to);
        }
        users = users.filter((user) => containsSearch([user.name, user.email, user.phone], search));
        return jsonResponse(pageResults(users, input.page));
      }

      if (action === "trips.list") {
        const selected = data.bookings.filter((booking) => {
          const company = companies.find((item) => item.slug === booking.client_slug);
          return (!input.companySlug || booking.client_slug === input.companySlug)
            && (!input.startDate || String(booking.travel_date) >= validDate(input.startDate))
            && (!input.endDate || String(booking.travel_date) <= validDate(input.endDate))
            && containsSearch([
              booking.id,
              booking.trip_id,
              booking.customer_name,
              booking.customer_email,
              booking.route,
              company?.client.name,
            ], search);
        }).map((booking) => {
          const cancelled = data.tripCancellations.some((item) =>
            tripKey(item) === tripKey(booking)
          );
          const cancellationHistory = data.cancellations.filter((item) => item.booking_id === booking.id);
          return {
            ...booking,
            companyName: companies.find((item) => item.slug === booking.client_slug)?.client.name ?? booking.client_slug,
            tripStatus: cancelled ? "cancelled" : booking.travel_date < new Date().toISOString().slice(0, 10)
              ? "past"
              : "scheduled",
            cancellationCount: cancellationHistory.length,
          };
        });
        const status = typeof input.status === "string" ? input.status : "";
        return jsonResponse(pageResults(
          status ? selected.filter((item) => item.tripStatus === status || item.payment_status === status) : selected,
          input.page,
        ));
      }

      const companyNames = new Map(companies.map((company) => [company.slug, company.client.name]));
      const bookingCancellationItems = data.cancellations.map((item) => {
        const booking = data.bookings.find((row) => row.id === item.booking_id);
        return {
          type: "booking",
          ...item,
          companyName: companyNames.get(String(item.client_slug)) ?? item.client_slug,
          bookingId: item.booking_id,
          customerName: booking?.customer_name ?? null,
          customerEmail: booking?.customer_email ?? null,
          route: booking?.route ?? null,
          travelDate: booking?.travel_date ?? null,
        };
      });
      const cancelledTripItems = data.tripCancellations.map((item) => ({
        type: "trip",
        id: item.id,
        client_slug: item.client_slug,
        status: "trip_cancelled",
        created_at: item.cancelled_at,
        companyName: companyNames.get(String(item.client_slug)) ?? item.client_slug,
        bookingId: null,
        customerName: null,
        customerEmail: null,
        route: item.route,
        travelDate: item.travel_date,
      }));
      const items = [...bookingCancellationItems, ...cancelledTripItems].filter((item) =>
        (!input.companySlug || item.client_slug === input.companySlug)
        && containsSearch([
          item.id,
          item.bookingId,
          item.customerName,
          item.customerEmail,
          item.companyName,
          item.route,
        ], search)
      );
      return jsonResponse(pageResults(items, input.page));
    }

    if (action === "user.detail") {
      const input = requireRecord(payload);
      const userId = text(input.id, 64);
      const { data: userResult, error: userError } = await admin.auth.admin.getUserById(userId);
      if (userError || !userResult.user) fail("USER_NOT_FOUND");
      const user = userResult.user;
      const email = String(user.email ?? "").toLowerCase();
      const [{ data: profiles, error: profileError }, { data: bookings, error: bookingsError }] =
        await Promise.all([
          admin.from("manager_profiles").select("client_slug").eq("user_id", userId),
          admin.from("bookings").select(
            "id, client_slug, trip_id, trip_kind, travel_date, route, departure, passengers, payment_status, payment_amount, payment_method, created_at",
          ).eq("customer_email", email).order("travel_date", { ascending: false }).limit(200),
        ]);
      if (profileError || bookingsError) fail("MASTER_DATA_READ_FAILED");
      const bookingIds = bookings.map((booking) => booking.id);
      const { data: history, error: historyError } = bookingIds.length
        ? await admin.from("booking_cancellations")
          .select("id, booking_id, status, refund_amount, actual_refund_amount, created_at, completed_at")
          .in("booking_id", bookingIds)
        : { data: [], error: null };
      if (historyError) fail("MASTER_DATA_READ_FAILED");
      const companySlugs = new Set([
        ...profiles.map((profile) => profile.client_slug),
        ...bookings.map((booking) => booking.client_slug),
      ]);
      return jsonResponse({
        user: {
          id: user.id,
          name: userName(user),
          email: user.email,
          phone: user.phone,
          createdAt: user.created_at,
          lastActivityAt: user.last_sign_in_at,
          status: userStatus(user),
        },
        companies: [...companySlugs],
        bookings,
        cancellations: history,
      });
    }

    if (action === "company.detail") {
      const input = requireRecord(payload);
      const slug = normalizeSlug(input.slug);
      const data = await getPlatformData(admin);
      const company = clientRecords(data).find((item) => item.slug === slug);
      if (!company) fail("COMPANY_NOT_FOUND");
      const [auditResult, profileResult] = await Promise.all([
        admin.from("master_audit_log")
          .select("id, action, actor_user_id, details, created_at")
          .eq("target_type", "company")
          .eq("target_id", slug)
          .order("created_at", { ascending: false })
          .limit(50),
        admin.from("manager_profiles").select("user_id").eq("client_slug", slug),
      ]);
      if (auditResult.error || profileResult.error) fail("MASTER_DATA_READ_FAILED");
      const companyEmails = new Set(data.bookings
        .filter((booking) => booking.client_slug === slug)
        .map((booking) => String(booking.customer_email ?? "").toLowerCase())
        .filter(Boolean));
      const managerIds = new Set(profileResult.data.map((profile) => profile.user_id));
      const currentDate = new Date();
      currentDate.setUTCDate(1);
      currentDate.setUTCMonth(currentDate.getUTCMonth() - 11);
      const trendStart = currentDate.toISOString().slice(0, 10);
      const trendEnd = new Date().toISOString().slice(0, 10);
      return jsonResponse({
        company,
        trend: buildTrend(
          [slug],
          trendStart,
          trendEnd,
          data.bookings,
          data.cancellations,
          data.expenses,
          data.tripCancellations,
        ),
        bookings: data.bookings.filter((booking) => booking.client_slug === slug),
        cancellations: data.cancellations.filter((item) => item.client_slug === slug),
        users: data.users.filter((user) =>
          managerIds.has(user.id) || companyEmails.has(String(user.email ?? "").toLowerCase())
        ).map((user) => ({
          id: user.id,
          name: userName(user),
          email: user.email,
          createdAt: user.created_at,
          lastActivityAt: user.last_sign_in_at,
        })),
        audit: auditResult.data,
      });
    }

    if (action === "trip.detail") {
      const input = requireRecord(payload);
      const id = text(input.id, 120);
      const data = await getPlatformData(admin);
      const booking = data.bookings.find((item) => item.id === id);
      const reservations = booking
        ? data.bookings.filter((item) => tripKey(item) === tripKey(booking))
        : data.bookings.filter((item) => item.trip_id === id);
      if (!reservations.length) fail("TRIP_NOT_FOUND");
      const bookingIds = reservations.map((item) => item.id);
      const history = data.cancellations.filter((item) => bookingIds.includes(item.booking_id));
      const tripCancellation = data.tripCancellations.find((item) =>
        tripKey(item) === tripKey(reservations[0])
      ) ?? null;
      return jsonResponse({ reservations, cancellationHistory: history, tripCancellation });
    }

    if (action === "company.create") {
      return jsonResponse(await createCompany(admin, user.id, payload), 201);
    }
    if (action === "company.update") {
      return jsonResponse(await updateCompany(admin, user.id, payload));
    }
    if (action === "company.set-status") {
      return jsonResponse(await setCompanyStatus(admin, user.id, payload));
    }
    if (action === "audit.list") {
      const { data, error } = await admin.from("master_audit_log")
        .select("id, actor_user_id, action, target_type, target_id, details, created_at")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) fail("MASTER_DATA_READ_FAILED");
      return jsonResponse({ items: data });
    }
    fail("UNKNOWN_ACTION");
  } catch (error) {
    if (error instanceof Error && ![
      "AUTH_REQUIRED",
      "MASTER_FORBIDDEN",
      "MASTER_MFA_REQUIRED",
      "MASTER_NOT_CONFIGURED",
      "INVALID_INPUT",
      "INVALID_EMAIL",
      "INVALID_SLUG",
      "INVALID_DATE_RANGE",
      "COMPANY_SLUG_EXISTS",
      "COMPANY_NOT_FOUND",
      "MANAGER_INVITE_FAILED",
      "MANAGER_PROFILE_CREATE_FAILED",
      "MASTER_AUDIT_WRITE_FAILED",
      "COMPANY_CREATE_FAILED",
      "COMPANY_CREATE_ROLLBACK_FAILED",
      "COMPANY_UPDATE_FAILED",
      "COMPANY_STATUS_UPDATE_FAILED",
      "USER_NOT_FOUND",
      "COMPANY_UPDATE_ROLLBACK_FAILED",
      "COMPANY_STATUS_ROLLBACK_FAILED",
      "TRIP_NOT_FOUND",
      "MASTER_DATA_READ_FAILED",
      "MASTER_USERS_READ_FAILED",
      "MASTER_USER_LIMIT_EXCEEDED",
      "UNKNOWN_ACTION",
    ].includes(error.message)) {
      console.error("master-admin request failed", { action });
    }
    return errorResponse(error);
  }
});
