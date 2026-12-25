'use strict';

/* Supabase / Postgres configuration tests. No database connection is opened here. */

const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../api/_server/config');
const { pgSsl, getDb, closeDb } = require('../api/_server/db');

const URL_KEYS = ['DATABASE_URL', 'SUPABASE_DB_URL', 'POSTGRES_URL', 'POSTGRES_PRISMA_URL', 'PGSSL'];

function withEnv(values, fn) {
  const saved = {};
  URL_KEYS.forEach(function (key) { saved[key] = process.env[key]; delete process.env[key]; });
  Object.keys(values).forEach(function (key) {
    if (values[key] !== undefined) process.env[key] = values[key];
  });
  try { return fn(); } finally {
    URL_KEYS.forEach(function (key) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    });
  }
}

test('databaseUrl accepts SUPABASE_DB_URL and the Vercel Supabase integration variables', function () {
  const supabase = 'postgresql://postgres.abcd:secret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres?pgbouncer=true';
  withEnv({ SUPABASE_DB_URL: supabase, POSTGRES_URL: 'postgresql://u:p@db.example.com:5432/other' }, function () {
    assert.equal(config.databaseUrl(), supabase);
    assert.equal(config.databaseTarget().provider, 'supabase');
  });
  withEnv({ POSTGRES_URL: 'postgresql://u:p@ep-test-pooler.eu-central-1.aws.neon.tech/neondb', POSTGRES_PRISMA_URL: 'postgresql://u:p@other.example/db' }, function () {
    assert.match(config.databaseUrl(), /neon\.tech/);
  });
  withEnv({ POSTGRES_PRISMA_URL: 'postgresql://u:p@db.example.com:5432/fallback' }, function () {
    assert.equal(config.databaseUrl(), 'postgresql://u:p@db.example.com:5432/fallback');
  });
  withEnv({ DATABASE_URL: 'postgresql://u:p@db.example.com:5432/explicit', SUPABASE_DB_URL: supabase }, function () {
    assert.match(config.databaseUrl(), /\/explicit$/);
  });
  withEnv({ DATABASE_URL: '   ', SUPABASE_DB_URL: '  ' + supabase + '  ' }, function () {
    assert.equal(config.databaseUrl(), supabase);
  });
});

test('databaseTarget identifies Supabase poolers and direct hosts without matching lookalikes', function () {
  withEnv({}, function () {
    assert.deepEqual(config.databaseTarget(''), { provider: 'none', pooler: false, direct: false });
    assert.deepEqual(
      config.databaseTarget('postgresql://postgres.abcd:secret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres'),
      { provider: 'supabase', pooler: true, direct: false }
    );
    assert.deepEqual(
      config.databaseTarget('postgresql://postgres.abcd:secret@aws-0-eu-central-1.pooler.supabase.com:5432/postgres'),
      { provider: 'supabase', pooler: true, direct: false }
    );
    assert.deepEqual(
      config.databaseTarget('postgresql://postgres:secret@db.abcd.supabase.co:5432/postgres'),
      { provider: 'supabase', pooler: false, direct: true }
    );
    assert.deepEqual(
      config.databaseTarget('postgresql://u:p@db.example.com:5432/app'),
      { provider: 'postgres', pooler: false, direct: false }
    );
    assert.deepEqual(
      config.databaseTarget('postgresql://u:p@db.abcd.supabase.co.evil.test/app'),
      { provider: 'postgres', pooler: false, direct: false }
    );
    assert.deepEqual(
      config.databaseTarget('https://abcd.supabase.co'),
      { provider: 'invalid', pooler: false, direct: false }
    );
  });
});

test('databaseUrlProblem rejects API URLs and malformed values without echoing secrets', function () {
  withEnv({}, function () {
    assert.equal(config.databaseUrlProblem('postgresql://u:p@aws-0-eu-central-1.pooler.supabase.com:6543/postgres'), '');
    const apiUrl = config.databaseUrlProblem('https://user:very-secret-password@abcd.supabase.co');
    assert.match(apiUrl, /Supabase API URL/);
    assert.doesNotMatch(apiUrl, /very-secret-password|abcd/);
    const malformed = config.databaseUrlProblem('not-a-url-with-very-secret-password');
    assert.match(malformed, /not a valid postgres:\/\/ URL/);
    assert.doesNotMatch(malformed, /very-secret-password/);
    assert.match(config.databaseUrlProblem('mysql://u:p@host/db'), /postgres:\/\/ or postgresql:\/\//);
    assert.match(config.databaseUrlProblem(''), /missing/);
  });
});

test('Supabase hosts use TLS unless PGSSL explicitly disables it', function () {
  const direct = 'postgresql://postgres:secret@db.abcd.supabase.co:5432/postgres';
  const pooler = 'postgresql://postgres.abcd:secret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres';
  withEnv({}, function () {
    assert.deepEqual(pgSsl(pooler), { rejectUnauthorized: false });
    assert.deepEqual(pgSsl(direct), { rejectUnauthorized: false });
  });
  withEnv({ PGSSL: 'disable' }, function () {
    assert.equal(pgSsl(pooler), false);
  });
  withEnv({}, function () {
    assert.equal(pgSsl(pooler + '?sslmode=disable'), false);
  });
});

test('getDb selects the Supabase provider for SUPABASE_DB_URL without exposing credentials', async function () {
  const saved = {};
  URL_KEYS.forEach(function (key) { saved[key] = process.env[key]; delete process.env[key]; });
  process.env.SUPABASE_DB_URL = 'postgresql://postgres.abcd:very-secret-password@aws-0-eu-central-1.pooler.supabase.com:6543/postgres';
  try {
    const db = await getDb();
    assert.equal(db.kind, 'postgres');
    assert.equal(db.provider, 'supabase');
    assert.equal(typeof db.query, 'function');
    assert.equal(typeof db.transaction, 'function');
    const surface = JSON.stringify({ keys: Object.keys(db), kind: db.kind, provider: db.provider });
    assert.doesNotMatch(surface, /very-secret-password|pooler\.supabase\.com/);
  } finally {
    await closeDb();
    URL_KEYS.forEach(function (key) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    });
  }
});

test('getDb rejects a Supabase API URL with a clear, secret-free db_not_configured error', async function () {
  const saved = {};
  URL_KEYS.forEach(function (key) { saved[key] = process.env[key]; delete process.env[key]; });
  process.env.SUPABASE_DB_URL = 'https://user:very-secret-password@abcd.supabase.co';
  try {
    await assert.rejects(getDb, function (err) {
      assert.equal(err.status, 503);
      assert.equal(err.code, 'db_not_configured');
      assert.match(err.message, /Supabase API URL.*Postgres connection string/);
      assert.doesNotMatch(err.message, /very-secret-password|abcd/);
      return true;
    });
  } finally {
    await closeDb();
    URL_KEYS.forEach(function (key) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    });
  }
});
