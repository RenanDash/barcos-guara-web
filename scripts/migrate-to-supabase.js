import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import mysql from 'mysql2/promise';

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env para executar a migração.');
}
if (!process.env.DB_USER || process.env.DB_PASSWORD === undefined) {
  throw new Error('Configure DB_USER e DB_PASSWORD no .env para acessar o MySQL de origem.');
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const source = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || 'taxi_nautico',
  waitForConnections: true,
  connectionLimit: 5,
  charset: 'utf8mb4',
});

function parseJson(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

async function upsert(table, rows, conflict) {
  if (rows.length === 0) return;
  const { error } = await supabase.from(table).upsert(rows, { onConflict: conflict });
  if (error) throw new Error(`Falha ao migrar ${table}: ${error.message}`);
}

async function managerUserFor(slug) {
  const passwordName = `MANAGER_PASSWORD_${slug.toUpperCase()}`;
  const password = process.env[passwordName];
  if (!password || password.length < 12) {
    throw new Error(`Configure ${passwordName} com pelo menos 12 caracteres no .env.`);
  }

  const email = `${slug}@manager.barcos-guara.invalid`;
  const { data: users, error: listError } = await supabase.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (listError) throw new Error(`Falha ao localizar usuários do Supabase: ${listError.message}`);

  const existingUser = users.users.find((user) => user.email === email);
  if (existingUser) {
    const { data, error } = await supabase.auth.admin.updateUserById(existingUser.id, {
      password,
      email_confirm: true,
    });
    if (error) throw new Error(`Falha ao atualizar o gerente ${slug}: ${error.message}`);
    return data.user.id;
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { client_slug: slug },
  });
  if (error) throw new Error(`Falha ao criar o gerente ${slug}: ${error.message}`);
  return data.user.id;
}

try {
  const [clientRows] = await source.execute('SELECT slug, data FROM clients ORDER BY slug');
  if (clientRows.length === 0) {
    throw new Error('O banco MySQL de origem não contém clientes para migrar.');
  }

  const clients = clientRows.map((row) => ({
    slug: row.slug,
    data: parseJson(row.data),
  }));
  await upsert('clients', clients, 'slug');

  for (const client of clients) {
    const userId = await managerUserFor(client.slug);
    const { error } = await supabase.from('manager_profiles').upsert({
      user_id: userId,
      client_slug: client.slug,
    }, { onConflict: 'user_id' });
    if (error) throw new Error(`Falha ao vincular gerente de ${client.slug}: ${error.message}`);
  }

  const [companyRows] = await source.execute('SELECT client_slug, data FROM companies');
  await upsert('companies', companyRows.map((row) => ({
    client_slug: row.client_slug,
    data: parseJson(row.data),
  })), 'client_slug');

  const [scheduleRows] = await source.execute('SELECT client_slug, config FROM schedules');
  await upsert('schedules', scheduleRows.map((row) => ({
    client_slug: row.client_slug,
    config: parseJson(row.config),
  })), 'client_slug');

  const [boatRows] = await source.execute(
    'SELECT id, client_slug, name, capacity FROM boats',
  );
  await upsert('boats', boatRows, 'id');

  const [bookingRows] = await source.execute(
    `SELECT id, client_slug, trip_id, trip_kind,
      DATE_FORMAT(travel_date, '%Y-%m-%d') AS travel_date,
      route, TIME_FORMAT(departure, '%H:%i:%s') AS departure, price,
      customer_name, customer_phone, passengers, notes
     FROM bookings`,
  );
  await upsert('bookings', bookingRows, 'id');

  const [expenseRows] = await source.execute(
    `SELECT id, client_slug, DATE_FORMAT(expense_date, '%Y-%m-%d') AS expense_date,
      category, description, amount, recurring
     FROM expenses`,
  );
  await upsert('expenses', expenseRows, 'id');

  console.log(
    `Migração concluída: ${clients.length} clientes, ${companyRows.length} empresas, `
    + `${scheduleRows.length} configurações de horários, ${boatRows.length} embarcações, `
    + `${bookingRows.length} reservas e ${expenseRows.length} gastos.`,
  );
} finally {
  await source.end();
}
