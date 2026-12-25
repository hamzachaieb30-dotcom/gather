'use strict';

/* Minimal .env loader for local development. Existing environment variables always win. */

const fs = require('node:fs');
const path = require('node:path');

function loadEnv(file) {
  const target = file || path.join(__dirname, '..', '.env');
  if (!fs.existsSync(target)) return false;
  const text = fs.readFileSync(target, 'utf8');
  text.split(/\r?\n/).forEach(function (line) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.charAt(0) === '#') return;
    const m = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) return;
    let value = m[2].trim();
    if ((value.charAt(0) === '"' && value.charAt(value.length - 1) === '"') || (value.charAt(0) === "'" && value.charAt(value.length - 1) === "'")) {
      value = value.slice(1, -1);
    }
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  });
  return true;
}

module.exports = { loadEnv: loadEnv };
