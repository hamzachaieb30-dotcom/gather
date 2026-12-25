'use strict';

/* GATHER - small HTTP toolkit shared by the API routes (works with Vercel Functions and node:http). */

const MAX_BODY_BYTES = 64 * 1024;

class HttpError extends Error {
  constructor(status, code, message, options) {
    super(message || code);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.fields = options && options.fields ? options.fields : undefined;
    this.extra = options && options.extra ? options.extra : undefined;
    this.headers = options && options.headers ? options.headers : undefined;
  }
}

function sendJson(res, status, payload, headers) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (headers) {
    Object.keys(headers).forEach(function (name) { res.setHeader(name, headers[name]); });
  }
  res.end(body);
}

function sendError(res, status, code, message, extra, headers) {
  const error = { code: code, message: message || code };
  if (extra) {
    Object.keys(extra).forEach(function (k) {
      if (extra[k] !== undefined) error[k] = extra[k];
    });
  }
  sendJson(res, status, { error: error }, headers);
}

function parseCookies(req) {
  const header = req.headers && req.headers.cookie;
  const out = {};
  if (!header) return out;
  String(header).split(';').forEach(function (part) {
    const i = part.indexOf('=');
    if (i < 1) return;
    const name = part.slice(0, i).trim();
    let value = part.slice(i + 1).trim();
    if (value.charAt(0) === '"' && value.charAt(value.length - 1) === '"') value = value.slice(1, -1);
    try { out[name] = decodeURIComponent(value); } catch (e) { out[name] = value; }
  });
  return out;
}

function isSecureRequest(req) {
  const forced = process.env.COOKIE_SECURE;
  if (forced === '1' || forced === 'true') return true;
  if (forced === '0' || forced === 'false') return false;
  const proto = String((req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  if (req.socket && req.socket.encrypted) return true;
  return false;
}

function clientIp(req) {
  const fwd = String((req.headers && req.headers['x-forwarded-for']) || '').split(',')[0].trim();
  if (fwd) return fwd;
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function headerHost(req) {
  return String((req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '').split(',')[0].trim().toLowerCase();
}

/* Cross-site request guard for state-changing requests: JSON content type is required for bodies,
   and a present Origin header must match the host serving the app. */
function assertSameOrigin(req) {
  const origin = req.headers && req.headers.origin;
  if (origin) {
    let host = '';
    try { host = new URL(origin).host.toLowerCase(); } catch (e) { host = ''; }
    if (!host || host !== headerHost(req)) {
      throw new HttpError(403, 'bad_origin', 'This request came from an unexpected origin.');
    }
  }
  const site = String((req.headers && req.headers['sec-fetch-site']) || '').toLowerCase();
  if (site && site !== 'same-origin' && site !== 'same-site' && site !== 'none') {
    throw new HttpError(403, 'bad_origin', 'This request came from an unexpected origin.');
  }
}

async function readRawBody(req) {
  if (req.body !== undefined) {
    if (req.body === null) return '';
    if (typeof req.body === 'string') return req.body;
    if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
    /* Vercel may pre-parse JSON bodies into an object */
    return { parsed: req.body };
  }
  return await new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', function (chunk) {
      if (done) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        done = true;
        reject(new HttpError(413, 'payload_too_large', 'Request body is too large.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', function () { if (!done) { done = true; resolve(Buffer.concat(chunks).toString('utf8')); } });
    req.on('error', function (err) { if (!done) { done = true; reject(err); } });
    req.on('aborted', function () { if (!done) { done = true; reject(new HttpError(400, 'request_aborted', 'Request was aborted.')); } });
  });
}

async function readJsonBody(req) {
  const raw = await readRawBody(req);
  if (raw && typeof raw === 'object' && raw.parsed !== undefined) {
    const parsed = raw.parsed;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new HttpError(400, 'invalid_json', 'Request body must be a JSON object.');
    }
    return parsed;
  }
  const text = String(raw || '').trim();
  if (!text) return {};
  const type = String((req.headers && req.headers['content-type']) || '').toLowerCase();
  if (type.indexOf('application/json') === -1) {
    throw new HttpError(415, 'unsupported_media_type', 'Requests with a body must use Content-Type: application/json.');
  }
  let parsed;
  try { parsed = JSON.parse(text); } catch (e) { throw new HttpError(400, 'invalid_json', 'Request body must be valid JSON.'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'invalid_json', 'Request body must be a JSON object.');
  }
  return parsed;
}

function queryObject(req) {
  try {
    const u = new URL(req.url || '/', 'http://localhost');
    const out = {};
    u.searchParams.forEach(function (v, k) { out[k] = v; });
    return out;
  } catch (e) { return {}; }
}

function pathnameOf(req) {
  try {
    return new URL(req.url || '/', 'http://localhost').pathname;
  } catch (e) { return '/'; }
}

module.exports = {
  HttpError: HttpError,
  sendJson: sendJson,
  sendError: sendError,
  parseCookies: parseCookies,
  isSecureRequest: isSecureRequest,
  clientIp: clientIp,
  assertSameOrigin: assertSameOrigin,
  readJsonBody: readJsonBody,
  queryObject: queryObject,
  pathnameOf: pathnameOf
};
