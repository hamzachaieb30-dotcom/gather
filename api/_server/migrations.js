'use strict';

/* GATHER - tiny forward-only SQL migration runner shared by local PGlite dev and scripts/migrate.js. */

const fs = require('node:fs');
const path = require('node:path');

function migrationsDir() {
  return path.join(__dirname, '..', '..', 'db', 'migrations');
}

function migrationFiles(dir) {
  return fs.readdirSync(dir).filter(function (f) { return /^\d+.*\.sql$/.test(f); }).sort();
}

async function runMigrations(db, dir) {
  const folder = dir || migrationsDir();
  await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const rows = (await db.query('SELECT id FROM schema_migrations')).rows || [];
  const applied = new Set(rows.map(function (r) { return r.id; }));
  const done = [];
  for (const file of migrationFiles(folder)) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(folder, file), 'utf8');
    await db.transaction(async function (tx) {
      if (typeof tx.exec === 'function') await tx.exec(sql);
      else await tx.query(sql);
      await tx.query('INSERT INTO schema_migrations (id) VALUES ($1)', [file]);
    });
    done.push(file);
  }
  return done;
}

module.exports = { migrationsDir: migrationsDir, migrationFiles: migrationFiles, runMigrations: runMigrations };
