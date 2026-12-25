'use strict';

/* GATHER - shared events (matches) service. All data lives in Postgres; no sample rows are seeded. */

const crypto = require('node:crypto');
const { HttpError } = require('./http');
const { validateEvent, isUuid } = require('./validate');

const MAX_EVENTS_PER_OWNER = 12;

/* stable sport key for filter chips: ascii slug, or a short hash for non-latin names */
function sportKey(name) {
  const raw = String(name || '').trim();
  let base = raw.toLowerCase();
  if (base.normalize) base = base.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  base = base.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (base === 'all') base = 'sport-all';
  if (base) return base;
  let h = 0;
  for (let i = 0; i < raw.length; i++) h = ((h << 5) - h + raw.charCodeAt(i)) | 0;
  return 'sport-' + Math.abs(h).toString(36);
}

function iso(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const EVENT_SELECT = [
  'SELECT e.id, e.owner_id, e.sport, e.sport_key, e.title, e.description, e.day, e.time_label,',
  'e.place, e.capacity, e.contact_name, e.created_at, e.updated_at,',
  "COALESCE(SUM(CASE WHEN p.status = 'joined' THEN p.seats ELSE 0 END), 0)::int AS taken,",
  "COALESCE(SUM(CASE WHEN p.status = 'waitlist' THEN 1 ELSE 0 END), 0)::int AS waitlist_count",
  'FROM events e LEFT JOIN event_participants p ON p.event_id = e.id'
].join(' ');

function mapEvent(row, viewerId) {
  return {
    id: row.id,
    sport: row.sport,
    sportKey: row.sport_key,
    title: row.title,
    desc: row.description || '',
    day: Number(row.day),
    time: row.time_label,
    place: row.place,
    cap: Number(row.capacity),
    taken: Number(row.taken || 0),
    waitlistCount: Number(row.waitlist_count || 0),
    org: row.contact_name,
    isMine: !!(viewerId && row.owner_id === viewerId),
    mine: { joinedSeats: 0, waitlisted: false },
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

async function attachMine(db, events, viewerId) {
  if (!viewerId || !events.length) return events;
  const byId = new Map();
  events.forEach(function (e) { byId.set(e.id, e); });
  const res = await db.query('SELECT event_id, seats, status FROM event_participants WHERE user_id = $1', [viewerId]);
  (res.rows || []).forEach(function (p) {
    const ev = byId.get(p.event_id);
    if (!ev) return;
    if (p.status === 'joined') ev.mine.joinedSeats = Number(p.seats) || 0;
    else if (p.status === 'waitlist') ev.mine.waitlisted = true;
  });
  return events;
}

async function fetchEvent(db, id, viewerId) {
  const res = await db.query(EVENT_SELECT + ' WHERE e.id = $1 GROUP BY e.id', [id]);
  const row = res.rows && res.rows[0];
  if (!row) throw new HttpError(404, 'event_not_found', 'This game no longer exists.');
  const events = await attachMine(db, [mapEvent(row, viewerId)], viewerId);
  return events[0];
}

async function listEvents(db, viewerId) {
  const res = await db.query(EVENT_SELECT + ' GROUP BY e.id ORDER BY e.day ASC, e.created_at ASC, e.id ASC');
  const events = await attachMine(db, (res.rows || []).map(function (r) { return mapEvent(r, viewerId); }), viewerId);
  const playersRes = await db.query('SELECT COUNT(*)::int AS n FROM users');
  const players = Number((playersRes.rows && playersRes.rows[0] && playersRes.rows[0].n) || 0);
  return { events: events, stats: { games: events.length, players: players } };
}

async function getEvent(db, id, viewerId) {
  if (!isUuid(id)) throw new HttpError(404, 'event_not_found', 'This game no longer exists.');
  return await fetchEvent(db, id, viewerId);
}

function validationError(fields) {
  return new HttpError(400, 'validation', 'Please check the highlighted fields.', { fields: fields });
}

async function createEvent(db, userId, body) {
  const v = validateEvent(body);
  if (!v.ok) throw validationError(v.fields);
  const countRes = await db.query('SELECT COUNT(*)::int AS n FROM events WHERE owner_id = $1', [userId]);
  if (Number(countRes.rows[0].n) >= MAX_EVENTS_PER_OWNER) {
    throw new HttpError(409, 'limit_reached', 'You can publish up to ' + MAX_EVENTS_PER_OWNER + ' games per account.');
  }
  const id = crypto.randomUUID();
  const f = v.value;
  await db.query(
    'INSERT INTO events (id, owner_id, sport, sport_key, title, description, day, time_label, place, capacity, contact_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [id, userId, f.sport, sportKey(f.sport), f.title, f.desc, f.day, f.time, f.place, f.cap, f.org]
  );
  return await fetchEvent(db, id, userId);
}

async function updateEvent(db, id, userId, body) {
  if (!isUuid(id)) throw new HttpError(404, 'event_not_found', 'This game no longer exists.');
  const found = await db.query('SELECT * FROM events WHERE id = $1', [id]);
  const existing = found.rows && found.rows[0];
  if (!existing) throw new HttpError(404, 'event_not_found', 'This game no longer exists.');
  if (existing.owner_id !== userId) throw new HttpError(403, 'not_owner', 'Only the account that published this game can edit it.');
  const pick = function (key, fallback) { return body[key] === undefined ? fallback : body[key]; };
  const merged = {
    sport: pick('sport', existing.sport),
    title: pick('title', existing.title),
    desc: pick('desc', existing.description || ''),
    day: pick('day', existing.day),
    time: pick('time', existing.time_label),
    place: pick('place', existing.place),
    org: pick('org', existing.contact_name),
    cap: pick('cap', existing.capacity)
  };
  const v = validateEvent(merged);
  if (!v.ok) throw validationError(v.fields);
  const f = v.value;
  await db.query(
    'UPDATE events SET sport = $1, sport_key = $2, title = $3, description = $4, day = $5, time_label = $6, place = $7, capacity = $8, contact_name = $9, updated_at = now() WHERE id = $10 AND owner_id = $11',
    [f.sport, sportKey(f.sport), f.title, f.desc, f.day, f.time, f.place, f.cap, f.org, id, userId]
  );
  return await fetchEvent(db, id, userId);
}

async function deleteEvent(db, id, userId) {
  if (!isUuid(id)) throw new HttpError(404, 'event_not_found', 'This game no longer exists.');
  const found = await db.query('SELECT owner_id FROM events WHERE id = $1', [id]);
  const existing = found.rows && found.rows[0];
  if (!existing) throw new HttpError(404, 'event_not_found', 'This game no longer exists.');
  if (existing.owner_id !== userId) throw new HttpError(403, 'not_owner', 'Only the account that published this game can cancel it.');
  await db.query('DELETE FROM events WHERE id = $1', [id]);
  return { ok: true, id: id };
}

async function lockEvent(tx, id) {
  if (!isUuid(id)) throw new HttpError(404, 'event_not_found', 'This game no longer exists.');
  const res = await tx.query('SELECT id, capacity FROM events WHERE id = $1 FOR UPDATE', [id]);
  const ev = res.rows && res.rows[0];
  if (!ev) throw new HttpError(404, 'event_not_found', 'This game no longer exists.');
  return ev;
}

async function existingParticipation(tx, id, userId) {
  const res = await tx.query('SELECT status FROM event_participants WHERE event_id = $1 AND user_id = $2', [id, userId]);
  return res.rows && res.rows[0] ? res.rows[0] : null;
}

async function joinEvent(db, id, userId, seats) {
  return await db.transaction(async function (tx) {
    const ev = await lockEvent(tx, id);
    const existing = await existingParticipation(tx, id, userId);
    if (existing) {
      throw new HttpError(409, existing.status === 'joined' ? 'already_joined' : 'already_waitlisted',
        existing.status === 'joined' ? 'You are already in this game.' : 'You are already on the waitlist for this game.');
    }
    const takenRes = await tx.query("SELECT COALESCE(SUM(seats), 0)::int AS n FROM event_participants WHERE event_id = $1 AND status = 'joined'", [id]);
    const taken = Number(takenRes.rows[0].n) || 0;
    const capacity = Number(ev.capacity);
    const available = Math.max(0, capacity - taken);
    if (seats > available) {
      throw new HttpError(409, 'not_enough_spots', 'There are not enough places left in this game.', { extra: { available: available } });
    }
    await tx.query("INSERT INTO event_participants (event_id, user_id, seats, status) VALUES ($1, $2, $3, 'joined')", [id, userId, seats]);
    return await fetchEvent(tx, id, userId);
  });
}

async function joinWaitlist(db, id, userId) {
  return await db.transaction(async function (tx) {
    await lockEvent(tx, id);
    const existing = await existingParticipation(tx, id, userId);
    if (existing) {
      throw new HttpError(409, existing.status === 'joined' ? 'already_joined' : 'already_waitlisted',
        existing.status === 'joined' ? 'You are already in this game.' : 'You are already on the waitlist for this game.');
    }
    await tx.query("INSERT INTO event_participants (event_id, user_id, seats, status) VALUES ($1, $2, 0, 'waitlist')", [id, userId]);
    return await fetchEvent(tx, id, userId);
  });
}

async function leaveEvent(db, id, userId) {
  if (!isUuid(id)) throw new HttpError(404, 'event_not_found', 'This game no longer exists.');
  return await db.transaction(async function (tx) {
    await lockEvent(tx, id);
    await tx.query('DELETE FROM event_participants WHERE event_id = $1 AND user_id = $2', [id, userId]);
    return await fetchEvent(tx, id, userId);
  });
}

module.exports = {
  MAX_EVENTS_PER_OWNER: MAX_EVENTS_PER_OWNER,
  sportKey: sportKey,
  listEvents: listEvents,
  getEvent: getEvent,
  createEvent: createEvent,
  updateEvent: updateEvent,
  deleteEvent: deleteEvent,
  joinEvent: joinEvent,
  joinWaitlist: joinWaitlist,
  leaveEvent: leaveEvent
};
