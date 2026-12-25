'use strict';

/* GATHER - server-side email notifications.
   Every email request is stored in `email_requests`, then delivered to the cofounders with Resend
   (RESEND_API_KEY, server-side only). Local dev/test without a key runs in explicit capture mode,
   which never sends real mail. Deployed runtimes without a key return a clear error. */

const crypto = require('node:crypto');
const config = require('./config');
const { HttpError } = require('./http');

const KIND_LABELS = { 'host-guide': 'Host guide request' };

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function buildNotification(kind, requesterEmail, details) {
  const label = KIND_LABELS[kind] || kind;
  const account = details.account;
  const rows = [
    ['Request', label],
    ['Send to', requesterEmail],
    ['Language', details.lang || 'en'],
    ['Account', account ? account.name + ' <' + account.email + '>' : 'Not signed in'],
    ['Page', details.page || '/'],
    ['Time', details.requestedAt]
  ];
  if (details.note) rows.push(['Message', details.note]);
  const lines = ['New email request from the GATHER website.', ''];
  rows.forEach(function (r) { lines.push(r[0] + ': ' + r[1]); });
  lines.push('', 'What they asked for: the GATHER host guide sent to ' + requesterEmail + '.');
  lines.push('Reply directly to this email to answer ' + requesterEmail + '.');
  const text = lines.join('\n');
  const html = [
    '<div style="font-family:Figtree,Arial,sans-serif;color:#0a0b0c;line-height:1.55;max-width:600px">',
    '<h2 style="margin:0 0 12px;font-size:20px">New email request from the GATHER website</h2>',
    '<table cellpadding="6" cellspacing="0" style="border-collapse:collapse;width:100%">',
    rows.map(function (r) {
      return '<tr><th align="left" style="vertical-align:top;color:#656b59;font-size:13px;white-space:nowrap">' + escapeHtml(r[0]) + '</th><td style="font-size:14px">' + escapeHtml(r[1]) + '</td></tr>';
    }).join(''),
    '</table>',
    '<p style="margin:16px 0 0;font-size:14px">The requester asked for the <strong>GATHER host guide</strong> to be sent to <strong>' + escapeHtml(requesterEmail) + '</strong>. Reply directly to this email to answer them.</p>',
    '</div>'
  ].join('');
  return { subject: 'GATHER ' + label + ' - ' + requesterEmail, text: text, html: html };
}

function outbox() {
  if (!globalThis.__gatherEmailOutbox) globalThis.__gatherEmailOutbox = [];
  return globalThis.__gatherEmailOutbox;
}

async function deliverNotification(kind, requesterEmail, details) {
  const cfg = config.emailProviderConfig();
  const message = buildNotification(kind, requesterEmail, details);

  if (cfg.mode === 'unconfigured') {
    throw new HttpError(503, 'email_not_configured', 'Email requests are not available right now.');
  }

  if (cfg.mode === 'capture') {
    const id = 'capture-' + crypto.randomUUID();
    outbox().push({
      id: id,
      to: config.notifyEmails(),
      replyTo: requesterEmail,
      subject: message.subject,
      text: message.text,
      html: message.html,
      at: new Date().toISOString()
    });
    console.info('[gather:email] captured notification', id);
    return { provider: 'capture', providerId: id, status: 'captured' };
  }

  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, cfg.timeoutMs);
  let res;
  let data = null;
  try {
    res = await fetch(cfg.base + '/emails', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + cfg.key,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: cfg.from,
        to: config.notifyEmails(),
        reply_to: requesterEmail,
        subject: message.subject,
        text: message.text,
        html: message.html
      }),
      signal: controller.signal
    });
    try { data = await res.json(); } catch (e) { data = null; }
  } catch (err) {
    const reason = err && err.name === 'AbortError' ? 'timeout' : 'network';
    console.error('[gather:email] provider request failed:', reason);
    throw new HttpError(502, 'email_send_failed', 'We could not send the notification email right now.', { extra: { reason: reason } });
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok || !data || !data.id) {
    let detail = 'HTTP ' + res.status;
    if (data && data.message) detail += ': ' + String(data.message).slice(0, 200);
    console.error('[gather:email] provider rejected the message:', detail);
    throw new HttpError(502, 'email_send_failed', 'We could not send the notification email right now.');
  }
  return { provider: 'resend', providerId: String(data.id).slice(0, 120), status: 'sent' };
}

/* Store first (so every request is auditable), then deliver, then record the outcome. */
async function processEmailRequest(db, input) {
  const id = crypto.randomUUID();
  const user = input.user || null;
  const details = {
    source: 'website',
    kind: input.kind,
    lang: input.lang || 'en',
    page: input.page || '',
    note: input.note || '',
    account: user ? { id: user.id, name: user.name, email: user.email } : null,
    requestedAt: new Date().toISOString()
  };
  await db.query(
    "INSERT INTO email_requests (id, kind, requester_email, requester_user_id, details, status) VALUES ($1, $2, $3, $4, $5::jsonb, 'pending')",
    [id, input.kind, input.email, user ? user.id : null, JSON.stringify(details)]
  );
  try {
    const result = await deliverNotification(input.kind, input.email, details);
    await db.query(
      'UPDATE email_requests SET status = $1, provider = $2, provider_id = $3, error = NULL, completed_at = now() WHERE id = $4',
      [result.status, result.provider, result.providerId, id]
    );
    return { ok: true, id: id, status: result.status };
  } catch (err) {
    const note = String((err && err.code) || 'email_failed') + ': ' + String((err && err.message) || 'unknown').slice(0, 200);
    try {
      await db.query("UPDATE email_requests SET status = 'failed', error = $1, completed_at = now() WHERE id = $2", [note, id]);
    } catch (e) {
      console.error('[gather:email] could not record the failed request:', e.message);
    }
    throw err;
  }
}

module.exports = {
  buildNotification: buildNotification,
  deliverNotification: deliverNotification,
  processEmailRequest: processEmailRequest,
  outbox: outbox
};
