'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startServer, createClient, closeDb, resetRateLimits } = require('./helpers');

let server;
let alex, sam, anon;

const PASSWORD = 'sports-club-42';

test.before(async function () {
  server = await startServer();
  alex = createClient(server.base);
  sam = createClient(server.base);
  anon = createClient(server.base);
});

test.after(async function () {
  await server.close();
  await closeDb();
});

test('health check reports the database and email mode', async function () {
  const res = await anon.get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.database, 'pglite-local');
  assert.equal(res.json.databaseProvider, 'pglite');
  assert.equal(res.json.email, 'capture');
});

test('starts with no sample matches', async function () {
  const res = await anon.get('/api/events');
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.events, []);
  assert.equal(res.json.stats.games, 0);
  assert.equal(res.json.stats.players, 0);
});

test('registration validates input and rejects self-serve moderator accounts', async function () {
  let res = await anon.post('/api/auth/register', { name: 'A', email: 'nope', password: '123' });
  assert.equal(res.status, 400);
  assert.equal(res.json.error.code, 'validation');
  assert.ok(res.json.error.fields.name);
  assert.ok(res.json.error.fields.email);
  assert.ok(res.json.error.fields.password);

  res = await anon.post('/api/auth/register', { name: 'Mallory', email: 'm@example.com', password: PASSWORD, role: 'moderator' });
  assert.equal(res.status, 400);
  assert.equal(res.json.error.fields.role, 'invite_only');
});

test('register creates an account, hashed password and HttpOnly session cookie', async function () {
  const res = await alex.post('/api/auth/register', { name: 'Alex Rivera', email: 'Alex@Example.com', password: PASSWORD, role: 'host' });
  assert.equal(res.status, 201);
  assert.equal(res.json.user.name, 'Alex Rivera');
  assert.equal(res.json.user.email, 'alex@example.com');
  assert.equal(res.json.user.role, 'host');
  assert.equal(res.json.user.password, undefined);
  assert.equal(res.json.user.password_hash, undefined);
  const sc = res.setCookies.join('\n');
  assert.match(sc, /gather_session=/);
  assert.match(sc, /HttpOnly/);
  assert.match(sc, /SameSite=Lax/);
  assert.match(sc, /Path=\//);
  assert.doesNotMatch(sc, /Secure/) /* local http */;

  const me = await alex.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.json.user.email, 'alex@example.com');
});

test('duplicate email is rejected regardless of letter case', async function () {
  const res = await anon.post('/api/auth/register', { name: 'Other Alex', email: 'ALEX@example.com', password: PASSWORD });
  assert.equal(res.status, 409);
  assert.equal(res.json.error.code, 'email_taken');
});

test('login rejects bad credentials and accepts the real password', async function () {
  let res = await sam.post('/api/auth/login', { email: 'alex@example.com', password: 'wrong-password' });
  assert.equal(res.status, 401);
  assert.equal(res.json.error.code, 'invalid_credentials');

  res = await sam.post('/api/auth/login', { email: 'missing@example.com', password: PASSWORD });
  assert.equal(res.status, 401);
  assert.equal(res.json.error.code, 'invalid_credentials');

  res = await sam.post('/api/auth/login', { email: 'alex@example.com', password: PASSWORD });
  assert.equal(res.status, 200);
  assert.equal(res.json.user.email, 'alex@example.com');
});

test('second account registers and is visible to the first through shared data', async function () {
  const res = await sam.post('/api/auth/register', { name: 'Sam Okafor', email: 'sam@example.com', password: PASSWORD });
  assert.equal(res.status, 201);
  assert.equal(res.json.user.role, 'member');
  const ev = await alex.get('/api/events');
  assert.equal(ev.json.stats.players, 2);
});

test('event creation requires login and validates fields', async function () {
  let res = await anon.post('/api/events', { sport: 'Football', title: 'Test', day: 1, time: '18:00', place: 'Park', org: 'Anon', cap: 10 });
  assert.equal(res.status, 401);
  assert.equal(res.json.error.code, 'auth_required');

  res = await alex.post('/api/events', { sport: '', title: 'x', day: 9, time: '', place: '', org: '', cap: 999 });
  assert.equal(res.status, 400);
  assert.equal(res.json.error.code, 'validation');
  ['sport', 'title', 'day', 'time', 'place', 'org', 'cap'].forEach(function (k) { assert.ok(res.json.error.fields[k], k); });
});

let footballId;

