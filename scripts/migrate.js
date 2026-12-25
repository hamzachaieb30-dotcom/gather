'use strict';

/* Applies db/migrations/*.sql in order to the database named by DATABASE_URL.
   Usage: npm run db:migrate
   (Safe to re-run: applied migrations are tracked in schema_migrations.) */

const { loadEnv } = require('./load-env');
loadEnv();

const config = require('../api/_server/config');

async function main() {
  const url = config.databaseUrl();
  if (!url) {
    console.error('DATABASE_URL is not set. Copy .env.example to .env and fill in your Postgres connection string, or set it in your Vercel project.');
    process.exitCode = 1;
    return;
  }
  const { Pool } = require('pg');
  const { runMigrations } = require('../api/_server/migrations');
  const { pgSsl } = require('../api/_server/db');
  const pool = new Pool({ connectionString: url, ssl: pgSsl(url), max: 1, connectionTimeoutMillis: 15000 });
  const client = await pool.connect();
  try {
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
    try { await client.query('ROLLBACK'); } catch (e) { /* ignore */ }
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(function (err) {
  console.error('Migration failed:', err.message);
  process.exitCode = 1;
});
