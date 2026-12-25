'use strict';

/* GATHER - API router. One handler serves every /api route, locally (scripts/dev-server.js)
   and on Vercel (api/index.js + rewrite of /api/* to /api). */

const crypto = require('node:crypto');
const config = require('./config');
const {
  HttpError, sendJson, sendError, readJsonBody, assertSameOrigin, clientIp, pathnameOf
} = require('./http');
const { getDb } = require('./db');
const { checkRateLimit } = require('./rate');
const {
  hashPassword, verifyPassword, dummyVerify, publicUser,
  createSession, sessionCookie, clearSessionCookie, getAuth, requireAuth, destroySession
} = require('./auth');
const V = require('./validate');
const eventsService = require('./events');
const emailService = require('./email');

const routes = [];

function route(method, pattern, handler) {
  const keys = [];
  const source = '^' + pattern.replace(/:([a-zA-Z]+)/g, function (m, key) {
    keys.push(key);
    return '([^/]+)';
  }) + '$';
  routes.push({ method: method, re: new RegExp(source), keys: keys, handler: handler });
}

function validationError(fields) {
  return new HttpError(400, 'validation', 'Please check the highlighted fields.', { fields: fields });
}

/* ---------------- health ---------------- */

route('GET', '/health', async function (ctx) {
  await ctx.db.query('SELECT 1');
  const cfg = config.emailProviderConfig();
  sendJson(ctx.res, 200, {
    ok: true,
    database: ctx.db.kind === 'postgres' ? 'postgres' : 'pglite-local',
    databaseProvider: ctx.db.provider || (ctx.db.kind === 'postgres' ? 'postgres' : 'pglite'),
    email: cfg.mode === 'unconfigured' ? 'not_configured' : (cfg.mode === 'capture' ? 'capture' : 'configured')
  });
});

/* ---------------- auth ---------------- */

route('POST', '/auth/register', async function (ctx) {
  checkRateLimit('register:' + ctx.ip, config.rateLimits().register);
  const body = await ctx.body();
  const v = V.validateRegister(body);
  if (!v.ok) throw validationError(v.fields);
  const db = ctx.db;
  const existing = await db.query('SELECT id FROM users WHERE email_normalized = $1', [v.value.email]);
  if (existing.rows && existing.rows.length) {
    throw new HttpError(409, 'email_taken', 'An account with this email already exists. Log in instead.');
  }
  /* Moderator accounts are invite-only: an email listed in MODERATOR_EMAILS is promoted on sign-up. */
  const role = config.moderatorEmails().indexOf(v.value.email) !== -1 ? 'moderator' : v.value.role;
  const passwordHash = await hashPassword(v.value.password);
  const id = crypto.randomUUID();
  try {
    await db.query(
      'INSERT INTO users (id, name, email, email_normalized, password_hash, role) VALUES ($1, $2, $3, $4, $5, $6)',
      [id, v.value.name, v.value.email, v.value.email, passwordHash, role]
    );
  } catch (err) {
    if (err && err.code === '23505') {
      throw new HttpError(409, 'email_taken', 'An account with this email already exists. Log in instead.');
    }
    throw err;
  }
  const row = (await db.query('SELECT id, name, email, role, created_at FROM users WHERE id = $1', [id])).rows[0];
  const session = await createSession(db, id);
  sendJson(ctx.res, 201, { user: publicUser(row) }, { 'Set-Cookie': sessionCookie(ctx.req, session.token) });
});

route('POST', '/auth/login', async function (ctx) {
  checkRateLimit('login:' + ctx.ip, config.rateLimits().login);
  const body = await ctx.body();
  const v = V.validateLogin(body);
  if (!v.ok) throw validationError(v.fields);
  const db = ctx.db;
  const row = ((await db.query('SELECT * FROM users WHERE email_normalized = $1', [v.value.email])).rows || [])[0];
  let ok = false;
  if (row) ok = await verifyPassword(v.value.password, row.password_hash);
  else await dummyVerify(v.value.password);
  if (!ok) throw new HttpError(401, 'invalid_credentials', 'Email or password is incorrect.');
  const session = await createSession(db, row.id);
  sendJson(ctx.res, 200, { user: publicUser(row) }, { 'Set-Cookie': sessionCookie(ctx.req, session.token) });
});

route('POST', '/auth/logout', async function (ctx) {
  await destroySession(ctx.db, ctx.req);
  sendJson(ctx.res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie(ctx.req) });
});

route('GET', '/auth/me', async function (ctx) {
  const user = await getAuth(ctx.db, ctx.req);
  sendJson(ctx.res, 200, { user: user || null });
});

/* ---------------- events ---------------- */

route('GET', '/events', async function (ctx) {
  const viewer = await getAuth(ctx.db, ctx.req);
  const out = await eventsService.listEvents(ctx.db, viewer ? viewer.id : null);
  sendJson(ctx.res, 200, { events: out.events, stats: out.stats });
});

route('POST', '/events', async function (ctx) {
  const user = await requireAuth(ctx.db, ctx.req);
  checkRateLimit('create-event:' + user.id, config.rateLimits().createEvent);
  const body = await ctx.body();
  const event = await eventsService.createEvent(ctx.db, user.id, body);
  sendJson(ctx.res, 201, { event: event });
});