test('an event created by one account is listed for everyone', async function () {
  const created = await alex.post('/api/events', {
    sport: 'Football', title: 'Five-a-side at the cages', desc: 'Bibs provided', day: 2, time: '19:00',
    place: 'Old Trafford Community Pitch', org: 'Alex', cap: 10
  });
  assert.equal(created.status, 201);
  footballId = created.json.event.id;
  assert.equal(created.json.event.isMine, true);
  assert.equal(created.json.event.taken, 0);
  assert.equal(created.json.event.org, 'Alex');
  assert.ok(!('owner_id' in created.json.event));
  assert.ok(!('email' in created.json.event));

  const seenBySam = await sam.get('/api/events');
  assert.equal(seenBySam.json.events.length, 1);
  assert.equal(seenBySam.json.events[0].title, 'Five-a-side at the cages');
  assert.equal(seenBySam.json.events[0].isMine, false);
  assert.equal(seenBySam.json.stats.games, 1);

  /* anonymous visitors also see it */
  const seenAnon = await anon.get('/api/events');
  assert.equal(seenAnon.json.events.length, 1);
  assert.equal(seenAnon.json.events[0].isMine, false);
});

test('only the owner can update or delete an event', async function () {
  let res = await anon.patch('/api/events/' + footballId, { title: 'Hijacked' });
  assert.equal(res.status, 401);

  res = await sam.patch('/api/events/' + footballId, { title: 'Hijacked' });
  assert.equal(res.status, 403);
  assert.equal(res.json.error.code, 'not_owner');

  res = await sam.del('/api/events/' + footballId);
  assert.equal(res.status, 403);

  res = await alex.patch('/api/events/' + footballId, { title: 'Five-a-side at the cages (moved)', day: 4, time: '20:00' });
  assert.equal(res.status, 200);
  assert.equal(res.json.event.title, 'Five-a-side at the cages (moved)');
  assert.equal(res.json.event.day, 4);
  assert.equal(res.json.event.time, '20:00');
  assert.equal(res.json.event.place, 'Old Trafford Community Pitch');

  const after = await sam.get('/api/events/' + footballId);
  assert.equal(after.json.event.title, 'Five-a-side at the cages (moved)');
  assert.equal(after.json.event.isMine, false);

  res = await alex.patch('/api/events/' + footballId, { cap: 1 });
  assert.equal(res.status, 400);
  assert.ok(res.json.error.fields.cap);
});

test('joining and waitlisting are shared and seat-safe', async function () {
  let res = await anon.post('/api/events/' + footballId + '/join', { seats: 1 });
  assert.equal(res.status, 401);

  res = await sam.post('/api/events/' + footballId + '/join', { seats: 3 });
  assert.equal(res.status, 200);
  assert.equal(res.json.event.taken, 3);
  assert.equal(res.json.event.mine.joinedSeats, 3);

  const seenByAlex = await alex.get('/api/events/' + footballId);
  assert.equal(seenByAlex.json.event.taken, 3);
  assert.equal(seenByAlex.json.event.mine.joinedSeats, 0);

  res = await sam.post('/api/events/' + footballId + '/join', { seats: 1 });
  assert.equal(res.status, 409);
  assert.equal(res.json.error.code, 'already_joined');

  res = await alex.post('/api/events/' + footballId + '/join', { seats: 8 });
  assert.equal(res.status, 409);
  assert.equal(res.json.error.code, 'not_enough_spots');
  assert.equal(res.json.error.available, 7);

  res = await alex.post('/api/events/' + footballId + '/join', { seats: 13 });
  assert.equal(res.status, 400);
  assert.ok(res.json.error.fields.seats);

  /* alex fills the remaining 7 */
  res = await alex.post('/api/events/' + footballId + '/join', { seats: 7 });
  assert.equal(res.status, 200);
  assert.equal(res.json.event.taken, 10);
  assert.equal(res.json.event.mine.joinedSeats, 7);

  /* third account tries to join when full */
  const priya = createClient(server.base);
  const reg = await priya.post('/api/auth/register', { name: 'Priya Shah', email: 'priya@example.com', password: PASSWORD });
  assert.equal(reg.status, 201);

  res = await priya.post('/api/events/' + footballId + '/join', { seats: 1 });
  assert.equal(res.status, 409);
  assert.equal(res.json.error.code, 'not_enough_spots');

  res = await priya.post('/api/events/' + footballId + '/join', { waitlist: true });
  assert.equal(res.status, 200);
  assert.equal(res.json.event.waitlistCount, 1);
  assert.equal(res.json.event.mine.waitlisted, true);
  assert.equal(res.json.event.taken, 10);

  res = await priya.post('/api/events/' + footballId + '/join', { waitlist: true });
  assert.equal(res.status, 409);
  assert.equal(res.json.error.code, 'already_waitlisted');

  const seenBySam = await sam.get('/api/events/' + footballId);
  assert.equal(seenBySam.json.event.waitlistCount, 1);
  assert.equal(seenBySam.json.event.taken, 10);

  /* sam leaves, freeing 3 seats; priya's waitlist entry stays until she joins */
  res = await sam.del('/api/events/' + footballId + '/join');
  assert.equal(res.status, 200);
  assert.equal(res.json.event.taken, 7);
  assert.equal(res.json.event.mine.joinedSeats, 0);

  res = await priya.post('/api/events/' + footballId + '/join', { waitlist: true });
  assert.equal(res.status, 409, 'waitlisted users must leave the waitlist before joining');
  res = await priya.del('/api/events/' + footballId + '/join');
  assert.equal(res.status, 200);
  assert.equal(res.json.event.mine.waitlisted, false);
  res = await priya.post('/api/events/' + footballId + '/join', { seats: 2 });
  assert.equal(res.status, 200);
  assert.equal(res.json.event.taken, 9);
});

