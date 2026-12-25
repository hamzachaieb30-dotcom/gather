'use strict';

/* Shared helpers for the API tests: an ephemeral local server + cookie-aware fetch client. */

const http = require('node:http');
const path = require('node:path');

process.env.PGLITE_DATA_DIR = 'memory://';
process.env.EMAIL_TRANSPORT = 'capture';
process.env.RATE_LIMIT_SCALE = '100';
process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = '0';

const { handle } = require('../api/_server/app');
const { closeDb } = require('../api/_server/db');
const { resetRateLimits } = require('../api/_server/rate');

async function startServer() {
  const server = http.createServer(function (req, res) {
    Promise.resolve(handle(req, res)).catch(function (err) {
      console.error('test server error', err);
      res.statusCode = 500;
      res.end('{"error":{"code":"crash"}}');
    });
  });
  await new Promise(function (resolve) { server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;
  return {
    base: base,
    close: function () {
      return new Promise(function (resolve) { server.close(function () { resolve(); }); });
    }
  };
}

/* Very small cookie jar: one client = one browser profile. */
function createClient(base) {
  const jar = new Map();
  async function request(method, apiPath, options) {
    const opts = options || {};
    const headers = Object.assign({}, opts.headers || {});
    if (jar.size) {
      headers.Cookie = Array.from(jar.entries()).map(function (e) { return e[0] + '=' + e[1]; }).join('; ');
    }
    let body;
    if (opts.body !== undefined) {
      if (typeof opts.body === 'string') body = opts.body;
      else { body = JSON.stringify(opts.body); headers['Content-Type'] = 'application/json'; }
    }
    if (!headers.Origin) headers.Origin = base;
    const res = await fetch(base + apiPath, { method: method, headers: headers, body: body });
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    setCookies.forEach(function (sc) {
      const pair = sc.split(';')[0];
      const i = pair.indexOf('=');
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      if (!value || /Max-Age=0/i.test(sc)) jar.delete(name);
      else jar.set(name, value);
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
    return { status: res.status, json: json, text: text, headers: res.headers, setCookies: setCookies };
  }
  return {
    jar: jar,
    get: function (p, o) { return request('GET', p, o); },
    post: function (p, body, o) { return request('POST', p, Object.assign({ body: body === undefined ? {} : body }, o || {})); },
    patch: function (p, body, o) { return request('PATCH', p, Object.assign({ body: body === undefined ? {} : body }, o || {})); },
    del: function (p, o) { return request('DELETE', p, o); },
    request: request
  };
}

module.exports = { startServer: startServer, createClient: createClient, closeDb: closeDb, resetRateLimits: resetRateLimits };
