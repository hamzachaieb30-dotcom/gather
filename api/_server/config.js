'use strict';

/* GATHER - server configuration helpers. Everything is read from the environment at call time. */

const DEFAULT_NOTIFY_EMAILS = ['hamzachaieb30@gmail.com', 'addedahmed0@gmail.com'];

function env(name) {
  const v = process.env[name];
  return v === undefined || v === null ? '' : String(v).trim();
}

function databaseUrl() {
  return env('DATABASE_URL') || env('POSTGRES_URL') || env('POSTGRES_PRISMA_URL') || '';
}

function isVercel() {
  return !!process.env.VERCEL || env('VERCEL_ENV') !== '';
}

/* true when the app is running as a deployed serverless function (no local PGlite fallback) */
function isDeployedRuntime() {
  return isVercel() || env('NODE_ENV') === 'production';
}

function notifyEmails() {
  const raw = env('NOTIFY_EMAILS');
  if (!raw) return DEFAULT_NOTIFY_EMAILS.slice();
  const list = raw.split(',').map(function (s) { return s.trim(); }).filter(function (s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s); });
  return list.length ? list : DEFAULT_NOTIFY_EMAILS.slice();
}

function sessionTtlDays() {
  const n = parseInt(env('SESSION_TTL_DAYS'), 10);
  if (!Number.isFinite(n)) return 30;
  return Math.max(1, Math.min(365, n));
}

/* basic per-instance rate limits; override in tests or unusual deployments */
function rateLimits() {
  const scale = Math.max(0.1, Math.min(100, parseFloat(env('RATE_LIMIT_SCALE')) || 1));
  return {
    register: { limit: Math.round(20 * scale), windowMs: 60 * 60 * 1000 },
    login: { limit: Math.round(30 * scale), windowMs: 15 * 60 * 1000 },
    email: { limit: Math.round(12 * scale), windowMs: 10 * 60 * 1000 },
    createEvent: { limit: Math.round(40 * scale), windowMs: 60 * 60 * 1000 }
  };
}

function emailProviderConfig() {
  const key = env('RESEND_API_KEY');
  const transport = env('EMAIL_TRANSPORT').toLowerCase();
  const from = env('EMAIL_FROM') || 'GATHER <onboarding@resend.dev>';
  const base = (env('RESEND_API_BASE_URL') || 'https://api.resend.com').replace(/\/+$/, '');
  const timeoutMs = Math.max(1000, Math.min(30000, parseInt(env('EMAIL_TIMEOUT_MS'), 10) || 8000));
  if (transport === 'capture') return { mode: 'capture' };
  if (key) return { mode: 'resend', key: key, from: from, base: base, timeoutMs: timeoutMs };
  /* no key in a deployed runtime: report an error instead of pretending the email was sent */
  if (isDeployedRuntime()) return { mode: 'unconfigured' };
  /* local development / tests without a key: capture to the database + console */
  return { mode: 'capture' };
}

function moderatorEmails() {
  return env('MODERATOR_EMAILS').split(',').map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean);
}

module.exports = {
  DEFAULT_NOTIFY_EMAILS: DEFAULT_NOTIFY_EMAILS,
  env: env,
  databaseUrl: databaseUrl,
  isVercel: isVercel,
  isDeployedRuntime: isDeployedRuntime,
  notifyEmails: notifyEmails,
  sessionTtlDays: sessionTtlDays,
  rateLimits: rateLimits,
  emailProviderConfig: emailProviderConfig,
  moderatorEmails: moderatorEmails
};