test('an owner can publish at most 12 games', async function () {
  for (let i = 0; i < 11; i++) {
    const res = await alex.post('/api/events', { sport: 'Tennis', title: 'Court ' + i, day: i % 7, time: '10:00', place: 'Park courts', org: 'Alex', cap: 4 });
    assert.equal(res.status, 201, 'event ' + i);
  }
  const over = await alex.post('/api/events', { sport: 'Tennis', title: 'Court 12', day: 0, time: '10:00', place: 'Park courts', org: 'Alex', cap: 4 });
  assert.equal(over.status, 409);
  assert.equal(over.json.error.code, 'limit_reached');

  /* another account still has its own allowance */
  const samEv = await sam.post('/api/events', { sport: 'Basketball', title: 'Sam pickup', day: 5, time: '17:30', place: 'Rec centre', org: 'Sam', cap: 12 });
  assert.equal(samEv.status, 201);
});

test('cross-site and non-JSON state-changing requests are refused', async function () {
  let res = await anon.request('POST', '/api/auth/login', { body: { email: 'alex@example.com', password: PASSWORD }, headers: { Origin: 'https://evil.example' } });
  assert.equal(res.status, 403);
  assert.equal(res.json.error.code, 'bad_origin');

  res = await anon.request('POST', '/api/auth/login', { body: JSON.stringify({ email: 'alex@example.com', password: PASSWORD }), headers: { 'Content-Type': 'text/plain' } });
  assert.equal(res.status, 415);

  res = await anon.request('POST', '/api/auth/login', { body: '{not json', headers: { 'Content-Type': 'application/json' } });
  assert.equal(res.status, 400);
  assert.equal(res.json.error.code, 'invalid_json');
});

test('email request is captured for both cofounders with the requester address (capture mode)', async function () {
  let res = await anon.post('/api/email-request', { email: 'nope', kind: 'host-guide' });
  assert.equal(res.status, 400);
  assert.ok(res.json.error.fields.email);

  res = await anon.post('/api/email-request', { email: 'coach@example.com', kind: 'host-guide', lang: 'fr', page: '/#host', note: 'U12 girls team' });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { ok: true });

  const outbox = globalThis.__gatherEmailOutbox;
  assert.equal(outbox.length, 1);
  const mail = outbox[0];
  assert.deepEqual(mail.to, ['hamzachaieb30@gmail.com', 'addedahmed0@gmail.com']);
  assert.equal(mail.replyTo, 'coach@example.com');
  assert.match(mail.subject, /coach@example\.com/);
  assert.match(mail.text, /Send to: coach@example\.com/);
  assert.match(mail.text, /U12 girls team/);
  assert.match(mail.text, /Language: fr/);
  assert.match(mail.html, /coach@example\.com/);
  assert.doesNotMatch(mail.html, /<script/i);
});

