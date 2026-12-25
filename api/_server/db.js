'use strict';

/* GATHER - database access.
   Production / Vercel: Postgres through `pg` using DATABASE_URL, SUPABASE_DB_URL,
   POSTGRES_URL or POSTGRES_PRISMA_URL (Supabase, Neon, Vercel Postgres, plain Postgres).
   Local dev and tests without a database URL: real Postgres semantics in-process through PGlite.
   Both expose the same tiny adapter: query(text, params), transaction(fn), exec(sql). */

const path = require('node:path');
const config = require('./config');
const { HttpError } = require('./http');
const { runMigrations } = require('./migrations');

const STATE_KEY = '__gatherDbState_v1';

function state() {
  if (!globalThis[STATE_KEY]) globalThis[STATE_KEY] = { key: '', ready: null, db: null };
  return globalThis[STATE_KEY];
}

function pgSsl(url) {
  const forced = config.env('PGSSL').toLowerCase();
  if (forced === 'disable' || forced === 'false' || forced === '0') return false;
  if (forced === 'require' || forced === 'true' || forced === '1') return { rejectUnauthorized: false };
  if (/[?&]sslmode=disable/i.test(url)) return false;
  if (/localhost|127\.0\.0\.1|\[::1\]/.test(url)) return false;
  return { rejectUnauthorized: false };
}

function wrapPgPool(pool, provider) {
  const db = {
    kind: 'postgres',
    provider: provider || 'postgres',
    query: function (text, params) { return pool.query(text, params); },
    exec: function (sql) { return pool.query(sql); },
    transaction: async function (fn) {
      const client = await pool.connect();
      const tx = {
        query: function (text, params) { return client.query(text, params); },
        exec: function (sql) { return client.query(sql); }
      };
      try {
        await client.query('BEGIN');
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try { await client.query('ROLLBACK'); } catch (e) { /* connection already gone */ }
        throw err;
      } finally {
        client.release();
      }
    },
    close: function () { return pool.end(); }
  };
  return db;
}

async function createPgDb(url) {
  const problem = config.databaseUrlProblem(url);
  if (problem) throw new HttpError(503, 'db_not_configured', problem);
  const target = config.databaseTarget(url);
  if (target.direct) {
    console.warn('[gather:db] Supabase direct host db.*.supabase.co is IPv6-only by default; on IPv4-only/serverless hosts use the Supabase pooler connection string (*.pooler.supabase.com).');
  }
  let Pool;
  try { ({ Pool } = require('pg')); } catch (e) {
    throw new HttpError(503, 'db_not_configured', 'The Postgres driver is not installed.');
  }
  const pool = new Pool({
    connectionString: url,
    ssl: pgSsl(url),
    max: 3,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000
  });
  pool.on('error', function (err) { console.error('[gather:db] idle client error:', err.message); });
  return wrapPgPool(pool, target.provider);
}

async function createPgliteDb() {
  let PGlite;
  try { ({ PGlite } = require('@electric-sql/pglite')); } catch (e) {
    throw new HttpError(503, 'db_not_configured', 'The shared database is not configured yet.');
  }
  const dataDir = config.env('PGLITE_DATA_DIR') || path.join(process.cwd(), '.data', 'pglite');
  const pg = dataDir === 'memory://' ? new PGlite() : new PGlite(dataDir);
  await pg.waitReady;
  const db = {
    kind: 'pglite',
    provider: 'pglite',
    query: function (text, params) { return pg.query(text, params); },
    exec: function (sql) { return pg.exec(sql); },
    transaction: function (fn) {
      return pg.transaction(function (tx) {
        return fn({
          query: function (text, params) { return tx.query(text, params); },
          exec: function (sql) { return tx.exec(sql); }
        });
      });
    },
    close: function () { return pg.close(); }
  };
  await runMigrations(db);
  return db;
}

async function getDb() {
  const url = config.databaseUrl();
  const localDir = config.env('PGLITE_DATA_DIR') || path.join(process.cwd(), '.data', 'pglite');
  const key = url ? 'postgres:' + url : 'pglite:' + localDir;
  const st = state();
  if (st.db && st.key === key) return st.db;
  if (st.ready && st.key === key) return st.ready;

  /* configuration changed (for example between tests): drop the previous handle */
  if (st.db && st.key !== key) {
    const old = st.db;
    st.db = null; st.ready = null; st.key = '';
    try { await old.close(); } catch (e) { /* ignore */ }
  }

  st.key = key;
  st.ready = (async function () {
    if (url) return await createPgDb(url);
    if (config.isDeployedRuntime()) {
      throw new HttpError(503, 'db_not_configured', 'The shared database is not configured yet.');
    }
    return await createPgliteDb();
  })();

  try {
    st.db = await st.ready;
    return st.db;
  } catch (err) {
    if (st.key === key) { st.key = ''; st.ready = null; st.db = null; }
    throw err;
  }
}

/* used by tests and graceful shutdown */
async function closeDb() {
  const st = state();
  const old = st.db;
  st.key = ''; st.ready = null; st.db = null;
  if (old) { try { await old.close(); } catch (e) { /* ignore */ } }
}

module.exports = { getDb: getDb, closeDb: closeDb, pgSsl: pgSsl };
