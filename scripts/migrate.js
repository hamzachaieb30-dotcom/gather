'use strict';

/* Applies db/migrations/*.sql in order to the database named by DATABASE_URL
   (or SUPABASE_DB_URL / POSTGRES_URL / POSTGRES_PRISMA_URL).
   Usage: npm run db:migrate
   (Safe to re-run: applied migrations are tracked in schema_migrations.) */

const { loadEnv } = require('./load-env');
loadEnv();

const config = require('../api/_server/config');

let target = null;

async function main() {
  const url = config.databaseUrl();
  if (!url) {
    console.error('No database connection string found. Set SUPABASE_DB_URL or DATABASE_URL in .env (or in your Vercel project).');
    process.exitCode = 1;
    return;
  }
  const problem = config.databaseUrlProblem(url);
  if (problem) {
    console.error(problem);
    process.exitCode = 1;
    return;
  }
  target = config.databaseTarget(url);
  if (target.provider === 'supabase') {
    console.log('Database: Supabase Postgres ' + (target.direct ? '(direct host)' : target.pooler ? '(pooler)' : ''));
    if (target.direct) console.warn('Note: db.*.supabase.co is IPv6-only by default; use the pooler host if this machine or your serverless host has no IPv6.');
  }
  const { Pool } = require('pg');
  const { runMigrations } = require('../api/_server/migrations');
  const { pgSsl } = require('../api/_server/db');
  const pool = new Pool({ connectionString: url, ssl: pgSsl(url), max: 1, connectionTimeoutMillis: 15000 });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    /* advisory lock so two concurrent deploy-time runs do not double-apply */
    await client.query('SELECT pg_advisory_xact_lock(4815162342)');
    const db = {
      query: function (text, params) { return client.query(text, params); },
      exec: function (sql) { return client.query(sql); },
      transaction: async function (fn) {
        /* already inside the outer transaction; use a savepoint for each migration */
        const name = 'm' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
        await client.query('SAVEPOINT ' + name);
        try {
          const out = await fn({
            query: function (text, params) { return client.query(text, params); },
            exec: function (sql) { return client.query(sql); }
          });
          await client.query('RELEASE SAVEPOINT ' + name);
          return out;
        } catch (err) {
          await client.query('ROLLBACK TO SAVEPOINT ' + name);
          throw err;
        }
      }
    };
    const applied = await runMigrations(db);
    await client.query('COMMIT');
    console.log(applied.length ? 'Applied migrations: ' + applied.join(', ') : 'Database is already up to date.');
  } catch (err) {
    if (client) { try { await client.query('ROLLBACK'); } catch (e) { /* ignore */ } }
    throw err;
  } finally {
    if (client) client.release();
    await pool.end().catch(function () { /* ignore */ });
  }
}

main().catch(function (err) {
  console.error('Migration failed:', err.message);
  if (target && target.direct && /ENETUNREACH|EHOSTUNREACH|ETIMEDOUT|ECONNREFUSED/i.test(String(err.message || ''))) {
    console.error('Hint: Supabase direct hosts (db.*.supabase.co) are IPv6-only by default. Use the pooler connection string from Supabase Connect.');
  }
  process.exitCode = 1;
});