test('signed-in email request records the account and escapes HTML', async function () {
  const res = await alex.post('/api/email-request', { email: 'alex@example.com', kind: 'host-guide', note: '<img src=x onerror=alert(1)>', page: '/#host' });
  assert.equal(res.status, 200);
  const mail = globalThis.__gatherEmailOutbox[globalThis.__gatherEmailOutbox.length - 1];
  assert.match(mail.text, /Account: Alex Rivera <alex@example\.com>/);
  assert.doesNotMatch(mail.html, /<img src=x/);
  assert.match(mail.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(mail.text, /<img src=x onerror=alert\(1\)>/);
});

test('Resend transport posts to the provider with the server-side key only', async function () {
  const received = [];
  const mock = http.createServer(function (req, res) {
    const chunks = [];
    req.on('data', function (c) { chunks.push(c); });
    req.on('end', function () {
      received.push({ url: req.url, method: req.method, auth: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
      res.setHeader('Content-Type', 'application/json');
      if (req.headers.authorization !== 'Bearer re_test_key_123') { res.statusCode = 401; res.end(JSON.stringify({ message: 'bad key' })); return; }
      res.statusCode = 200;
      res.end(JSON.stringify({ id: 'email_mock_1' }));
    });
  });
  await new Promise(function (resolve) { mock.listen(0, '127.0.0.1', resolve); });
  const prev = { key: process.env.RESEND_API_KEY, base: process.env.RESEND_API_BASE_URL, transport: process.env.EMAIL_TRANSPORT, from: process.env.EMAIL_FROM };
  process.env.RESEND_API_KEY = 're_test_key_123';
  process.env.RESEND_API_BASE_URL = 'http://127.0.0.1:' + mock.address().port + '/';
  delete process.env.EMAIL_TRANSPORT;
  process.env.EMAIL_FROM = 'GATHER <hello@gather.example>';
  try {
    const res = await sam.post('/api/email-request', { email: 'player@example.com', kind: 'host-guide', lang: 'ar' });
    assert.equal(res.status, 200);
    assert.equal(received.length, 1);
    assert.equal(received[0].url, '/emails');
    assert.equal(received[0].method, 'POST');
    assert.equal(received[0].auth, 'Bearer re_test_key_123');
    assert.deepEqual(received[0].body.to, ['hamzachaieb30@gmail.com', 'addedahmed0@gmail.com']);
    assert.equal(received[0].body.from, 'GATHER <hello@gather.example>');
    assert.equal(received[0].body.reply_to, 'player@example.com');
    assert.match(received[0].body.text, /player@example\.com/);
    assert.match(received[0].body.html, /player@example\.com/);

    /* provider failure surfaces as a clear 502 */
    process.env.RESEND_API_KEY = 're_wrong_key';
    const failed = await sam.post('/api/email-request', { email: 'player2@example.com', kind: 'host-guide' });
    assert.equal(failed.status, 502);
    assert.equal(failed.json.error.code, 'email_send_failed');
    assert.doesNotMatch(failed.text, /re_wrong_key|re_test_key/);
  } finally {
    restore('RESEND_API_KEY', prev.key);
    restore('RESEND_API_BASE_URL', prev.base);
    restore('EMAIL_TRANSPORT', prev.transport);
    restore('EMAIL_FROM', prev.from);
    await new Promise(function (resolve) { mock.close(resolve); });
  }
});

test('deployed runtime without a Resend key reports email as not configured', async function () {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevKey = process.env.RESEND_API_KEY;
  const prevTransport = process.env.EMAIL_TRANSPORT;
  process.env.NODE_ENV = 'production';
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_TRANSPORT;
  try {
    const res = await anon.post('/api/email-request', { email: 'coach@example.com', kind: 'host-guide' });
    assert.equal(res.status, 503);
    assert.equal(res.json.error.code, 'email_not_configured');
    assert.doesNotMatch(res.text, /RESEND|API_KEY|re_/);
  } finally {
    restore('NODE_ENV', prevNodeEnv);
    restore('RESEND_API_KEY', prevKey);
    restore('EMAIL_TRANSPORT', prevTransport);
  }
});

test('logout destroys the session server-side', async function () {
  const before = await sam.get('/api/auth/me');
  assert.equal(before.json.user.email, 'sam@example.com');
  const res = await sam.post('/api/auth/logout', {});
  assert.equal(res.status, 200);
  const after = await sam.get('/api/auth/me');
  assert.equal(after.json.user, null);
  const join = await sam.post('/api/events/' + footballId + '/join', { seats: 1 });
  assert.equal(join.status, 401);
});

test('moderator role is only granted through MODERATOR_EMAILS', async function () {
  const prev = process.env.MODERATOR_EMAILS;
  process.env.MODERATOR_EMAILS = 'lead@example.com';
  try {
    const client = createClient(server.base);
    const res = await client.post('/api/auth/register', { name: 'Lead Moderator', email: 'lead@example.com', password: PASSWORD, role: 'member' });
    assert.equal(res.status, 201);
    assert.equal(res.json.user.role, 'moderator');
  } finally {
    restore('MODERATOR_EMAILS', prev);
  }
});

test('unknown routes and methods answer JSON errors', async function () {
  let res = await anon.get('/api/nope');
  assert.equal(res.status, 404);
  assert.equal(res.json.error.code, 'not_found');
  res = await anon.del('/api/events');
  assert.equal(res.status, 405);
  assert.equal(res.json.error.code, 'method_not_allowed');
});

function restore(name, value) {
  if (value === undefined) delete process.env[name]; else process.env[name] = value;
}