route('GET', '/events/:id', async function (ctx) {
  const viewer = await getAuth(ctx.db, ctx.req);
  const event = await eventsService.getEvent(ctx.db, ctx.params.id, viewer ? viewer.id : null);
  sendJson(ctx.res, 200, { event: event });
});

route('PATCH', '/events/:id', async function (ctx) {
  const user = await requireAuth(ctx.db, ctx.req);
  const body = await ctx.body();
  const event = await eventsService.updateEvent(ctx.db, ctx.params.id, user.id, body);
  sendJson(ctx.res, 200, { event: event });
});

route('DELETE', '/events/:id', async function (ctx) {
  const user = await requireAuth(ctx.db, ctx.req);
  const result = await eventsService.deleteEvent(ctx.db, ctx.params.id, user.id);
  sendJson(ctx.res, 200, result);
});

route('POST', '/events/:id/join', async function (ctx) {
  const user = await requireAuth(ctx.db, ctx.req);
  const body = await ctx.body();
  const v = V.validateJoin(body);
  if (!v.ok) throw validationError(v.fields);
  const event = v.value.waitlist
    ? await eventsService.joinWaitlist(ctx.db, ctx.params.id, user.id)
    : await eventsService.joinEvent(ctx.db, ctx.params.id, user.id, v.value.seats);
  sendJson(ctx.res, 200, { event: event });
});

route('DELETE', '/events/:id/join', async function (ctx) {
  const user = await requireAuth(ctx.db, ctx.req);
  const event = await eventsService.leaveEvent(ctx.db, ctx.params.id, user.id);
  sendJson(ctx.res, 200, { event: event });
});

/* ---------------- email requests ---------------- */

route('POST', '/email-request', async function (ctx) {
  const body = await ctx.body();
  checkRateLimit('email:' + ctx.ip, config.rateLimits().email);
  const v = V.validateEmailRequest(body);
  if (!v.ok) throw validationError(v.fields);
  const user = await getAuth(ctx.db, ctx.req);
  await emailService.processEmailRequest(ctx.db, {
    kind: v.value.kind,
    email: v.value.email,
    note: v.value.note,
    lang: v.value.lang,
    page: v.value.page,
    user: user
  });
  sendJson(ctx.res, 200, { ok: true });
});

/* ---------------- dispatch ---------------- */

async function handle(req, res) {
  try {
    const pathname = pathnameOf(req);
    if (!/^\/api(?:\/|$)/.test(pathname)) throw new HttpError(404, 'not_found', 'Not found.');
    const method = String(req.method || 'GET').toUpperCase();

    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') assertSameOrigin(req);

    let apiPath = pathname.replace(/^\/api(?=\/|$)/, '') || '/';
    if (apiPath.length > 1) apiPath = apiPath.replace(/\/+$/, '');

    let matched = null;
    const allowed = [];
    for (let i = 0; i < routes.length; i++) {
      const r = routes[i];
      const m = apiPath.match(r.re);
      if (!m) continue;
      allowed.push(r.method);
      if (r.method === method && !matched) matched = { route: r, match: m };
    }

    if (!matched) {
      if (method === 'OPTIONS') {
        res.statusCode = 204;
        if (allowed.length) res.setHeader('Allow', allowed.concat('OPTIONS').join(', '));
        res.setHeader('Cache-Control', 'no-store');
        res.end();
        return;
      }
      if (allowed.length) {
        res.setHeader('Allow', allowed.concat('OPTIONS').join(', '));
        throw new HttpError(405, 'method_not_allowed', 'Method not allowed.');
      }
      throw new HttpError(404, 'not_found', 'Not found.');
    }

    const params = {};
    matched.route.keys.forEach(function (key, i) {
      const raw = matched.match[i + 1];
      try { params[key] = decodeURIComponent(raw); } catch (e) { params[key] = raw; }
    });

    const db = await getDb();
    let cachedBody = null;
    const ctx = {
      req: req,
      res: res,
      params: params,
      ip: clientIp(req),
      db: db,
      body: function () {
        if (!cachedBody) cachedBody = readJsonBody(req);
        return cachedBody;
      }
    };
    await matched.route.handler(ctx);
  } catch (err) {
    sendErrorResponse(req, res, err);
  }
}

function sendErrorResponse(req, res, err) {
  if (res.headersSent) {
    try { res.end(); } catch (e) { /* ignore */ }
    return;
  }
  if (err instanceof HttpError) {
    const extra = Object.assign({}, err.extra || {});
    if (err.fields) extra.fields = err.fields;
    if (err.status >= 500) {
      console.error('[gather:api]', String(req.method || 'GET'), pathnameOf(req), '->', err.status, err.code, '-', err.message);
    }
    sendError(res, err.status, err.code, err.message, extra, err.headers);
    return;
  }
  console.error('[gather:api] unhandled error on', String(req.method || 'GET'), pathnameOf(req) + ':', (err && err.stack) || err);
  sendError(res, 500, 'internal_error', 'Something went wrong on our side. Please try again.');
}

module.exports = { handle: handle, routes: routes };
