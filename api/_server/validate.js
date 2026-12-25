'use strict';

/* GATHER - server-side validation. Every check mirrors the browser checks but is authoritative. */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_KINDS = ['host-guide'];
const LANGS = ['en', 'fr', 'ar'];

function isUuid(v) { return typeof v === 'string' && UUID_RE.test(v); }

function text(v) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
}

function intIn(v, min, max) {
  let n;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) n = Number(v.trim());
  else return null;
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

function validEmail(v) {
  const e = text(v).toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

function validateRegister(body) {
  const fields = {};
  const name = text(body.name);
  if (name.length < 2 || name.length > 60) fields.name = 'invalid';
  const email = validEmail(body.email);
  if (!email) fields.email = 'invalid';
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 8 || password.length > 200) fields.password = 'invalid';
  let role = body.role === undefined || body.role === null || body.role === '' ? 'member' : body.role;
  if (role === 'moderator') { fields.role = 'invite_only'; role = ''; }
  else if (role !== 'member' && role !== 'host') { fields.role = 'invalid'; role = ''; }
  return {
    ok: Object.keys(fields).length === 0,
    fields: fields,
    value: { name: name, email: email, password: password, role: role }
  };
}

function validateLogin(body) {
  const fields = {};
  const email = validEmail(body.email);
  if (!email) fields.email = 'invalid';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password) fields.password = 'invalid';
  return { ok: Object.keys(fields).length === 0, fields: fields, value: { email: email || '', password: password } };
}

function validateEvent(body) {
  const fields = {};
  const sport = text(body.sport);
  if (sport.length < 2 || sport.length > 40) fields.sport = 'invalid';
  const title = text(body.title);
  if (title.length < 2 || title.length > 80) fields.title = 'invalid';
  const desc = text(body.desc);
  if (desc.length > 140) fields.desc = 'invalid';
  const day = intIn(body.day, 0, 6);
  if (day === null) fields.day = 'invalid';
  const time = text(body.time);
  if (time.length < 1 || time.length > 16) fields.time = 'invalid';
  const place = text(body.place);
  if (place.length < 2 || place.length > 60) fields.place = 'invalid';
  const org = text(body.org);
  if (org.length < 2 || org.length > 40) fields.org = 'invalid';
  const cap = intIn(body.cap, 2, 200);
  if (cap === null) fields.cap = 'invalid';
  return {
    ok: Object.keys(fields).length === 0,
    fields: fields,
    value: { sport: sport, title: title, desc: desc, day: day, time: time, place: place, org: org, cap: cap }
  };
}

function validateEmailRequest(body) {
  const fields = {};
  const kind = body.kind === undefined || body.kind === null || body.kind === '' ? 'host-guide' : String(body.kind);
  if (EMAIL_KINDS.indexOf(kind) === -1) fields.kind = 'invalid';
  const email = validEmail(body.email);
  if (!email) fields.email = 'invalid';
  const note = text(body.note);
  if (note.length > 500) fields.note = 'invalid';
  const page = text(body.page).slice(0, 300);
  const lang = LANGS.indexOf(body.lang) !== -1 ? body.lang : 'en';
  return {
    ok: Object.keys(fields).length === 0,
    fields: fields,
    value: { kind: kind, email: email || '', note: note, lang: lang, page: page }
  };
}

function validateJoin(body) {
  const fields = {};
  const waitlist = body.waitlist === true;
  let seats = 1;
  if (!waitlist) {
    const n = intIn(body.seats === undefined ? 1 : body.seats, 1, 12);
    if (n === null) fields.seats = 'invalid';
    else seats = n;
  }
  return { ok: Object.keys(fields).length === 0, fields: fields, value: { seats: seats, waitlist: waitlist } };
}

module.exports = {
  EMAIL_KINDS: EMAIL_KINDS,
  isUuid: isUuid,
  validEmail: validEmail,
  validateRegister: validateRegister,
  validateLogin: validateLogin,
  validateEvent: validateEvent,
  validateEmailRequest: validateEmailRequest,
  validateJoin: validateJoin
};
