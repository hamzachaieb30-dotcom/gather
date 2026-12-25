'use strict';

/* GATHER - password hashing and server-side sessions.
   Passwords: scrypt with a random per-user salt (stored as scrypt$N$r$p$salt$hash).
   Sessions: random 256-bit tokens; only their SHA-256 digest is stored in the database.
   The browser gets the raw token in an HttpOnly, SameSite=Lax cookie (Secure on HTTPS). */

const crypto = require('node:crypto');
const { promisify } = require('node:util');
const config = require('./config');
const { HttpError, parseCookies, isSecureRequest } = require('./http');

const scryptAsync = promisify(crypto.scrypt);
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };
const COOKIE_NAME = 'gather_session';
const SESSION_SECONDS = config.sessionTtlDays() * 24 * 60 * 60;

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function b64url(buffer) {
  return Buffer.from(buffer).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function scryptOptions(overrides) {
  const o = Object.assign({}, SCRYPT, overrides || {});
  return { N: o.N, r: o.r, p: o.p, maxmem: o.maxmem };
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scryptAsync(String(password), salt, SCRYPT.keylen, scryptOptions());
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), Buffer.from(derived).toString('base64')].join('$');
}

async function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]), r = Number(parts[2]), p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  if (N < 1024 || N > 1048576 || r < 1 || r > 32 || p < 1 || p > 16) return false;
  let salt, expected;
  try { salt = Buffer.from(parts[4], 'base64'); expected = Buffer.from(parts[5], 'base64'); } catch (e) { return false; }
  if (!salt.length || expected.length < 16 || expected.length > 128) return false;
  try {
    const derived = await scryptAsync(String(password), salt, expected.length, scryptOptions({ N: N, r: r, p: p }));
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch (e) {
    return false;
  }
}

/* equalises timing for unknown email addresses on login */
let dummyHashPromise = null;
function dummyVerify(password) {
  if (!dummyHashPromise) dummyHashPromise = hashPassword('gather-timing-pad-3f9c1a');
  return dummyHashPromise.then(function (stored) { return verifyPassword(password, stored); }).then(function () { return false; });
}

function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : (row.created_at || null)
  };
}

async function createSession(db, userId) {
  const token = b64url(crypto.randomBytes(32));
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_SECONDS * 1000);
  await db.query('DELETE FROM sessions WHERE expires_at < now()');
  await db.query(
    'INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)',
    [crypto.randomUUID(), userId, sha256Hex(token), expiresAt.toISOString()]
  );
  return { token: token, maxAgeSec: SESSION_SECONDS, expiresAt: expiresAt.toISOString() };
}

function cookieHeader(req, value, maxAgeSec) {
  const parts = [COOKIE_NAME + '=' + value, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=' + maxAgeSec];
  if (maxAgeSec <= 0) parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function sessionCookie(req, token) {
  return cookieHeader(req, token, SESSION_SECONDS);
}

function clearSessionCookie(req) {
  return cookieHeader(req, '', 0);
}

function tokenFromRequest(req) {
  const cookies = parseCookies(req);
  const token = cookies[COOKIE_NAME];
  return typeof token === 'string' && token.length >= 20 && token.length <= 200 ? token : '';
}

async function getAuth(db, req) {
  const token = tokenFromRequest(req);
  if (!token) return null;
  const result = await db.query(
    'SELECT u.id, u.name, u.email, u.role, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()',
    [sha256Hex(token)]
  );
  return result.rows && result.rows[0] ? publicUser(result.rows[0]) : null;
}

async function requireAuth(db, req) {
  const user = await getAuth(db, req);
  if (!user) throw new HttpError(401, 'auth_required', 'Please log in to continue.');
  return user;
}

async function destroySession(db, req) {
  const token = tokenFromRequest(req);
  if (!token) return;
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [sha256Hex(token)]);
}

module.exports = {
  COOKIE_NAME: COOKIE_NAME,
  hashPassword: hashPassword,
  verifyPassword: verifyPassword,
  dummyVerify: dummyVerify,
  publicUser: publicUser,
  createSession: createSession,
  sessionCookie: sessionCookie,
  clearSessionCookie: clearSessionCookie,
  getAuth: getAuth,
  requireAuth: requireAuth,
  destroySession: destroySession
};
