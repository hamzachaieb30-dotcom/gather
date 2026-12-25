/* GATHER — interactions: i18n, intro film, hero, sports, events, login, nav, forms. */
(function () {
  'use strict';

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (id) { return document.getElementById(id); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var I18N = window.I18N || { en: {} };
  var lang = 'en';
  var state = { role: 'member', user: null, shot: 0, introDone: false, authMode: 'login', loginPending: false, loginNotice: '' };

  function t(key, vars) {
    var s = (I18N[lang] && I18N[lang][key] != null) ? I18N[lang][key] : (I18N.en[key] != null ? I18N.en[key] : key);
    if (vars) { for (var k in vars) { s = s.split('{' + k + '}').join(vars[k]); } }
    return s;
  }
  function store(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch (e) {}
  }
  function load(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'G';
    return (parts[0].charAt(0) + (parts[1] ? parts[1].charAt(0) : '')).toUpperCase();
  }
  function firstName(name) { return String(name || '').trim().split(/\s+/)[0] || 'friend'; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ============================================================
     API CLIENT + LIVE EVENTS
     Every match is read from and written to the shared server database
     (/api/events). Nothing here is hard-coded and nothing is stored in
     localStorage except the clearly-labelled demo chats.
     ============================================================ */
  var listEl = $('list');
  var evStateEl = $('evState');
  var filterEl = document.querySelector('.filters');
  var items = [];
  var MAX_CUSTOM = 12;
  var CHAT_KEY = 'gather-chats';
  var evState = { loading: true, error: false, loadedOnce: false, filter: 'all' };
  /* one-line confirmation toast (fixed above the page) for actions whose card disappears, e.g. cancel */
  var evFlashEl = $('evFlash');
  var evFlashState = { key: '', vars: null, isErr: false, timer: 0 };
  function paintEvFlash() {
    if (!evFlashEl) return;
    if (!evFlashState.key) { evFlashEl.hidden = true; evFlashEl.textContent = ''; return; }
    evFlashEl.hidden = false;
    evFlashEl.classList.toggle('err', !!evFlashState.isErr);
    evFlashEl.textContent = t(evFlashState.key, evFlashState.vars || undefined);
  }
  function flashEv(key, vars, isErr, ms) {
    if (!evFlashEl) return;
    if (evFlashState.timer) { window.clearTimeout(evFlashState.timer); evFlashState.timer = 0; }
    evFlashState.key = key || '';
    evFlashState.vars = vars || null;
    evFlashState.isErr = !!isErr;
    paintEvFlash();
    if (evFlashState.key) {
      evFlashState.timer = window.setTimeout(function () {
        evFlashState.timer = 0;
        evFlashState.key = '';
        paintEvFlash();
      }, ms || 6000);
    }
  }

  function api(method, path, body) {
    var opts = { method: method, credentials: 'same-origin', headers: { 'Accept': 'application/json' } };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(path, opts).then(function (res) {
      return res.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
        if (res.ok && data) return data;
        var info = data && data.error ? data.error : {};
        var err = new Error(info.message || ('HTTP ' + res.status));
        err.status = res.status;
        err.code = info.code || ('http_' + res.status);
        err.fields = info.fields || null;
        err.retryAfter = info.retryAfter;
        throw err;
      });
    }, function () {
      var err = new Error('network');
      err.status = 0;
      err.code = 'network';
      throw err;
    });
  }

  /* maps server error codes to user-facing translation keys */
  function errKey(err) {
    var c = err && err.code;
    if (c === 'invalid_credentials') return 'login.errCred';
    if (c === 'email_taken') return 'login.errTaken';
    if (c === 'not_enough_spots') return 'cardErrSpots';
    if (c === 'already_joined' || c === 'already_waitlisted') return 'cardErrAlready';
    if (c === 'not_owner') return 'cardErrOwner';
    if (c === 'event_not_found') return 'cardErrGone';
    if (c === 'limit_reached') return 'orgErrCount';
    if (c === 'email_not_configured') return 'hostErrConfig';
    if (c === 'email_send_failed') return 'hostErrSend';
    if (c === 'rate_limited') return 'errRate';
    if (c === 'network') return 'errNetwork';
    if (c === 'auth_required' || c === 'login_required') return 'cardErrAuth';
    return 'errGeneric';
  }
  function errText(err) { return t(errKey(err)); }
  function isAuthErr(err) { return !!(err && (err.code === 'auth_required' || err.status === 401)); }

  /* ---------- demo chats (explicitly browser-local, see chatFine) ---------- */
  function loadChats() {
    try {
      var o = JSON.parse(load(CHAT_KEY) || '{}');
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (e) { return {}; }
  }
  var chats = loadChats();
  function saveChats() { store(CHAT_KEY, JSON.stringify(chats)); }
  function chatFor(li, mode, create) {
    var eid = li._ev ? li._ev.id : li.dataset.eid;
    if (!eid) return null;
    var c = chats[eid];
    if (!c) { if (!create) return null; c = chats[eid] = {}; }
    var ch = c[mode];
    if (!ch || typeof ch !== 'object') { if (!create) return null; ch = c[mode] = { joined: false, msgs: [] }; }
    if (!Array.isArray(ch.msgs)) ch.msgs = [];
    return ch;
  }

  function liById(id) {
    for (var i = 0; i < items.length; i++) if (items[i]._ev && items[i]._ev.id === id) return items[i];
    return null;
  }
  function seatsOf(li) { return (li && li._ev && li._ev.mine && +li._ev.mine.joinedSeats) || 0; }
  function isWaitOf(li) { return !!(li && li._ev && li._ev.mine && li._ev.mine.waitlisted); }
  function isJoined(li) { return seatsOf(li) > 0; }
  function isMine(li) { return !!(li && li._ev && li._ev.isMine); }

  /* ---------- painting one card ---------- */
  function paintCopy(li) {
    var e = li._ev;
    if (!e) return;
    var when = li.querySelector('.when-text');
    if (when) {
      var day = when.querySelector('.day');
      if (day) day.textContent = t('d' + ((+e.day || 0) + 1));
      var timeEl = when.querySelector('small');
      if (timeEl) timeEl.textContent = e.time || '';
    }
    var title = li.querySelector('.ev-title');
    if (title) title.textContent = e.title;
    var desc = li.querySelector('.ev-desc');
    if (desc) { desc.textContent = e.desc || ''; desc.hidden = !e.desc; }
    var meta = li.querySelector('.ev-meta');
    if (meta) meta.textContent = t('organisedBy', { name: e.org || '—' }) + (e.place ? ' · ' + e.place : '');
    var badge = li.querySelector('.ev-new');
    if (badge) {
      var fresh = false;
      if (e.createdAt) { var age = Date.now() - Date.parse(e.createdAt); fresh = age >= 0 && age < 48 * 3600 * 1000; }
      badge.hidden = !fresh;
      badge.textContent = fresh ? t('evNew') : '';
    }
    var own = li.querySelector('.ev-own');
    if (own) {
      own.hidden = !e.isMine;
      own.textContent = e.isMine ? t('evYours') : '';
    }
    paintEvMsg(li);
  }

  function paintEvMsg(li) {
    var el = li.querySelector('.ev-msg');
    if (!el) return;
    var m = li._msg;
    if (!m || !m.key) { el.textContent = ''; el.classList.remove('is-err'); return; }
    el.textContent = t(m.key, m.vars || {});
    el.classList.toggle('is-err', !!m.err);
  }

  function setEvMsg(li, key, isErr, vars, autoClearMs) {
    if (li._msgTimer) { window.clearTimeout(li._msgTimer); li._msgTimer = 0; }
    li._msg = key ? { key: key, err: !!isErr, vars: vars || null } : null;
    paintEvMsg(li);
    if (key && autoClearMs) {
      li._msgTimer = window.setTimeout(function () {
        li._msgTimer = 0;
        if (li._msg && li._msg.key === key) { li._msg = null; paintEvMsg(li); }
      }, autoClearMs);
    }
  }

  function paint(li) {
    var e = li._ev;
    if (!e) return;
    paintCopy(li);
    var cap = +e.cap || 0, taken = Math.min(cap, +e.taken || 0), left = Math.max(0, cap - taken);
    var seats = seatsOf(li), joined = seats > 0, wait = isWaitOf(li), full = left <= 0;
    li.dataset.cap = cap;
    li.dataset.taken = taken;
    li.dataset.s = e.sportKey || li.dataset.s;
    li.classList.toggle('is-joined', joined);
    li.classList.toggle('is-wait', wait);
    li.classList.toggle('is-full', full && !joined && !wait);
    li.classList.toggle('is-own', !!e.isMine);
    li.classList.toggle('is-busy', !!li._busy);
    var spots = li.querySelector('.spots b');
    if (spots) spots.textContent = left > 0 ? t('left', { left: left, cap: cap }) : t('full', { cap: cap });
    var bar = li.querySelector('.bar i');
    if (bar) bar.style.width = (cap > 0 ? Math.min(100, (taken / cap) * 100) : 0) + '%';
    var btn = li.querySelector('.join');
    if (btn) {
      btn.disabled = !!li._busy;
      btn.setAttribute('aria-pressed', String(joined || wait));
      btn.textContent = joined ? t('joined') : wait ? t('onWait') : full ? t('wait') : t('join');
      var canPick = !joined && !wait && !full;
      btn.setAttribute('aria-haspopup', String(canPick));
      if (!canPick && li._menu && !li._menu.hidden) closeJoinMenu(li, false);
    }
    paintEvLinks(li, joined, seats);
  }

  function paintEvLinks(li, joined, seats) {
    var links = li._links;
    if (!links) return;
    var info = evInfo(li);
    var setAct = function (el, label) {
      if (!el) return;
      var sp = el.querySelector('span');
      if (sp) sp.textContent = label;
      el.setAttribute('aria-label', info.title ? label + ' — ' + info.title : label);
    };
    setAct(links.querySelector('.ev-act[data-act="details"]'), t('details'));
    setAct(links.querySelector('.ev-act[data-act="host"]'), t('chatHost'));
    var edit = links.querySelector('.ev-act[data-act="edit"]');
    if (edit) {
      edit.hidden = !info.mine;
      setAct(edit, t('editGame'));
    }
    var g = links.querySelector('.ev-act[data-act="group"]');
    if (g) {
      var ch = chatFor(li, 'group', false);
      var inChat = !!(ch && ch.joined);
      g.hidden = !joined;
      setAct(g, t(inChat ? 'openChat' : 'joinChat'));
      g.classList.toggle('is-joined-chat', inChat);
    }
    var pill = links.querySelector('.ev-seats');
    if (pill) {
      pill.hidden = !(joined && seats > 0);
      pill.textContent = joined && seats > 0 ? t('joinedWith', { n: seats }) : '';
    }
    var menu = li._menu;
    if (menu) {
      menu.setAttribute('aria-label', t('joinAs'));
      var h = menu.querySelector('.joinmenu-h');
      if (h) h.textContent = t('joinAs');
      $$('.join-opt', menu).forEach(function (o) {
        var n = +o.dataset.n;
        var lab = o.querySelector('.join-opt-t');
        if (lab) lab.textContent = t(n === 1 ? 'joinOne' : 'joinMany', { n: n });
      });
    }
  }

  function evInfo(li) {
    var e = li._ev || {};
    var day = t('d' + ((+e.day || 0) + 1));
    var time = e.time || '';
    return {
      eid: e.id || '',
      title: e.title || '',
      sport: e.sport || '',
      desc: e.desc || '',
      host: e.org || '—',
      place: e.place || '—',
      when: (day + (time ? ' · ' + time : '')).replace(/^ · /, ''),
      mine: !!e.isMine
    };
  }

  function updateCount() {
    var n = items.filter(function (li) { return !li.hidden; }).length;
    var el = $('evCount');
    if (el) el.textContent = t('evCount', { n: n });
  }

  var lastStats = null;

  function paintStats(stats) {
    lastStats = stats || {};
    var s = stats || {};
    var setNum = function (id, n) {
      var el = $(id);
      if (!el) return;
      try { el.textContent = Number(n || 0).toLocaleString(lang === 'ar' ? 'ar-TN' : lang === 'fr' ? 'fr-FR' : 'en-GB'); }
      catch (e) { el.textContent = String(Number(n || 0)); }
    };
    setNum('statPlayers', s.players || 0);
    setNum('statGames', s.games || 0);
  }

  /* ---------- empty / loading / error states for the events list ---------- */
  function renderEvState() {
    updateCount();
    if (!evStateEl || !listEl) return;
    var visible = items.filter(function (li) { return !li.hidden; }).length;
    var mode = '';
    if (evState.loading && !evState.loadedOnce && !items.length) mode = 'loading';
    else if (evState.error && !items.length) mode = 'error';
    else if (evState.loadedOnce && visible === 0) mode = items.length === 0 ? 'empty' : 'emptyFilter';
    if (!mode) {
      evStateEl.hidden = true;
      evStateEl.innerHTML = '';
      evStateEl.className = 'ev-state';
      listEl.hidden = items.length === 0;
      return;
    }
    evStateEl.hidden = false;
    evStateEl.className = 'ev-state is-' + mode;
    listEl.hidden = true;
    var html = '';
    if (mode === 'loading') {
      html = '<span class="ev-spin" aria-hidden="true"></span><p>' + esc(t('evLoading')) + '</p>';
    } else if (mode === 'error') {
      html = '<b>' + esc(t('evErrTitle')) + '</b><p>' + esc(t('evErrText')) + '</p>' +
        '<button class="btn btn-solid" type="button" id="evRetry">' + esc(t('evRetry')) + '</button>';
    } else if (mode === 'empty') {
      html = '<span class="ev-state-ico" aria-hidden="true"><svg><use href="#i-calendar"/></svg></span>' +
        '<b>' + esc(t('evEmptyTitle')) + '</b><p>' + esc(t('evEmptyText')) + '</p>' +
        '<a class="btn btn-solid" href="#host">' + esc(t('evEmptyCta')) + '<svg class="flip" aria-hidden="true"><use href="#i-arrow"/></svg></a>';
    } else {
      var chip = filterEl ? filterEl.querySelector('.chip[data-f="' + evState.filter + '"] span') : null;
      html = '<b>' + esc(t('evEmptyFilterTitle', { sport: chip ? chip.textContent : '' })) + '</b>' +
        '<p>' + esc(t('evEmptyFilterText')) + '</p>' +
        '<button class="btn btn-line" type="button" id="evShowAll">' + esc(t('evShowAll')) + '</button>';
    }
    evStateEl.innerHTML = html;
    var retry = $('evRetry');
    if (retry) retry.addEventListener('click', function () { refreshEvents(); });
    var showAll = $('evShowAll');
    if (showAll) showAll.addEventListener('click', function () { setFilter('all'); });
  }

  /* ---------- party-size join menu ---------- */
  var openMenuLi = null;

  function buildJoinMenu(li) {
    var menu = li._menu;
    if (!menu) return;
    var e = li._ev || {};
    var left = Math.max(0, (+e.cap || 0) - (+e.taken || 0));
    var max = Math.min(left, 12);
    menu.innerHTML = '';
    var head = document.createElement('div');
    head.className = 'joinmenu-h';
    head.textContent = t('joinAs');
    menu.appendChild(head);
    for (var n = 1; n <= max; n++) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'join-opt' + (n === 1 ? ' is-one' : '');
      b.setAttribute('role', 'menuitem');
      b.tabIndex = -1;
      b.dataset.n = n;
      b.innerHTML =
        '<span class="join-opt-n" aria-hidden="true"><svg><use href="' + (n === 1 ? '#i-user' : '#i-users') + '"/></svg></span>' +
        '<span class="join-opt-t"></span>';
      b.querySelector('.join-opt-t').textContent = t(n === 1 ? 'joinOne' : 'joinMany', { n: n });
      menu.appendChild(b);
    }
    menu.setAttribute('aria-label', t('joinAs'));
  }

  function openJoinMenu(li) {
    if (openMenuLi && openMenuLi !== li) closeJoinMenu(openMenuLi, false);
    if (!li._menu) return;
    buildJoinMenu(li);
    li._menu.hidden = false;
    li.classList.add('menu-open');
    var btn = li.querySelector('.join');
    btn.setAttribute('aria-expanded', 'true');
    openMenuLi = li;
    /* open upwards when the card sits near the bottom of the viewport */
    li._menu.classList.remove('up');
    var mr = li._menu.getBoundingClientRect(), br = btn.getBoundingClientRect();
    if (mr.bottom > window.innerHeight - 10 && br.top - mr.height - 16 > 8) li._menu.classList.add('up');
    var first = li._menu.querySelector('.join-opt');
    if (first) first.focus({ preventScroll: true });
  }

  function closeJoinMenu(li, restoreFocus) {
    if (!li || !li._menu) return;
    var wasOpen = !li._menu.hidden || li.classList.contains('menu-open');
    li._menu.hidden = true;
    li.classList.remove('menu-open');
    var btn = li.querySelector('.join');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    if (openMenuLi === li) openMenuLi = null;
    if (restoreFocus && wasOpen && btn) btn.focus({ preventScroll: true });
  }

  function closeAllMenus() {
    if (openMenuLi) closeJoinMenu(openMenuLi, false);
  }

  function onMenuKey(e, li) {
    var menu = li._menu;
    if (!menu || menu.hidden) return;
    var opts = $$('.join-opt', menu);
    if (!opts.length) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeJoinMenu(li, true); return; }
    if (e.key === 'Tab') { closeJoinMenu(li, false); return; }
    var idx = opts.indexOf(document.activeElement);
    var rtl = document.documentElement.dir === 'rtl';
    var n = -1;
    if (e.key === 'ArrowDown') n = (idx + 1) % opts.length;
    else if (e.key === 'ArrowUp') n = (idx - 1 + opts.length) % opts.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = opts.length - 1;
    else if (e.key === 'ArrowRight') n = (idx + (rtl ? -1 : 1) + opts.length) % opts.length;
    else if (e.key === 'ArrowLeft') n = (idx + (rtl ? 1 : -1) + opts.length) % opts.length;
    else if (/^[1-9]$/.test(e.key)) {
      /* type a number to jump straight to that party size */
      var want = +e.key;
      var match = opts.filter(function (o) { return +o.dataset.n === want; })[0];
      if (match) { e.preventDefault(); match.focus(); }
      return;
    }
    if (n >= 0) { e.preventDefault(); opts[n].focus(); }
  }

  /* ---------- join / waitlist / leave: server is the source of truth ---------- */
  function setBusy(li, busy) {
    li._busy = !!busy;
    var btn = li.querySelector('.join');
    if (btn) { btn.disabled = !!busy; btn.classList.toggle('is-busy', !!busy); }
    li.classList.toggle('is-busy', !!busy);
  }

  function replaceEvent(ev, animate) {
    if (!ev) return null;
    var li = liById(ev.id);
    if (!li) {
      li = createCard(ev, !!animate);
      if (listEl) { listEl.appendChild(li); if (typeof revealObserve === 'function') revealObserve(li); }
    }
    li._ev = ev;
    li._stamp = ev.updatedAt || '';
    paint(li);
    applyFilter(true);
    /* keep the sheet in sync if it shows this game */
    if (evModal && evModal.classList.contains('open') && evUi.li === li && evUi.mode) {
      if (evUi.mode === 'group' && !isJoined(li)) closeEventSheet();
      else renderEventSheet();
    }
    return li;
  }

  function joinAction(li, n, waitlist) {
    if (!li || li._busy) return;
    if (!state.user) { openLogin(undefined, 'login', 'cardErrAuth'); return; }
    var e = li._ev;
    var body = waitlist ? { waitlist: true } : { seats: Math.max(1, n || 1) };
    setBusy(li, true);
    setEvMsg(li, 'cardWorking', false);
    api('POST', '/api/events/' + encodeURIComponent(e.id) + '/join', body).then(function (data) {
      var cur = liById(e.id);
      if (!cur) return;
      setBusy(cur, false);
      replaceEvent(data.event);
      var msgKey = waitlist ? 'cardWait' : (body.seats > 1 ? 'cardJoinedMany' : 'cardJoined');
      setEvMsg(cur, msgKey, false, waitlist ? null : { n: body.seats }, waitlist ? 5000 : 3500);
      var btn = cur.querySelector('.join');
      if (btn) btn.focus({ preventScroll: true });
      if (waitlist) { /* nothing else to do */ }
    }, function (err) {
      var cur = liById(e.id) || li;
      setBusy(cur, false);
      if (isAuthErr(err)) { state.user = null; paintUser(); openLogin(undefined, 'login', 'cardErrAuth'); return; }
      setEvMsg(cur, errKey(err), true);
      if (err.code === 'not_enough_spots' || err.code === 'already_joined' || err.code === 'already_waitlisted' || err.code === 'event_not_found') refreshEvents();
    });
  }

  function leaveAction(li) {
    if (!li || li._busy) return;
    if (!state.user) { openLogin(undefined, 'login', 'cardErrAuth'); return; }
    var e = li._ev;
    var wasWait = isWaitOf(li);
    setBusy(li, true);
    setEvMsg(li, 'cardWorking', false);
    api('DELETE', '/api/events/' + encodeURIComponent(e.id) + '/join').then(function (data) {
      var cur = liById(e.id);
      if (!cur) return;
      setBusy(cur, false);
      replaceEvent(data.event);
      setEvMsg(cur, wasWait ? 'cardWaitLeft' : 'cardLeft', false, null, 3000);
      var btn = cur.querySelector('.join');
      if (btn) btn.focus({ preventScroll: true });
    }, function (err) {
      var cur = liById(e.id) || li;
      setBusy(cur, false);
      if (isAuthErr(err)) { state.user = null; paintUser(); openLogin(undefined, 'login', 'cardErrAuth'); return; }
      setEvMsg(cur, errKey(err), true);
      if (err.code === 'event_not_found') refreshEvents();
    });
  }

  function joinWith(li, n) {
    if (!li._ev) return;
    var left = (+li._ev.cap || 0) - (+li._ev.taken || 0);
    if (!(n >= 1) || n > left) { closeJoinMenu(li, true); return; }
    closeJoinMenu(li, false);
    joinAction(li, n, false);
    var btn = li.querySelector('.join');
    if (btn) btn.focus({ preventScroll: true });
  }

  function onJoinClick(li) {
    if (!li._ev || li._busy) return;
    if (!state.user) { openLogin(undefined, 'login', 'cardErrAuth'); return; }
    var seats = seatsOf(li), wait = isWaitOf(li), left = (+li._ev.cap || 0) - (+li._ev.taken || 0);
    if (seats > 0 || wait) {
      /* leave the game (release every seat taken) or leave the waitlist */
      leaveAction(li);
      return;
    }
    if (left <= 0) {
      /* waitlist stays one tap */
      joinAction(li, 0, true);
      return;
    }
    openJoinMenu(li);
  }

  function bindEv(li) {
    if (li._bound) return;
    li._bound = true;
    items.push(li);

    /* wrap the join button in a box that anchors the party-size dropdown */
    var btn = li.querySelector('.join');
    var box = document.createElement('div');
    box.className = 'joinbox';
    btn.parentNode.insertBefore(box, btn);
    box.appendChild(btn);
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-expanded', 'false');
    var menu = document.createElement('div');
    menu.className = 'joinmenu';
    menu.id = 'joinmenu-' + li.dataset.eid;
    menu.hidden = true;
    menu.setAttribute('role', 'menu');
    box.appendChild(menu);
    btn.setAttribute('aria-controls', menu.id);
    li._box = box;
    li._menu = menu;

    /* action strip under every event: details, host chat, edit (owner), seats, event chat */
    var links = document.createElement('div');
    links.className = 'ev-links';
    links.innerHTML =
      '<button class="ev-act" type="button" data-act="details"><svg aria-hidden="true"><use href="#i-info"/></svg><span></span></button>' +
      '<button class="ev-act" type="button" data-act="host"><svg aria-hidden="true"><use href="#i-chat"/></svg><span></span></button>' +
      '<button class="ev-act ev-act-edit" type="button" data-act="edit" hidden><svg aria-hidden="true"><use href="#i-edit"/></svg><span></span></button>' +
      '<span class="ev-seats" hidden></span>' +
      '<button class="ev-act ev-act-chat" type="button" data-act="group" hidden><svg aria-hidden="true"><use href="#i-chat"/></svg><span></span></button>';
    li.appendChild(links);
    li._links = links;

    btn.addEventListener('click', function (e) { e.stopPropagation(); onJoinClick(li); });
    menu.addEventListener('click', function (e) {
      var opt = e.target && e.target.closest ? e.target.closest('.join-opt') : null;
      if (opt) joinWith(li, +opt.dataset.n);
    });
    menu.addEventListener('keydown', function (e) { onMenuKey(e, li); });
    links.addEventListener('click', function (e) {
      var act = e.target && e.target.closest ? e.target.closest('.ev-act') : null;
      if (!act || act.hidden) return;
      if (act.dataset.act === 'edit') { startEditEvent(li); return; }
      openEventSheet(li, act.dataset.act, act);
    });
    paint(li);
  }

  var ICON_SPORTS = { football: 1, padel: 1, running: 1, cycling: 1 };

  function createCard(e, animate) {
    var key = e.sportKey || 'any';
    chipFor(key, e.sport);
    var li = document.createElement('li');
    li.className = 'ev' + (animate ? ' is-fresh' : '');
    li.dataset.s = key;
    li.dataset.eid = e.id;
    li.dataset.cap = e.cap;
    li.dataset.taken = e.taken || 0;
    li._ev = e;
    li._stamp = e.updatedAt || '';
    var known = ICON_SPORTS[key];
    var ico = known ? key : 'any';
    var icoName = known ? key : 'any';
    li.innerHTML =
      '<div class="when"><span class="ico sm ' + ico + '" aria-hidden="true"><svg><use href="#i-' + icoName + '"/></svg></span><span class="when-text"><span class="day"></span><small></small></span></div>' +
      '<div class="what"><span class="ev-title" dir="auto"></span><span class="ev-new" hidden></span><span class="ev-own" hidden></span><small class="ev-desc" dir="auto"></small><small class="ev-meta" dir="auto"></small><span class="ev-msg" role="status"></span></div>' +
      '<div class="spots"><b></b><span class="bar" aria-hidden="true"><i></i></span></div>' +
      '<button class="join" type="button" aria-pressed="false"></button>';
    bindEv(li);
    paint(li);
    if (animate) window.setTimeout(function () { li.classList.remove('is-fresh'); }, 1750);
    return li;
  }

  function removeCard(li) {
    if (!li) return;
    if (openMenuLi === li) closeJoinMenu(li, false);
    if (li._msgTimer) window.clearTimeout(li._msgTimer);
    if (evModal && evUi.li === li && evModal.classList.contains('open')) closeEventSheet();
    var i = items.indexOf(li);
    if (i !== -1) items.splice(i, 1);
    if (li.parentNode) li.parentNode.removeChild(li);
  }

  function setFilter(f) {
    if (!filterEl || !filterEl.querySelector('.chip[data-f="' + f + '"]')) f = 'all';
    evState.filter = f;
    $$('.chip').forEach(function (x) { x.setAttribute('aria-pressed', String(x.dataset.f === f)); });
    closeAllMenus();
    applyFilter(true);
  }

  function applyFilter(recount) {
    var f = evState.filter;
    items.forEach(function (li) { li.hidden = f !== 'all' && li.dataset.s !== f; });
    if (recount) updateCount();
    renderEvState();
  }

  function bindChip(c) {
    if (c._bound) return;
    c._bound = true;
    c.addEventListener('click', function () { setFilter(c.dataset.f); });
  }
  $$('.chip').forEach(bindChip);

  /* make sure a filter chip exists for the sport (new chips allow any sport) */
  function chipFor(key, label) {
    if (!key) key = 'any';
    var c = filterEl ? filterEl.querySelector('.chip[data-f="' + key + '"]') : null;
    if (c) return c;
    if (!filterEl) return null;
    c = document.createElement('button');
    c.className = 'chip';
    c.type = 'button';
    c.setAttribute('aria-pressed', 'false');
    c.dataset.f = key;
    c.innerHTML = '<svg aria-hidden="true"><use href="#i-any"/></svg><span></span>';
    c.querySelector('span').textContent = label;
    filterEl.appendChild(c);
    bindChip(c);
    return c;
  }

  /* ---------- loading the shared schedule ---------- */
  var refreshPromise = null;

  function refreshEvents(opts) {
    var silent = !!(opts && opts.silent);
    if (refreshPromise) return refreshPromise;
    if (!evState.loadedOnce && !silent) {
      evState.loading = true;
      evState.error = false;
      renderEvState();
    }
    refreshPromise = api('GET', '/api/events').then(function (data) {
      refreshPromise = null;
      var first = !evState.loadedOnce;
      evState.loading = false;
      evState.error = false;
      evState.loadedOnce = true;
      var list = Array.isArray(data.events) ? data.events : [];
      var seen = {};
      list.forEach(function (e) {
        seen[e.id] = true;
        var li = liById(e.id);
        if (!li) {
          li = createCard(e, !first);
          li.hidden = true;
          if (!first) setEvMsg(li, 'evJustPosted', false, null, 4200);
        } else {
          var changed = li._stamp && e.updatedAt && li._stamp !== e.updatedAt;
          li._ev = e;
          li._stamp = e.updatedAt || '';
          if (changed && !first && !li._busy) {
            li.classList.remove('is-fresh');
            void li.offsetWidth;
            li.classList.add('is-fresh');
            window.setTimeout(function () { li.classList.remove('is-fresh'); }, 1750);
          }
        }
        if (listEl) {
          listEl.appendChild(li);
          if (revealObserve) revealObserve(li);
        }
      });
      items.slice().forEach(function (li) {
        if (!li._ev || !seen[li._ev.id]) removeCard(li);
      });
      items.forEach(function (li) { if (!li._busy) paint(li); });
      /* drop browser-local demo chats that belong to games no longer on the board */
      var chatIds = Object.keys(chats);
      if (chatIds.length) {
        var pruned = false;
        chatIds.forEach(function (id) { if (!seen[id]) { delete chats[id]; pruned = true; } });
        if (pruned) saveChats();
      }
      paintStats(data.stats || {});
      applyFilter(true);
      /* keep an open sheet in sync with fresh data */
      if (evModal && evModal.classList.contains('open') && evUi.li && evUi.mode) renderEventSheet();
      return data;
    }, function (err) {
      refreshPromise = null;
      evState.loading = false;
      if (!evState.loadedOnce) evState.error = true;
      renderEvState();
      return null;
    });
    return refreshPromise;
  }

  /* light background refresh: polling while visible + when the tab regains focus */
  window.setInterval(function () {
    if (document.visibilityState === 'visible' && state.introDone) refreshEvents({ silent: true });
  }, 20000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && evState.loadedOnce) refreshEvents({ silent: true });
  });
  window.addEventListener('online', function () { if (evState.loadedOnce) refreshEvents({ silent: true }); });

  document.addEventListener('click', function (e) {
    if (openMenuLi && openMenuLi._box && !openMenuLi._box.contains(e.target)) closeJoinMenu(openMenuLi, false);
  });
  window.addEventListener('scroll', function () {
    if (openMenuLi) closeJoinMenu(openMenuLi, false);
  }, { passive: true });
  window.addEventListener('resize', function () {
    if (openMenuLi) closeJoinMenu(openMenuLi, false);
  });
  /* ============================================================
     SPORTS PANELS
     ============================================================ */
  var panels = $$('.sport');
  function setPanelState(x, on) {
    x.classList.toggle('on', on);
    x.querySelector('.sport-toggle').setAttribute('aria-expanded', String(on));
    var panel = x.querySelector('.sport-panel');
    if (panel) { if (on) panel.removeAttribute('inert'); else panel.setAttribute('inert', ''); }
  }
  function openPanel(p) {
    panels.forEach(function (x) { setPanelState(x, x === p); });
  }
  panels.forEach(function (p) {
    var tg = p.querySelector('.sport-toggle');
    tg.addEventListener('click', function () {
      if (p.classList.contains('on') && window.matchMedia('(max-width: 900px)').matches) {
        setPanelState(p, false);
      } else {
        openPanel(p);
      }
    });
    if (window.matchMedia('(hover: hover)').matches) {
      p.addEventListener('pointerenter', function (e) {
        if (e.pointerType === 'touch') return;
        if (!window.matchMedia('(max-width: 900px)').matches) openPanel(p);
      });
    }
    var go = p.querySelector('[data-go]');
    if (go) {
      go.addEventListener('click', function () {
        var target = document.querySelector('.chip[data-f="' + go.dataset.go + '"]');
        if (target) target.click();
        var ev = $('events');
        if (ev) ev.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      });
    }
  });

  /* ============================================================
     3D MOTION LAYER — cursor depth, card tilt + glare, magnetic
     buttons, ambient drift, scroll parallax and reveal-on-scroll.
     Progressive enhancement: every effect is expressed through CSS
     custom properties that default to zero, and only transform /
     opacity / custom props are written (inside rAF). Reduced motion,
     touch input and missing APIs leave the static page untouched.
     ============================================================ */
  var rootEl = document.documentElement;
  var motionOn = !reduce && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var hoverOn = window.matchMedia('(hover: hover)').matches;
  var mHero = $('top');
  var mNav = $('nav');
  var mAmbient = document.querySelector('.ambient');
  /* scroll-linked parallax planes: sports + events lists, both dark bands and the footer */
  var mParallax = motionOn ? $$('.sports, .events, .how, .host-sec, .foot') : [];
  var clampN = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

  var revealObserve = function () {};
  /* ---------- 1. reveal on scroll: heads rise in 3D, cards glide up ---------- */
  (function () {
    if (!motionOn) return;
    var heads = $$('.sec-head, .how-head, .host > div:first-child');
    var cards = $$('.sport, .steps li, .ev');
    var footBits = $$('.foot-brand, .foot-cols > div');
    var builder = $('organizer');
    heads.forEach(function (el) { el.classList.add('rv'); });
    cards.forEach(function (el) {
      el.classList.add('rv-card');
      var sibs = $$('.sport, .steps li, .ev', el.parentNode);
      var idx = sibs.indexOf(el);
      if (idx > 0) el.style.setProperty('--rvd', Math.min(idx, 5) * 70 + 'ms');
    });
    /* footer: brand settles first, then the three link columns glide in one after another */
    footBits.forEach(function (el, i) {
      el.classList.add('rv-card');
      if (i > 0) el.style.setProperty('--rvd', Math.min(i, 5) * 80 + 'ms');
    });
    cards = cards.concat(footBits);
    if (builder) builder.classList.add('rv-card');
    var pend = heads.concat(cards, builder ? [builder] : []);
    var io = null;
    var revealAll = function () { pend.forEach(function (el) { el.classList.add('rv-in'); }); if (io) io.disconnect(); };
    if (!('IntersectionObserver' in window)) { revealAll(); return; }
    io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        en.target.classList.add('rv-in');
        io.unobserve(en.target);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -6% 0px' });
    pend.forEach(function (el) { io.observe(el); });
    /* API-rendered cards register here so they get the same glide-up reveal */
    revealObserve = function (el) {
      if (!el || !el.classList || !el.parentNode) return;
      if (!el.classList.contains('rv-card')) {
        el.classList.add('rv-card');
        var sibs = $$('.ev', el.parentNode);
        var idx = sibs.indexOf(el);
        if (idx > 0) el.style.setProperty('--rvd', Math.min(idx, 5) * 70 + 'ms');
      }
      io.observe(el);
    };
    /* safety net: anything sitting in the viewport (restored scroll, odd engines) shows up on load */
    var settle = function () {
      pend.forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.top < window.innerHeight && r.bottom > 0) el.classList.add('rv-in');
      });
    };
    if (document.readyState === 'complete') settle();
    else window.addEventListener('load', settle);
  })();

  /* ---------- 2. hero live state: switched on once the intro hand-off has finished ---------- */
  var liveTimer = 0;
  function scheduleLive() {
    if (!motionOn || !mHero) return;
    window.clearTimeout(liveTimer);
    liveTimer = window.setTimeout(function () { mHero.classList.add('live'); }, 950);
  }

  /* ---------- 3. scroll-driven depth: hero progress + exit fade, reading hairline, ambient drift, parallax ---------- */
  var scrollQueued = false;
  var lastScrollY = -1;
  var heroGone = false;
  function queueScroll() {
    if (scrollQueued || !motionOn) return;
    scrollQueued = true;
    window.requestAnimationFrame(applyScroll);
  }
  function applyScroll() {
    scrollQueued = false;
    if (!motionOn) return;
    /* --- reads --- */
    var sy = window.scrollY || window.pageYOffset || 0;
    var vh = window.innerHeight || rootEl.clientHeight || 1;
    var heroProg = 0, heroFade = 0, heroRect = null;
    if (mHero) {
      heroRect = mHero.getBoundingClientRect();
      /* the hero is one viewport tall, so its progress is simply how far it has scrolled out */
      var hSpan = Math.max(1, mHero.offsetHeight - vh || vh);
      heroProg = clampN(-heroRect.top / hSpan, 0, 1);
      /* cross-dissolve as the next section arrives: starts just past a quarter of the way out, eases with smoothstep */
      if (heroProg > 0.26) {
        var hf = clampN((heroProg - 0.26) / 0.64, 0, 1);
        heroFade = hf * hf * (3 - 2 * hf);
      }
    }
    var pageP = 0;
    var docH = rootEl.scrollHeight - vh;
    if (docH > 0) pageP = clampN(sy / docH, 0, 1);
    var pars = [];
    for (var i = 0; i < mParallax.length; i++) {
      var r = mParallax[i].getBoundingClientRect();
      var mid = r.top + r.height / 2;
      pars.push(clampN((vh / 2 - mid) / (vh / 2 + Math.min(r.height, vh) / 2), -1, 1));
    }
    /* --- writes --- */
    if (mHero) {
      mHero.style.setProperty('--hp', heroProg.toFixed(3));
      mHero.style.setProperty('--hpf', heroFade.toFixed(3));
      /* park the idle pill float once the hero has left the viewport */
      var gone = heroProg >= 0.999;
      if (gone !== heroGone) { heroGone = gone; mHero.classList.toggle('offscreen', gone); }
    }
    if (mNav) mNav.style.setProperty('--page-p', pageP.toFixed(4));
    if (mAmbient) mAmbient.style.setProperty('--syp', Math.round(sy) + 'px');
    for (var j = 0; j < mParallax.length; j++) mParallax[j].style.setProperty('--sp', pars[j].toFixed(3));
    if (lastScrollY >= 0 && Math.abs(sy - lastScrollY) > 1) { resetTilt(); resetMag(); }
    lastScrollY = sy;
  }

  /* ---------- 4. pointer: smoothed cursor depth + per-card tilt/glare + magnetic buttons ---------- */
  var ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  var tilt = { el: null, cx: 0, cy: 0, need: false };
  var mag = { el: null, cx: 0, cy: 0, need: false };
  var pRaf = 0;
  var TILT_SEL = '.ev, .steps li, .sport, .builder';
  var MAG_SEL = '.btn, .btn-login, .join, .chip, .sport-cta';

  function resetTilt() {
    if (!tilt.el) return;
    tilt.el.classList.remove('is-tilting');
    tilt.el.style.setProperty('--tx', '0');
    tilt.el.style.setProperty('--ty', '0');
    tilt.el = null;
    tilt.need = false;
  }
  function resetMag() {
    if (!mag.el) return;
    mag.el.classList.remove('is-mag');
    mag.el.style.setProperty('--mgx', '0px');
    mag.el.style.setProperty('--mgy', '0px');
    mag.el = null;
    mag.need = false;
  }
  function kick() {
    if (!pRaf) pRaf = window.requestAnimationFrame(pointerTick);
  }
  function pointerTick() {
    pRaf = 0;
    var busy = false;
    /* ambient glows + hero layers ease toward the pointer with a soft lag */
    ptr.x += (ptr.tx - ptr.x) * 0.085;
    ptr.y += (ptr.ty - ptr.y) * 0.085;
    if (Math.abs(ptr.tx - ptr.x) < 0.002 && Math.abs(ptr.ty - ptr.y) < 0.002) {
      ptr.x = ptr.tx; ptr.y = ptr.ty;
    } else busy = true;
    if (mAmbient) {
      mAmbient.style.setProperty('--amx', ptr.x.toFixed(3));
      mAmbient.style.setProperty('--amy', ptr.y.toFixed(3));
    }
    if (mHero) {
      mHero.style.setProperty('--hx', ptr.x.toFixed(3));
      mHero.style.setProperty('--hy', ptr.y.toFixed(3));
    }
    /* tilt + light glare: pointer position inside the card, -1..1 */
    if (tilt.el && tilt.need) {
      tilt.need = false;
      var tr = tilt.el.getBoundingClientRect();
      if (tr.width && tr.height) {
        var fx = clampN((tilt.cx - tr.left) / tr.width, 0, 1);
        var fy = clampN((tilt.cy - tr.top) / tr.height, 0, 1);
        var ts = tilt.el.style;
        ts.setProperty('--tx', (fx * 2 - 1).toFixed(3));
        ts.setProperty('--ty', (fy * 2 - 1).toFixed(3));
        ts.setProperty('--gx', (fx * 100).toFixed(1) + '%');
        ts.setProperty('--gy', (fy * 100).toFixed(1) + '%');
        tilt.el.classList.add('is-tilting');
      }
    }
    /* magnetic lean: buttons drift a few pixels toward the cursor */
    if (mag.el && mag.need) {
      mag.need = false;
      var mr = mag.el.getBoundingClientRect();
      if (mr.width && mr.height) {
        var dx = (mag.cx - (mr.left + mr.width / 2)) / mr.width;
        var dy = (mag.cy - (mr.top + mr.height / 2)) / mr.height;
        mag.el.style.setProperty('--mgx', clampN(dx * 16, -6, 6).toFixed(2) + 'px');
        mag.el.style.setProperty('--mgy', clampN(dy * 14, -5, 5).toFixed(2) + 'px');
        mag.el.classList.add('is-mag');
      }
    }
    if (busy) kick();
  }

  if (motionOn && hoverOn) {
    /* one delegated listener covers cards that get re-rendered or created by the organizer builder */
    document.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch') return;
      var w = window.innerWidth || 1, h = window.innerHeight || 1;
      ptr.tx = clampN((e.clientX / w - 0.5) * 2, -1, 1);
      ptr.ty = clampN((e.clientY / h - 0.5) * 2, -1, 1);
      var t = e.target && e.target.closest ? e.target.closest(TILT_SEL) : null;
      if (t !== tilt.el) { resetTilt(); tilt.el = t; }
      if (t) { tilt.cx = e.clientX; tilt.cy = e.clientY; tilt.need = true; }
      var m = e.target && e.target.closest ? e.target.closest(MAG_SEL) : null;
      if (m !== mag.el) { resetMag(); mag.el = m; }
      if (m) { mag.cx = e.clientX; mag.cy = e.clientY; mag.need = true; }
      kick();
    }, { passive: true });
    var releasePointer = function () {
      ptr.tx = 0; ptr.ty = 0;
      resetTilt(); resetMag();
      kick();
    };
    document.documentElement.addEventListener('mouseleave', releasePointer);
    window.addEventListener('blur', releasePointer);
  }

  /* ============================================================
     HOST FORM — asks the server to notify the GATHER team. The
     notification goes to both cofounders with the requester's email.
     ============================================================ */
  var hostUi = { pending: false, statusKey: '', isErr: false, email: '' };
  var hostForm = $('form');

  function paintHost() {
    var hostThanks = $('thanks');
    if (!hostThanks) return;
    hostThanks.classList.toggle('err', !!hostUi.isErr);
    hostThanks.classList.toggle('is-pending', hostUi.statusKey === 'hostSending');
    hostThanks.textContent = hostUi.statusKey ? t(hostUi.statusKey, { email: hostUi.email }) : '';
    var form = $('form');
    var b = form ? form.querySelector('button[type="submit"]') : null;
    if (b) {
      b.disabled = !!hostUi.pending;
      b.setAttribute('aria-busy', String(!!hostUi.pending));
    }
  }

  if (hostForm) {
    var hostEmail = $('em');
    var emailOk = function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v); };
    hostEmail.addEventListener('input', function () {
      if (hostEmail.getAttribute('aria-invalid') === 'true' && emailOk(hostEmail.value.trim())) {
        hostEmail.removeAttribute('aria-invalid');
        if (hostUi.isErr) { hostUi.statusKey = ''; hostUi.isErr = false; paintHost(); }
      }
    });
    hostForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (hostUi.pending) return;
      var v = hostEmail.value.trim();
      if (!emailOk(v)) {
        hostEmail.setAttribute('aria-invalid', 'true');
        hostUi.email = v;
        hostUi.statusKey = 'login.errEmail';
        hostUi.isErr = true;
        paintHost();
        hostEmail.focus();
        return;
      }
      hostEmail.removeAttribute('aria-invalid');
      hostUi.pending = true;
      hostUi.email = v;
      hostUi.statusKey = 'hostSending';
      hostUi.isErr = false;
      paintHost();
      api('POST', '/api/email-request', {
        email: v, kind: 'host-guide', lang: lang,
        page: (location.pathname || '/') + (location.hash || ''), note: ''
      }).then(function () {
        hostUi.pending = false;
        hostUi.statusKey = 'thanks';
        hostUi.isErr = false;
        hostForm.reset();
        paintHost();
        hostEmail.focus({ preventScroll: true });
      }, function (err) {
        hostUi.pending = false;
        hostUi.statusKey = errKey(err);
        hostUi.isErr = true;
        if (err.fields && err.fields.email) hostEmail.setAttribute('aria-invalid', 'true');
        paintHost();
      });
    });
  }

  /* ============================================================
     ORGANIZER BUILDER — publish a new game, or edit one you own.
     Signed-in accounts only; games are stored on the server.
     ============================================================ */
  var evForm = $('evForm');
  var orgMsg = $('orgMsg');
  var orgCancel = $('orgCancel');
  var orgSubmitText = $('orgSubmitText');
  var orgState = { key: '', sport: '', isErr: false, lastKey: '', pending: false, editId: '' };
  var orgFields = {
    sport: { el: $('evSport'), err: 'orgErrSport', test: function (v) { return v.trim().length >= 2 && v.trim().length <= 40; } },
    title: { el: $('evTitle'), err: 'orgErrTitle', test: function (v) { return v.trim().length >= 2 && v.trim().length <= 80; } },
    time: { el: $('evTime'), err: 'orgErrTime', test: function (v) { return v.trim().length >= 1 && v.trim().length <= 16; } },
    cap: { el: $('evCap'), err: 'orgErrCap', test: function (v) { var s = String(v).trim(); var n = +s; return /^\d+$/.test(s) && n >= 2 && n <= 200; } },
    place: { el: $('evPlace'), err: 'orgErrPlace', test: function (v) { return v.trim().length >= 2 && v.trim().length <= 60; } },
    org: { el: $('evOrg'), err: 'orgErrName', test: function (v) { return v.trim().length >= 2 && v.trim().length <= 40; } }
  };
  var orgEmailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function paintOrgForm() {
    var editing = !!orgState.editId;
    if (orgSubmitText) orgSubmitText.textContent = orgState.pending ? t(orgState.editId ? 'orgSaving' : 'orgPublishing') : t(editing ? 'orgSave' : 'orgSubmit');
    if (orgCancel) {
      orgCancel.hidden = !editing;
      orgCancel.disabled = !!orgState.pending;
    }
    if (evForm) {
      evForm.classList.toggle('is-editing', editing);
      var submit = evForm.querySelector('button[type="submit"]');
      if (submit) {
        submit.disabled = !!orgState.pending;
        submit.setAttribute('aria-busy', String(!!orgState.pending));
      }
    }
  }

  function paintOrgMsg() {
    if (!orgMsg) return;
    orgMsg.classList.toggle('err', !!orgState.isErr);
    orgMsg.classList.toggle('is-pending', !!orgState.pending);
    orgMsg.innerHTML = '';
    if (orgState.key) {
      var link = null;
      if (orgState.key === 'orgDone' || orgState.key === 'orgEdited') {
        orgMsg.appendChild(document.createTextNode(t(orgState.key, { sport: orgState.sport }) + ' '));
        link = document.createElement('a');
        link.href = '#events';
        link.textContent = t('orgSee');
        link.addEventListener('click', function () {
          if (evState.filter !== 'all' && evState.filter !== orgState.lastKey) setFilter('all');
          refreshEvents({ silent: true });
        });
        orgMsg.appendChild(link);
      } else if (orgState.key === 'orgErrAuth') {
        orgMsg.appendChild(document.createTextNode(t('orgErrAuth') + ' '));
        link = document.createElement('button');
        link.type = 'button';
        link.className = 'org-link';
        link.textContent = t('orgLogin');
        link.addEventListener('click', function () { openLogin('host', 'login'); });
        orgMsg.appendChild(link);
      } else {
        orgMsg.textContent = t(orgState.key, orgState.key === 'orgDone' ? { sport: orgState.sport } : null);
      }
    }
    paintOrgForm();
  }

  function fillOrganizer() {
    if (!evForm || !state.user || orgState.editId || state.user.role === 'moderator') return;
    var nm = $('evOrg');
    if (nm && !nm.value.trim()) nm.value = state.user.name;
  }

  function hasInvalidOrgField() {
    return Object.keys(orgFields).some(function (k) { return orgFields[k].el && orgFields[k].el.getAttribute('aria-invalid') === 'true'; });
  }

  function setOrgValue(id, value) {
    var el = $(id);
    if (el) el.value = value == null ? '' : String(value);
  }

  function clearOrgInvalid() {
    Object.keys(orgFields).forEach(function (k) { if (orgFields[k].el) orgFields[k].el.removeAttribute('aria-invalid'); });
  }

  function resetOrgForm(keepMessage) {
    if (evForm) ['evTitle', 'evPlace', 'evDesc'].forEach(function (id) { setOrgValue(id, ''); });
    clearOrgInvalid();
    orgState.editId = '';
    orgState.pending = false;
    if (!keepMessage) { orgState.key = ''; orgState.isErr = false; }
    paintOrgMsg();
  }

  function startEditEvent(li) {
    if (!li || !li._ev) return;
    if (!state.user) { openLogin('host', 'login', 'cardErrAuth'); return; }
    if (!li._ev.isMine) { setEvMsg(li, 'cardErrOwner', true); return; }
    var e = li._ev;
    if (evModal && evModal.classList.contains('open')) closeEventSheet();
    setOrgValue('evSport', e.sport);
    setOrgValue('evTitle', e.title);
    setOrgValue('evDay', String(+e.day || 0));
    setOrgValue('evTime', e.time);
    setOrgValue('evCap', e.cap);
    setOrgValue('evPlace', e.place);
    setOrgValue('evOrg', e.org);
    setOrgValue('evDesc', e.desc || '');
    clearOrgInvalid();
    orgState.editId = e.id;
    orgState.key = '';
    orgState.isErr = false;
    orgState.pending = false;
    paintOrgMsg();
    var org = $('organizer');
    if (org) org.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    window.setTimeout(function () {
      var title = $('evTitle');
      if (title) title.focus({ preventScroll: true });
    }, reduce ? 0 : 420);
  }

  if (orgCancel) {
    orgCancel.addEventListener('click', function () {
      if (orgState.pending) return;
      resetOrgForm();
      var sport = $('evSport');
      if (sport) sport.focus({ preventScroll: true });
    });
  }

  if (evForm) {
    Object.keys(orgFields).forEach(function (k) {
      var f = orgFields[k];
      if (!f.el) return;
      var evtName = f.el.tagName === 'SELECT' ? 'change' : 'input';
      f.el.addEventListener(evtName, function () {
        if (f.el.getAttribute('aria-invalid') === 'true' && f.test(f.el.value)) {
          f.el.removeAttribute('aria-invalid');
          if (orgState.isErr && !hasInvalidOrgField()) {
            orgState.key = '';
            orgState.isErr = false;
            paintOrgMsg();
          }
        }
      });
    });

    evForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (orgState.pending) return;
      if (!state.user) {
        orgState.key = 'orgErrAuth';
        orgState.isErr = true;
        paintOrgMsg();
        return;
      }
      var firstBad = null, firstKey = '';
      Object.keys(orgFields).forEach(function (k) {
        var f = orgFields[k];
        if (!f.el) return;
        if (f.test(f.el.value)) f.el.removeAttribute('aria-invalid');
        else {
          f.el.setAttribute('aria-invalid', 'true');
          if (!firstBad) { firstBad = f.el; firstKey = f.err; }
        }
      });
      if (firstBad) {
        orgState.key = firstKey;
        orgState.isErr = true;
        orgState.pending = false;
        paintOrgMsg();
        firstBad.focus();
        return;
      }
      var editingId = orgState.editId;
      if (!editingId && items.filter(function (li) { return li._ev && li._ev.isMine; }).length >= MAX_CUSTOM) {
        orgState.key = 'orgErrCount';
        orgState.isErr = true;
        paintOrgMsg();
        return;
      }
      var val = function (id) { var el = $(id); return el ? el.value.trim().replace(/\s+/g, ' ') : ''; };
      var payload = {
        sport: val('evSport').slice(0, 40),
        title: val('evTitle').slice(0, 80),
        desc: val('evDesc').slice(0, 140),
        day: +($('evDay') ? $('evDay').value : 0) || 0,
        time: val('evTime').slice(0, 16),
        place: val('evPlace').slice(0, 60),
        org: val('evOrg').slice(0, 40),
        cap: Math.round(+val('evCap'))
      };
      orgState.pending = true;
      orgState.key = 'orgWorking';
      orgState.isErr = false;
      paintOrgMsg();

      var req = editingId
        ? api('PATCH', '/api/events/' + encodeURIComponent(editingId), payload)
        : api('POST', '/api/events', payload);

      req.then(function (data) {
        var ev = data.event;
        orgState.pending = false;
        if (editingId) {
          replaceEvent(ev, false);
          resetOrgForm(true);
          orgState.key = 'orgEdited';
          orgState.sport = ev.sport;
          orgState.lastKey = ev.sportKey;
          orgState.isErr = false;
          paintOrgMsg();
          if (evState.filter !== 'all' && evState.filter !== ev.sportKey) setFilter('all');
          refreshEvents({ silent: true });
        } else {
          orgState.editId = '';
          orgState.key = 'orgDone';
          orgState.sport = ev.sport;
          orgState.lastKey = ev.sportKey;
          orgState.isErr = false;
          replaceEvent(ev, true);
          setFilter('all');
          paintOrgMsg();
          ['evTitle', 'evPlace', 'evDesc'].forEach(function (id) { setOrgValue(id, ''); });
          refreshEvents({ silent: true });
        }
        var see = orgMsg ? orgMsg.querySelector('a') : null;
        if (see) see.focus({ preventScroll: true });
      }, function (err) {
        orgState.pending = false;
        if (isAuthErr(err)) {
          state.user = null;
          paintUser();
          orgState.editId = '';
          orgState.key = 'orgErrAuth';
          orgState.isErr = true;
          paintOrgMsg();
          return;
        }
        var first = null, firstKey = '';
        if (err.fields) {
          Object.keys(err.fields).forEach(function (k) {
            var f = orgFields[k];
            if (!f || !f.el) return;
            f.el.setAttribute('aria-invalid', 'true');
            if (!first) { first = f.el; firstKey = f.err; }
          });
        }
        orgState.isErr = true;
        if (first) {
          orgState.key = firstKey;
          paintOrgMsg();
          first.focus();
        } else {
          orgState.key = err.code === 'validation' ? 'orgErrForm' : errKey(err);
          paintOrgMsg();
        }
        if (err.code === 'not_owner' || err.code === 'event_not_found') refreshEvents({ silent: true });
      });
    });
  }
  /* ============================================================
     NAV: scrolled state, mobile panel, active section
     ============================================================ */
  var nav = $('nav');
  var navToggle = $('navToggle');
  var navLinks = $('navLinks');

  function onScroll() {
    if (nav) nav.classList.toggle('scrolled', window.scrollY > 24);
    queueScroll();
  }
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  function setMenu(open) {
    if (!navLinks || !navToggle) return;
    navLinks.classList.toggle('open', open);
    navToggle.setAttribute('aria-expanded', String(open));
  }
  if (navToggle && navLinks) {
    navToggle.addEventListener('click', function (e) {
      e.stopPropagation();
      setMenu(!navLinks.classList.contains('open'));
    });
    $$('a', navLinks).forEach(function (a) { a.addEventListener('click', function () { setMenu(false); }); });
    document.addEventListener('click', function (e) {
      if (navLinks.classList.contains('open') && nav && !nav.contains(e.target)) setMenu(false);
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth > 900) setMenu(false);
    });
  }

  var navAnchors = $$('.nav-links a[href^="#"]');
  if ('IntersectionObserver' in window) {
    var secMap = new Map();
    navAnchors.forEach(function (a) {
      var sec = document.querySelector(a.getAttribute('href'));
      if (sec) secMap.set(sec, a);
    });
    if (secMap.size) {
      var live = new Set();
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) live.add(en.target); else live.delete(en.target);
        });
        var pick = null;
        live.forEach(function (sec) { if (!pick) pick = sec; });
        navAnchors.forEach(function (a) { a.classList.remove('active'); a.removeAttribute('aria-current'); });
        var link = pick ? secMap.get(pick) : null;
        if (link) { link.classList.add('active'); link.setAttribute('aria-current', 'true'); }
      }, { rootMargin: '-42% 0px -52% 0px', threshold: 0 });
      secMap.forEach(function (a, sec) { io.observe(sec); });
    }
  }

  /* ============================================================
     ACCOUNTS — real registration and sign-in against /api/auth/*.
     The browser only keeps the HttpOnly session cookie set by the
     server; no account details or passwords are stored in localStorage.
     ============================================================ */
  var ROLE = {
    member: { sub: 'login.subMember', hint: 'login.hintMember', submit: 'login.submitMember', done: 'login.doneMember', cta: 'login.ctaMember', label: 'role.member', href: '#events' },
    host: { sub: 'login.subHost', hint: 'login.hintHost', submit: 'login.submitHost', done: 'login.doneHost', cta: 'login.ctaHost', label: 'role.host', href: '#host' },
    moderator: { sub: 'login.subMod', hint: 'login.hintMod', submit: 'login.submitMod', done: 'login.doneMod', cta: 'login.ctaMod', label: 'role.mod', href: '#events' }
  };
  var modal = $('loginModal');
  var loginCard = modal ? modal.querySelector('.login') : null;
  var loginForm = $('loginForm');
  var loginErr = $('loginErr');
  var fields = {
    name: { el: $('loginName'), err: $('errName'), key: 'login.errName', test: function (v) { return v.trim().length >= 2 && v.trim().length <= 60; } },
    email: { el: $('loginEmail'), err: $('errEmail'), key: 'login.errEmail', test: function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()); } },
    pass: { el: $('loginPass'), err: $('errPass'), key: 'login.errPass', test: function (v) { return state.authMode === 'signup' ? (v.length >= 8 && v.length <= 200) : v.length >= 1; } }
  };
  var passToggle = $('passToggle');
  var lastFocus = null;

  function paintEye() {
    if (!passToggle) return;
    var pass = fields.pass.el;
    var showing = pass.type === 'text';
    passToggle.setAttribute('aria-pressed', String(showing));
    passToggle.setAttribute('aria-label', t(showing ? 'login.hidePass' : 'login.showPass'));
    passToggle.classList.toggle('on', showing);
    var use = passToggle.querySelector('use');
    if (use) use.setAttribute('href', showing ? '#i-eye-off' : '#i-eye');
  }

  function renderDone() {
    if (!loginCard) return;
    var done = !!state.user;
    loginCard.classList.toggle('done', done);
    var doneEl = $('loginDone');
    if (doneEl) doneEl.hidden = !done;
    if (!done) return;
    var r = ROLE[state.role] || ROLE.member, u = state.user;
    $('loginDoneTitle').textContent = t('login.doneTitle', { name: firstName(u.name) });
    $('loginDoneText').textContent = t(r.done);
    $('loginDoneAvatar').textContent = initials(u.name);
    $('loginDoneName').textContent = u.name;
    $('loginDoneMeta').textContent = t(r.label) + ' · ' + u.email;
    var cta = $('loginDoneCta');
    cta.textContent = t(r.cta);
    cta.setAttribute('href', r.href);
    var lo = $('logoutBtn');
    if (lo) lo.textContent = t('login.logout');
  }

  function paintLoginNotice() {
    if (!loginErr) return;
    var key = state.loginNotice;
    loginErr.hidden = !key;
    loginErr.textContent = key ? t(key) : '';
  }

  function paintRole() {
    if (!loginCard) return;
    var r = ROLE[state.role] || ROLE.member;
    var signup = state.authMode === 'signup';
    loginCard.dataset.role = state.role;
    loginCard.dataset.authmode = state.authMode;
    $$('.role', loginCard).forEach(function (b) {
      var on = b.dataset.role === state.role;
      b.setAttribute('aria-selected', String(on));
      b.setAttribute('aria-disabled', String(signup && b.dataset.role === 'moderator'));
      b.tabIndex = on ? 0 : -1;
    });
    $$('.auth-tab', loginCard).forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.authmode === state.authMode));
    });
    $('loginTitle').textContent = t(signup ? 'login.titleSignup' : 'login.title');
    $('loginSub').textContent = signup ? t('login.subSignup') : t(r.sub);
    $('roleHintText').textContent = signup
      ? t(state.role === 'host' ? 'login.hintHostSignup' : 'login.hintMemberSignup')
      : t(r.hint);
    if (fields.name.el) {
      fields.name.el.disabled = !signup;
      fields.name.el.setAttribute('autocomplete', signup ? 'name' : 'off');
    }
    if (fields.pass.el) {
      fields.pass.el.setAttribute('autocomplete', signup ? 'new-password' : 'current-password');
    }
    $$('.field-name', loginCard).forEach(function (el) {
      if (signup) el.removeAttribute('aria-hidden'); else el.setAttribute('aria-hidden', 'true');
    });
    var submit = $('loginSubmit');
    var submitText = $('loginSubmitText');
    if (submit) {
      submit.disabled = !!state.loginPending;
      submit.setAttribute('aria-busy', String(!!state.loginPending));
    }
    if (submitText) {
      submitText.textContent = state.loginPending
        ? t(signup ? 'login.creating' : 'login.loggingIn')
        : t(signup ? (state.role === 'host' ? 'login.createHost' : 'login.createMember') : r.submit);
    }
    paintLoginNotice();
    paintEye();
    renderDone();
  }

  function paintUser() {
    var btn = $('loginBtn');
    if (!btn) return;
    if (state.user) {
      btn.classList.add('signed');
      $('loginAvatar').textContent = initials(state.user.name);
      $('loginBtnText').textContent = firstName(state.user.name);
      btn.setAttribute('aria-label', t('navAccount', { name: state.user.name }));
    } else {
      btn.classList.remove('signed');
      $('loginAvatar').textContent = '';
      $('loginBtnText').textContent = t('navLogin');
      btn.setAttribute('aria-label', t('navLogin'));
    }
    var orgAuth = $('orgAuth');
    if (orgAuth) orgAuth.hidden = !!state.user;
    fillOrganizer();
  }

  function setFieldError(key, on) {
    var f = fields[key];
    if (!f || !f.el) return;
    var field = f.el.closest('.field');
    if (field) field.classList.toggle('invalid', on);
    f.el.setAttribute('aria-invalid', String(on));
    if (f.err) {
      var errKeyName = (key === 'pass' && state.authMode !== 'signup') ? 'login.errPassLogin' : f.key;
      f.err.textContent = on ? t(errKeyName) : '';
    }
  }
  function clearErrors() {
    Object.keys(fields).forEach(function (k) { setFieldError(k, false); });
  }
  function clearNotice() {
    state.loginNotice = '';
    paintLoginNotice();
  }

  function setAuthMode(mode) {
    state.authMode = mode === 'signup' ? 'signup' : 'login';
    if (state.authMode === 'signup' && state.role === 'moderator') state.role = 'member';
    clearErrors();
    clearNotice();
    paintRole();
  }

  function openLogin(role, mode, noticeKey) {
    if (!modal) return;
    lastFocus = document.activeElement;
    if (state.user) {
      state.role = state.user.role;
      state.authMode = 'login';
    } else {
      state.authMode = mode === 'signup' ? 'signup' : 'login';
      if (role && ROLE[role]) state.role = role;
      if (state.authMode === 'signup' && state.role === 'moderator') state.role = 'member';
    }
    state.loginNotice = noticeKey || '';
    state.loginPending = false;
    clearErrors();
    paintRole();
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    setBackgroundInert(true);
    setMenu(false);
    window.setTimeout(function () {
      if (!modal.classList.contains('open')) return;
      var target = state.user ? $('loginDoneCta') : (state.authMode === 'signup' && fields.name.el ? fields.name.el : fields.email.el);
      if (target) target.focus({ preventScroll: true });
    }, 70);
  }

  function closeLogin() {
    if (!modal || !modal.classList.contains('open')) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    if (!introVisible) setBackgroundInert(false);
    if (fields.pass.el && fields.pass.el.type === 'text') { fields.pass.el.type = 'password'; paintEye(); }
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
  }

  if (modal && loginCard) {
    var loginBtn = $('loginBtn');
    if (loginBtn) loginBtn.addEventListener('click', function () { openLogin(); });
    $$('[data-open-login]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.preventDefault();
        openLogin(el.dataset.openLogin, el.dataset.openMode || 'login');
      });
    });
    $$('[data-close-login]', modal).forEach(function (el) { el.addEventListener('click', closeLogin); });

    $$('.auth-tab', loginCard).forEach(function (b) {
      b.addEventListener('click', function () {
        if (state.loginPending) return;
        setAuthMode(b.dataset.authmode);
        var target = state.authMode === 'signup' ? fields.name.el : fields.email.el;
        if (target) target.focus({ preventScroll: true });
      });
    });

    $$('.role', loginCard).forEach(function (b, i, arr) {
      b.addEventListener('click', function () {
        if (state.authMode === 'signup' && b.dataset.role === 'moderator') return;
        state.role = b.dataset.role;
        paintRole();
      });
      b.addEventListener('keydown', function (e) {
        if (state.authMode === 'signup') return;
        var keys = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
        if (keys.indexOf(e.key) === -1) return;
        e.preventDefault();
        var rtl = document.documentElement.dir === 'rtl', n = i;
        if (e.key === 'Home') n = 0;
        else if (e.key === 'End') n = arr.length - 1;
        else {
          var fwd = e.key === 'ArrowDown' || ((e.key === 'ArrowRight') !== rtl);
          n = (i + (fwd ? 1 : -1) + arr.length) % arr.length;
        }
        state.role = arr[n].dataset.role;
        paintRole();
        arr[n].focus();
      });
    });

    if (passToggle) {
      passToggle.addEventListener('click', function () {
        var pass = fields.pass.el;
        pass.type = pass.type === 'password' ? 'text' : 'password';
        paintEye();
        pass.focus({ preventScroll: true });
      });
    }

    Object.keys(fields).forEach(function (k) {
      var f = fields[k];
      if (!f.el) return;
      f.el.addEventListener('input', function () {
        var wrap = f.el.closest('.field');
        if (wrap && wrap.classList.contains('invalid') && f.test(f.el.value)) {
          setFieldError(k, false);
          if (k === 'pass' && state.loginNotice) clearNotice();
        }
        if (state.loginNotice && state.loginNotice !== 'cardErrAuth') clearNotice();
      });
    });

    if (loginForm) {
      loginForm.addEventListener('submit', function (e) {
        e.preventDefault();
        if (state.loginPending) return;
        var signup = state.authMode === 'signup';
        var firstBad = null;
        ['name', 'email', 'pass'].forEach(function (k) {
          if (k === 'name' && !signup) { setFieldError('name', false); return; }
          var f = fields[k], ok = f.test(f.el.value);
          setFieldError(k, !ok);
          if (!ok && !firstBad) firstBad = f.el;
        });
        if (firstBad) { firstBad.focus(); return; }
        state.loginPending = true;
        state.loginNotice = '';
        paintRole();
        var payload = { email: fields.email.el.value.trim(), password: fields.pass.el.value };
        if (signup) {
          payload.name = fields.name.el.value.trim().replace(/\s+/g, ' ');
          payload.role = state.role === 'host' ? 'host' : 'member';
        }
        var req = signup ? api('POST', '/api/auth/register', payload) : api('POST', '/api/auth/login', payload);
        req.then(function (data) {
          state.loginPending = false;
          state.user = data.user;
          state.role = data.user.role;
          state.authMode = 'login';
          state.loginNotice = '';
          loginForm.reset();
          if (fields.pass.el.type === 'text') fields.pass.el.type = 'password';
          clearErrors();
          paintUser();
          paintRole();
          refreshEvents({ silent: true });
          var cta = $('loginDoneCta');
          if (cta) cta.focus({ preventScroll: true });
        }, function (err) {
          state.loginPending = false;
          if (err.fields) {
            var first = null;
            Object.keys(err.fields).forEach(function (k) {
              var fk = k === 'password' ? 'pass' : k;
              if (fields[fk] && fields[fk].el) {
                setFieldError(fk, true);
                if (!first) first = fields[fk].el;
              }
            });
            if (err.fields.role || !first) state.loginNotice = err.fields.role ? 'login.errRole' : 'errGeneric';
            paintRole();
            if (first) first.focus();
            return;
          }
          state.loginNotice = errKey(err);
          paintRole();
          if (signup && err.code === 'email_taken' && fields.email.el) {
            /* red outline on the email field, but a single copy of the message (the alert banner) */
            setFieldError('email', true);
            if (fields.email.err) fields.email.err.textContent = '';
            fields.email.el.focus({ preventScroll: true });
          }
        });
      });
    }

    var logoutBtn = $('logoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', function () {
        if (logoutBtn.disabled) return;
        var old = state.user;
        logoutBtn.disabled = true;
        api('POST', '/api/auth/logout', {}).then(function () {
          state.user = null;
          state.role = 'member';
          state.authMode = 'login';
          state.loginNotice = '';
          if (loginForm) loginForm.reset();
          if (fields.pass.el && fields.pass.el.type === 'text') { fields.pass.el.type = 'password'; paintEye(); }
          clearErrors();
          if (old) {
            var nm = $('evOrg');
            if (nm && nm.value.trim() === old.name) setOrgValue('evOrg', '');
          }
          if (orgState.editId) { resetOrgForm(); }
          paintUser();
          paintRole();
          refreshEvents({ silent: true });
          if (fields.email.el) fields.email.el.focus({ preventScroll: true });
        }, function (err) {
          state.loginNotice = errKey(err);
          paintRole();
        }).then(function () { logoutBtn.disabled = false; });
      });
    }

    modal.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeLogin(); return; }
      if (e.key !== 'Tab') return;
      var focusables = $$('button, a[href], input', modal).filter(function (el) {
        return el.tabIndex >= 0 && !el.disabled && el.offsetParent !== null && !el.closest('[hidden]') && getComputedStyle(el).display !== 'none';
      });
      if (!focusables.length) { e.preventDefault(); loginCard.focus(); return; }
      var first = focusables[0], last = focusables[focusables.length - 1];
      var active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || active === loginCard) { e.preventDefault(); last.focus(); }
      } else if (active === last) {
        e.preventDefault(); first.focus();
      }
    });
  }
  /* ============================================================
     EVENT SHEET — details, owner edit/cancel, and browser-local
     demo chats (group + private host chat). Chat messages live in
     localStorage under gather-chats and are labelled as demo in the UI.
     ============================================================ */
  var evModal = $('evModal');
  var evSheet = $('evSheet');
  var evSheetBody = $('evSheetBody');
  var evUi = { li: null, mode: '', lastFocus: null, confirmCancel: false, cancelTimer: 0, busy: false, error: '' };
  var chatPending = {};

  function chatSeeds(li, mode) {
    var info = evInfo(li);
    var out = [];
    if (mode === 'host') {
      out.push({ who: 'host', text: t('chatSeedHostPrivate') });
      return out;
    }
    out.push({ who: 'sys', text: t('chatJoined') });
    out.push({ who: 'host', text: t('chatSeedHost', { title: info.title }) });
    var others = Math.max(0, (+li._ev.taken || 0) - seatsOf(li));
    if (others >= 1) out.push({ who: 'm1', text: t('chatSeedM1') });
    if (others >= 2) out.push({ who: 'm2', text: t('chatSeedM2') });
    return out;
  }

  function appendMsg(frag, m, info) {
    if (!m || typeof m.text !== 'string') return;
    if (m.who === 'sys') {
      var sys = document.createElement('p');
      sys.className = 'msg-sys';
      sys.textContent = m.text;
      frag.appendChild(sys);
      return;
    }
    var you = m.who === 'you', host = m.who === 'host';
    var name, tag = '', seed;
    if (you) {
      name = state.user ? firstName(state.user.name) : t('chatYou');
      seed = initials(state.user ? state.user.name : t('chatYou'));
    } else if (host) {
      name = info.host || t('chatHostTag');
      tag = t('chatHostTag');
      seed = initials(name);
    } else {
      var idx = m.who === 'm2' ? 2 : m.who === 'm3' ? 3 : 1;
      name = t('chatM' + idx);
      seed = initials(name);
    }
    var row = document.createElement('div');
    row.className = 'msg ' + (you ? 'from-you' : (host ? 'from-host' : 'from-member'));
    var av = document.createElement('span');
    av.className = 'msg-av';
    av.setAttribute('aria-hidden', 'true');
    av.textContent = seed;
    var wrap = document.createElement('div');
    wrap.className = 'msg-wrap';
    var who = document.createElement('span');
    who.className = 'msg-who';
    who.textContent = name;
    if (tag) {
      who.appendChild(document.createTextNode(' '));
      var em = document.createElement('em');
      em.textContent = tag;
      who.appendChild(em);
    }
    var bubble = document.createElement('p');
    bubble.className = 'msg-bubble';
    bubble.textContent = m.text;
    wrap.appendChild(who);
    wrap.appendChild(bubble);
    row.appendChild(av);
    row.appendChild(wrap);
    frag.appendChild(row);
  }

  function chatTypingText(li, mode) {
    var p = chatPending[li.dataset.eid + '|' + mode];
    if (!p || !p.n) return '';
    var info = evInfo(li);
    var name = p.who === 'host' ? (info.host || t('chatHostTag')) : t('chatM' + (p.who === 'm2' ? 2 : p.who === 'm3' ? 3 : 1));
    return t('chatTyping', { name: name });
  }

  function updateChatTyping() {
    var logEl = $('chatLog');
    if (!logEl || !evUi.li || evUi.mode === 'details') return;
    var tp = logEl.querySelector('.msg-typing');
    var txt = chatTypingText(evUi.li, evUi.mode);
    if (txt) {
      if (!tp) {
        tp = document.createElement('p');
        tp.className = 'msg-typing';
        tp.setAttribute('aria-live', 'polite');
        logEl.appendChild(tp);
      }
      tp.textContent = txt;
      logEl.scrollTop = logEl.scrollHeight;
    } else if (tp) {
      tp.remove();
    }
  }

  function chatLogAppend(m) {
    var logEl = $('chatLog');
    if (!logEl || !evUi.li) return;
    var info = evInfo(evUi.li);
    var typing = logEl.querySelector('.msg-typing');
    var frag = document.createDocumentFragment();
    appendMsg(frag, m, info);
    if (typing) logEl.insertBefore(frag, typing); else logEl.appendChild(frag);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function renderChatMessages() {
    var logEl = $('chatLog');
    if (!logEl || !evUi.li || evUi.mode === 'details') return;
    var li = evUi.li, mode = evUi.mode, info = evInfo(li);
    var chat = chatFor(li, mode, true);
    var frag = document.createDocumentFragment();
    chatSeeds(li, mode).concat(chat.msgs || []).forEach(function (m) { appendMsg(frag, m, info); });
    logEl.appendChild(frag);
    updateChatTyping();
    logEl.scrollTop = logEl.scrollHeight;
  }

  function scheduleReply(li, mode) {
    var key = li.dataset.eid + '|' + mode;
    var chat = chatFor(li, mode, true);
    var who = 'host';
    if (mode === 'group') {
      var others = Math.max(0, (+li._ev.taken || 0) - seatsOf(li));
      var seq = others >= 2 ? ['host', 'm1', 'm2'] : (others >= 1 ? ['host', 'm1'] : ['host']);
      var turn = 0;
      (chat.msgs || []).forEach(function (m) { if (m && m.who === 'you') turn++; });
      who = seq[Math.max(0, turn - 1) % seq.length];
    }
    var p = chatPending[key] || (chatPending[key] = { who: who, n: 0 });
    p.who = who;
    p.n++;
    updateChatTyping();
    window.setTimeout(function () {
      var cur = chatPending[key];
      if (cur) { cur.n--; if (cur.n <= 0) delete chatPending[key]; }
      /* the game may have been cancelled or removed while the reply was "typing":
         never recreate a browser-local chat for a game that is no longer on the board */
      if (!li._ev || !liById(li._ev.id)) { updateChatTyping(); return; }
      var ch = chatFor(li, mode, true);
      var reply = { who: who, text: t(who === 'host' ? 'chatAutoHost' : 'chatAutoMember') };
      ch.msgs.push(reply);
      saveChats();
      if (evModal && evModal.classList.contains('open') && evUi.li === li && evUi.mode === mode && $('chatLog')) {
        chatLogAppend(reply);
        updateChatTyping();
      }
    }, 900);
  }

  function sendChatMessage() {
    var input = $('chatInput');
    if (!input || !evUi.li || !evUi.mode || evUi.mode === 'details') return;
    var text = input.value.replace(/\s+/g, ' ').trim();
    if (!text) { input.focus({ preventScroll: true }); return; }
    text = text.slice(0, 500);
    var li = evUi.li, mode = evUi.mode;
    var chat = chatFor(li, mode, true);
    if (mode === 'group' && !chat.joined) { chat.joined = true; paint(li); }
    var msg = { who: 'you', text: text };
    chat.msgs.push(msg);
    saveChats();
    input.value = '';
    chatLogAppend(msg);
    scheduleReply(li, mode);
    input.focus({ preventScroll: true });
  }

  function setSheetMode(mode) {
    if (!evUi.li || !evUi.mode) return;
    if (mode === 'group') {
      if (!isJoined(evUi.li)) return;
      var ch = chatFor(evUi.li, 'group', true);
      if (!ch.joined) { ch.joined = true; saveChats(); paint(evUi.li); }
    }
    evUi.mode = mode;
    evUi.error = '';
    renderEventSheet();
    window.setTimeout(function () {
      if (!evModal || !evModal.classList.contains('open')) return;
      var input = $('chatInput');
      if (input) input.focus({ preventScroll: true });
      else if (evSheet) evSheet.focus({ preventScroll: true });
    }, 60);
  }

  function resetCancelConfirm() {
    evUi.confirmCancel = false;
    if (evUi.cancelTimer) { window.clearTimeout(evUi.cancelTimer); evUi.cancelTimer = 0; }
  }

  function cancelOwnedEvent(li) {
    if (!li || !li._ev || evUi.busy) return;
    var id = li._ev.id;
    evUi.busy = true;
    evUi.error = '';
    renderEventSheet();
    api('DELETE', '/api/events/' + encodeURIComponent(id)).then(function () {
      evUi.busy = false;
      resetCancelConfirm();
      var cur = liById(id);
      var sport = (li._ev && li._ev.sport) || '';
      closeEventSheet();
      if (cur) removeCard(cur);
      applyFilter(true);
      flashEv('evCancelled', { sport: sport }, false, 7000);
      refreshEvents({ silent: true });
    }, function (err) {
      evUi.busy = false;
      resetCancelConfirm();
      if (isAuthErr(err)) {
        state.user = null;
        paintUser();
        closeEventSheet();
        openLogin('host', 'login', 'cardErrAuth');
        return;
      }
      if (err.code === 'event_not_found') {
        closeEventSheet();
        var gone = liById(id);
        if (gone) removeCard(gone);
        applyFilter(true);
        refreshEvents({ silent: true });
        return;
      }
      evUi.error = errKey(err);
      renderEventSheet();
    });
  }

  function renderEventSheet() {
    if (!evSheet || !evSheetBody || !evUi.li || !evUi.mode) return;
    var li = evUi.li, mode = evUi.mode;
    var e = li._ev;
    if (!e) return;
    var prevInput = $('chatInput');
    var draft = prevInput ? prevInput.value : '';
    var info = evInfo(li);
    var joined = isJoined(li);
    var waitlisted = isWaitOf(li);
    var seats = seatsOf(li);
    var chG = chatFor(li, 'group', false);
    var inChat = !!(chG && chG.joined);
    var hostName = info.host || t('chatHostTag');
    var html = '';
    evSheet.dataset.mode = mode;
    if (mode === 'details') {
      var left = Math.max(0, (+e.cap || 0) - (+e.taken || 0));
      var spots = left > 0 ? t('left', { left: left, cap: e.cap }) : t('full', { cap: e.cap });
      var status = joined ? t('joinedWith', { n: seats }) : (waitlisted ? t('onWait') : t('evStatusNone'));
      var about = e.desc || t('evNoDesc');
      var fact = function (k, v) {
        return '<div class="evfact"><dt>' + esc(t(k)) + '</dt><dd>' + esc(v || '—') + '</dd></div>';
      };
      var actions = '';
      if (joined) {
        actions += '<button class="btn btn-blue" type="button" data-sheet-act="group"><svg aria-hidden="true"><use href="#i-chat"/></svg><span>' + esc(t(inChat ? 'openChat' : 'joinChat')) + '</span></button>';
      }
      actions += '<button class="btn btn-line" type="button" data-sheet-act="host"><svg aria-hidden="true"><use href="#i-chat"/></svg><span>' + esc(t('chatHost')) + '</span></button>';
      var owner = '';
      if (e.isMine) {
        owner =
          '<div class="evsheet-owner">' +
            '<span class="evsheet-owner-k">' + esc(t('evOwnerLabel')) + '</span>' +
            '<div class="evsheet-owner-actions">' +
              '<button class="btn btn-line" type="button" data-sheet-act="edit"><svg aria-hidden="true"><use href="#i-edit"/></svg><span>' + esc(t('editGame')) + '</span></button>' +
              '<button class="btn btn-danger-line" type="button" data-sheet-act="cancel"' + (evUi.busy ? ' disabled' : '') + '><svg aria-hidden="true"><use href="#i-trash"/></svg><span>' + esc(t(evUi.confirmCancel ? 'cancelConfirm' : (evUi.busy ? 'cancelling' : 'cancelGame'))) + '</span></button>' +
            '</div>' +
          '</div>';
      }
      html +=
        '<span class="eyebrow"><i aria-hidden="true"></i><span>' + esc(info.sport || t('aboutEvent')) + '</span></span>' +
        '<h2 class="evsheet-title" id="evSheetTitle" dir="auto">' + esc(info.title) + '</h2>' +
        '<p class="evsheet-sub">' + esc(info.when) + '</p>' +
        ((+e.waitlistCount || 0) > 0 && !joined ? '<p class="evwait">' + esc(t('waitlistCount', { n: e.waitlistCount })) + '</p>' : '') +
        '<dl class="evfacts">' +
          fact('evHostLabel', hostName) +
          fact('evPlaceLabel', info.place) +
          fact('evPlacesLabel', spots) +
          fact('evStatusLabel', status) +
        '</dl>' +
        '<div class="evabout"><h3>' + esc(t('aboutEvent')) + '</h3><p dir="auto">' + esc(about) + '</p></div>' +
        '<div class="evsheet-actions">' + actions + '</div>' +
        owner +
        (evUi.error ? '<p class="sheet-err" role="alert">' + esc(t(evUi.error)) + '</p>' : '');
    } else {
      var isGroup = mode === 'group';
      var eyebrow = t(isGroup ? 'chatGroupEyebrow' : 'chatHostEyebrow');
      var sub = t(isGroup ? 'chatGroupSub' : 'chatHostSub', { host: hostName });
      var foot = '<button class="evsheet-link" type="button" data-sheet-act="details"><svg aria-hidden="true"><use href="#i-info"/></svg><span>' + esc(t('details')) + '</span></button>';
      if (isGroup) {
        foot += '<button class="evsheet-link" type="button" data-sheet-act="host"><svg aria-hidden="true"><use href="#i-chat"/></svg><span>' + esc(t('chatHost')) + '</span></button>';
      } else if (joined) {
        foot += '<button class="evsheet-link" type="button" data-sheet-act="group"><svg aria-hidden="true"><use href="#i-chat"/></svg><span>' + esc(t(inChat ? 'openChat' : 'joinChat')) + '</span></button>';
      }
      html +=
        '<span class="eyebrow"><i aria-hidden="true"></i><span>' + esc(eyebrow) + '</span></span>' +
        '<h2 class="evsheet-title" id="evSheetTitle" dir="auto">' + esc(info.title) + '</h2>' +
        '<p class="evsheet-sub">' + esc(sub) + '</p>' +
        '<div class="chat">' +
          '<div class="chat-log" id="chatLog" role="log" aria-live="polite" aria-label="' + esc(eyebrow) + '" tabindex="0"></div>' +
          '<form class="chat-form" id="chatForm" novalidate>' +
            '<label class="sr" for="chatInput">' + esc(t('chatLabel')) + '</label>' +
            '<input class="chat-input" id="chatInput" name="message" type="text" autocomplete="off" maxlength="500" placeholder="' + esc(t('chatPlaceholder')) + '">' +
            '<button class="chat-send" type="submit" aria-label="' + esc(t('chatSend')) + '"><svg aria-hidden="true" class="flip"><use href="#i-send"/></svg><span>' + esc(t('chatSend')) + '</span></button>' +
          '</form>' +
          '<p class="chat-fine">' + esc(t('chatFine')) + '</p>' +
        '</div>' +
        '<div class="evsheet-foot">' + foot + '</div>';
    }
    evSheetBody.innerHTML = html;
    $$('[data-sheet-act]', evSheetBody).forEach(function (b) {
      b.addEventListener('click', function () {
        var act = b.dataset.sheetAct;
        if (act === 'edit') {
          var target = evUi.li;
          resetCancelConfirm();
          closeEventSheet();
          startEditEvent(target);
          return;
        }
        if (act === 'cancel') {
          if (evUi.busy) return;
          if (!evUi.confirmCancel) {
            evUi.confirmCancel = true;
            if (evUi.cancelTimer) window.clearTimeout(evUi.cancelTimer);
            evUi.cancelTimer = window.setTimeout(function () {
              evUi.cancelTimer = 0;
              evUi.confirmCancel = false;
              if (evModal && evModal.classList.contains('open') && evUi.mode === 'details') renderEventSheet();
            }, 4000);
            renderEventSheet();
            var again = evSheetBody.querySelector('[data-sheet-act="cancel"]');
            if (again) again.focus({ preventScroll: true });
            return;
          }
          resetCancelConfirm();
          cancelOwnedEvent(evUi.li);
          return;
        }
        setSheetMode(act);
      });
    });
    if (mode !== 'details') {
      var input = $('chatInput'), form = $('chatForm');
      if (input && draft) input.value = draft;
      if (form) form.addEventListener('submit', function (e) { e.preventDefault(); sendChatMessage(); });
      renderChatMessages();
    }
  }

  function openEventSheet(li, mode, fromEl) {
    if (!evModal || !evSheet || !evSheetBody) return;
    closeAllMenus();
    mode = mode || 'details';
    if (mode === 'group') {
      if (!isJoined(li)) {
        mode = 'details';
      } else {
        var ch = chatFor(li, 'group', true);
        if (!ch.joined) { ch.joined = true; saveChats(); paint(li); }
      }
    }
    resetCancelConfirm();
    evUi.li = li;
    evUi.mode = mode;
    evUi.error = '';
    evUi.busy = false;
    evUi.lastFocus = fromEl || document.activeElement;
    renderEventSheet();
    evModal.classList.add('open');
    evModal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    setBackgroundInert(true);
    setMenu(false);
    window.setTimeout(function () {
      if (!evModal.classList.contains('open')) return;
      var input = $('chatInput');
      if (input) input.focus({ preventScroll: true });
      else if (evSheet) evSheet.focus({ preventScroll: true });
    }, 80);
  }

  function closeEventSheet() {
    if (!evModal || !evModal.classList.contains('open')) return;
    evModal.classList.remove('open');
    evModal.setAttribute('aria-hidden', 'true');
    var f = evUi.lastFocus;
    evUi.li = null;
    evUi.mode = '';
    evUi.error = '';
    evUi.busy = false;
    resetCancelConfirm();
    if (!(modal && modal.classList.contains('open'))) {
      document.body.classList.remove('modal-open');
      if (!introVisible) setBackgroundInert(false);
    }
    if (f && document.contains(f) && f.focus) f.focus({ preventScroll: true });
  }

  if (evModal && evSheet) {
    $$('[data-ev-close]', evModal).forEach(function (el) { el.addEventListener('click', closeEventSheet); });
    evModal.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeEventSheet(); return; }
      if (e.key !== 'Tab') return;
      var focusables = $$('button, a[href], input, [tabindex="0"]', evModal).filter(function (el) {
        return el.tabIndex >= 0 && !el.disabled && el.offsetParent !== null && !el.closest('[hidden]');
      });
      if (!focusables.length) { e.preventDefault(); evSheet.focus(); return; }
      var first = focusables[0], last = focusables[focusables.length - 1];
      var active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || active === evSheet) { e.preventDefault(); last.focus(); }
      } else if (active === last) {
        e.preventDefault(); first.focus();
      }
    });
  }

  /* ============================================================
     i18n APPLY
     ============================================================ */
  function apply(l) {
    lang = I18N[l] ? l : 'en';
    var d = document.documentElement;
    d.lang = lang;
    d.dir = lang === 'ar' ? 'rtl' : 'ltr';
    $$('[data-i18n]').forEach(function (n) { n.textContent = t(n.dataset.i18n); });
    $$('[data-i18n-attr]').forEach(function (n) {
      n.dataset.i18nAttr.split(';').forEach(function (p) {
        var i = p.indexOf(':');
        if (i > 0) n.setAttribute(p.slice(0, i), t(p.slice(i + 1)));
      });
    });
    document.title = t('title');
    var md = document.querySelector('meta[name="description"]');
    if (md) md.content = t('desc');
    $$('.lang button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.lang === lang)); });
    items.forEach(paint);
    if (evModal && evModal.classList.contains('open')) renderEventSheet();
    if (lastStats) paintStats(lastStats);
    paintHost();
    paintOrgMsg();
    paintUser();
    paintRole();
    updateCount();
    renderEvState();
    paintEvFlash();
    /* re-label generic empty/error chrome, not data */
    paintIntroCopy(state.shot);
    store('gather-lang', lang);
  }

  $$('.lang button').forEach(function (b) {
    b.addEventListener('click', function () {
      apply(b.dataset.lang);
      setMenu(false);
    });
  });
  /* ============================================================
     INTRO FILM — 2 seconds of flashing sports photos, then the
     last frame becomes the logo pill (no balls)
     ============================================================ */
  var intro = $('intro');
  var introMorph = $('introMorph');
  var introWipe = $('introWipe');
  var introBar = $('introBar');
  var introFlash = $('introFlash');
  var introStage = intro ? intro.querySelector('.intro-stage') : null;
  var shots = intro ? $$('.shot', intro) : [];
  var introTimers = [];
  var introAnims = [];
  var introRunning = false;
  var introVisible = false;
  /* 2s total: 1.51s of flashing photos + 0.27s morph + 0.19s handoff to the hero */
  var SHOT_LEN = [400, 370, 370, 370];
  var MORPH_DUR = 300;
  var REVEAL_DUR = 150;
  var SHOTTOTAL = SHOT_LEN.reduce(function (a, b) { return a + b; }, 0);
  var SHOT_START = SHOT_LEN.map(function (_, i) { return SHOT_LEN.slice(0, i).reduce(function (a, b) { return a + b; }, 0); });

  function setBackgroundInert(on) {
    $$('header.nav, main, footer').forEach(function (el) {
      if (on) el.setAttribute('inert', ''); else el.removeAttribute('inert');
    });
  }

  function paintIntroCopy(i) {
    var sport = $('introSport'), line = $('introLine'), num = $('introNum');
    if (!sport) return;
    var n = Math.min(3, Math.max(0, i | 0));
    sport.textContent = t('in' + (n + 1));
    line.textContent = t('in' + (n + 1) + 'l');
    if (num) num.textContent = '0' + (n + 1);
  }

  /* each photo slams in from depth for the length of one flash cut */
  var SHOT_IN = [
    [ { opacity: 0, transform: 'translate3d(-6%, 3%, -180px) rotateY(16deg) rotateX(3deg) scale(1.2)' },
      { opacity: 1, offset: .42 },
      { opacity: 1, transform: 'translate3d(0, 0, 0) rotateY(0deg) rotateX(0deg) scale(1.08)' } ],
    [ { opacity: 0, transform: 'translate3d(6%, -3%, -180px) rotateY(-16deg) rotateX(-3deg) scale(1.2)' },
      { opacity: 1, offset: .42 },
      { opacity: 1, transform: 'translate3d(0, 0, 0) rotateY(0deg) rotateX(0deg) scale(1.08)' } ],
    [ { opacity: 0, transform: 'translate3d(0, 5%, -170px) rotateX(12deg) scale(1.2)' },
      { opacity: 1, offset: .42 },
      { opacity: 1, transform: 'translate3d(0, 0, 0) rotateX(0deg) scale(1.08)' } ],
    [ { opacity: 0, transform: 'translate3d(0, 0, -200px) rotateX(-8deg) scale(1.24)' },
      { opacity: 1, offset: .42 },
      { opacity: 1, transform: 'translate3d(0, 0, 0) rotateX(0deg) scale(1.08)' } ]
  ];
  /* fast zoom/pan inside every flashing photo */
  var SHOT_PAN = [
    [ { transform: 'scale(1.34) translate3d(3.5%, 2%, 0)' }, { transform: 'scale(1.08) translate3d(-1.2%, -.8%, 0)' } ],
    [ { transform: 'scale(1.28) translate3d(-3%, 4%, 0)' }, { transform: 'scale(1.08) translate3d(1.4%, -2%, 0)' } ],
    [ { transform: 'scale(1.2) translate3d(2.5%, -1.5%, 0)' }, { transform: 'scale(1.28) translate3d(-2%, 2%, 0)' } ],
    [ { transform: 'scale(1.34) translate3d(-2%, 1.5%, 0)' }, { transform: 'scale(1.06) translate3d(1.6%, -1.2%, 0)' } ]
  ];

  function track(a) { if (a) introAnims.push(a); return a; }
  function cancelIntroAnims() {
    introAnims.forEach(function (a) { try { a.cancel(); } catch (e) {} });
    introAnims = [];
    shots.forEach(function (el) {
      el._anim = null;
      $$('img', el).forEach(function (img) { img._anim = null; });
    });
    [introWipe, introFlash, introStage].forEach(function (el) { if (el) el._anim = null; });
  }

  /* light flash + quick camera jolt on every cut */
  function impact(strength) {
    if (!introRunning || reduce) return;
    if (introStage && introStage.animate) {
      if (introStage._anim) { try { introStage._anim.cancel(); } catch (e) {} }
      introStage._anim = track(introStage.animate([
        { transform: 'translate3d(0,0,0) rotate(0deg)' },
        { transform: 'translate3d(-7px,5px,0) rotate(-.28deg)', offset: .24 },
        { transform: 'translate3d(6px,-4px,0) rotate(.24deg)', offset: .52 },
        { transform: 'translate3d(-2px,1px,0) rotate(-.08deg)', offset: .78 },
        { transform: 'translate3d(0,0,0) rotate(0deg)' }
      ], { duration: 190, easing: 'ease-out' }));
    }
    if (introFlash && introFlash.animate) {
      if (introFlash._anim) { try { introFlash._anim.cancel(); } catch (e) {} }
      introFlash._anim = track(introFlash.animate([
        { opacity: 0 },
        { opacity: strength || .5, offset: .18 },
        { opacity: 0 }
      ], { duration: 200, easing: 'ease-out' }));
    }
  }

  function sweep() {
    if (!introWipe || !introWipe.animate || !introRunning) return;
    if (introWipe._anim) { try { introWipe._anim.cancel(); } catch (e) {} }
    introWipe._anim = track(introWipe.animate([
      { transform: 'translateX(-125%) skewX(-14deg)', opacity: 0 },
      { transform: 'translateX(-45%) skewX(-14deg)', opacity: 1, offset: .3 },
      { transform: 'translateX(55%) skewX(-14deg)', opacity: 1, offset: .7 },
      { transform: 'translateX(125%) skewX(-14deg)', opacity: 0 }
    ], { duration: 230, easing: 'cubic-bezier(.55,0,.3,1)' }));
  }

  function showShot(n) {
    if (!introRunning) return;
    state.shot = n;
    shots.forEach(function (el, i) {
      if (el._anim) { try { el._anim.cancel(); } catch (e) {} el._anim = null; }
      if (i === n) {
        el.classList.remove('leaving');
        el.classList.add('active');
        if (reduce || !el.animate) return;
        /* photo slams in for the cut, then keeps pushing in until the next flash */
        el._anim = track(el.animate(SHOT_IN[n], { duration: 250, easing: 'cubic-bezier(.16,.84,.24,1)', fill: 'both' }));
        $$('img', el).forEach(function (img) {
          if (img._anim) { try { img._anim.cancel(); } catch (e) {} }
          img._anim = track(img.animate(SHOT_PAN[n], { duration: SHOT_LEN[n] + 240, easing: 'cubic-bezier(.2,.6,.3,1)', fill: 'both' }));
        });
      } else {
        el.classList.remove('active', 'leaving');
      }
    });
    paintIntroCopy(n);
    if (reduce) return;
    impact(n === 3 ? .32 : .58);
    var sport = $('introSport'), line = $('introLine');
    if (sport && sport.animate) {
      track(sport.animate([{ opacity: 0, transform: 'translateY(22px)' }, { opacity: 1, transform: 'none' }], { duration: 250, easing: 'cubic-bezier(.22,1,.36,1)' }));
      track(line.animate([{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'none' }], { duration: 250, delay: 35, fill: 'backwards', easing: 'cubic-bezier(.22,1,.36,1)' }));
    }
  }

  function startMorph() {
    if (!introRunning) return;
    var pill = $('pill');
    if (!pill || !introMorph || !introMorph.animate) { revealHero(); return; }
    var r = pill.getBoundingClientRect();
    var w = window.innerWidth, h = window.innerHeight;
    var size = Math.max(96, Math.min(w, h) * 0.24);
    var s = { left: w / 2 - size / 2, top: h * 0.47 - size / 2, width: size, height: size };
    intro.classList.add('morphing');
    var from = { left: s.left + 'px', top: s.top + 'px', width: s.width + 'px', height: s.height + 'px', borderRadius: '50%', opacity: 1 };
    var to = { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: Math.min(r.height, r.width) / 2 + 'px', opacity: 1 };
    /* the last frame becomes a collage circle that tips back, then snaps onto the logo pill */
    introAnims.push(introMorph.animate([
      Object.assign({}, from, { transform: 'perspective(1100px) translateZ(0) rotateX(28deg) scale(.78)', offset: 0, easing: 'cubic-bezier(.45,0,.35,1)' }),
      Object.assign({}, from, { transform: 'perspective(1100px) translateZ(40px) rotateX(5deg) scale(1.06)', offset: .34, easing: 'cubic-bezier(.3,.55,.2,1)' }),
      Object.assign({}, to, { transform: 'perspective(1100px) translateZ(0) rotateX(0deg) scale(1)', offset: 1 })
    ], { duration: MORPH_DUR, fill: 'both' }));
    introTimers.push(window.setTimeout(function () {
      if (introRunning) revealHero();
    }, MORPH_DUR - 30));
  }

  function revealHero() {
    if (!intro || intro.classList.contains('done')) return;
    introRunning = false;
    intro.classList.add('reveal');
    document.documentElement.classList.add('go');
    state.introDone = true;
    if (reduce || !intro.animate) { finishNow(); return; }
    var fade = intro.animate([{ opacity: 1 }, { opacity: 0 }], { duration: REVEAL_DUR, easing: 'ease', fill: 'forwards' });
    introTimers.push(window.setTimeout(finishNow, REVEAL_DUR + 40));
    fade.finished.then(function () { /* the timer cleans up */ }).catch(function () {});
  }

  function finishNow() {
    introRunning = false;
    introVisible = false;
    introTimers.forEach(clearTimeout); introTimers = [];
    cancelIntroAnims();
    if (intro) {
      intro.classList.add('done');
      intro.classList.remove('morphing', 'reveal');
      intro.style.opacity = '';
      shots.forEach(function (el) { el.classList.remove('active', 'leaving'); });
    }
    if (introMorph) introMorph.style.cssText = '';
    document.body.classList.remove('intro-lock');
    setBackgroundInert(false);
    document.documentElement.classList.add('go');
    state.introDone = true;
    scheduleLive();
  }

  function skipIntro() {
    if (!introVisible) return;
    if (!introRunning) { finishNow(); return; }
    introRunning = false;
    introTimers.forEach(clearTimeout); introTimers = [];
    cancelIntroAnims();
    intro.classList.remove('morphing');
    intro.classList.add('reveal');
    document.documentElement.classList.add('go');
    state.introDone = true;
    if (reduce || !intro.animate) { finishNow(); return; }
    var f = intro.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease', fill: 'forwards' });
    var ended = false;
    var end = function () { if (ended) return; ended = true; finishNow(); };
    f.finished.then(end).catch(end);
    introTimers.push(window.setTimeout(end, 230));
  }

  function runIntro() {
    if (!intro) {
      document.documentElement.classList.add('go');
      state.introDone = true;
      scheduleLive();
      return;
    }
    if (reduce || !Element.prototype.animate) { finishNow(); return; }
    introVisible = true;
    introRunning = true;
    document.documentElement.classList.remove('go');
    document.body.classList.add('intro-lock');
    setBackgroundInert(true);
    intro.classList.remove('done', 'reveal', 'morphing');
    shots.forEach(function (el) { el.classList.remove('active', 'leaving'); });
    if (introBar && introBar.animate) {
      introAnims.push(introBar.animate([{ width: '0%' }, { width: '100%' }], { duration: SHOTTOTAL + MORPH_DUR, easing: 'linear', fill: 'forwards' }));
    }
    SHOT_START.forEach(function (start, n) {
      if (n > 0) introTimers.push(window.setTimeout(sweep, Math.max(0, start - 110)));
      introTimers.push(window.setTimeout(function () { showShot(n); }, start));
    });
    introTimers.push(window.setTimeout(startMorph, SHOTTOTAL));
  }

  var introSkipBtn = $('introSkip');
  if (introSkipBtn) introSkipBtn.addEventListener('click', skipIntro);

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (introVisible) { skipIntro(); return; }
    if (openMenuLi) { closeJoinMenu(openMenuLi, true); return; }
    if (evModal && evModal.classList.contains('open')) { closeEventSheet(); return; }
    if (modal && modal.classList.contains('open')) { closeLogin(); return; }
    if (navLinks && navLinks.classList.contains('open')) {
      setMenu(false);
      if (navToggle) navToggle.focus();
    }
  });

  /* ============================================================
     BOOT
     ============================================================ */
  function boot() {
    var saved = load('gather-lang');
    var nl = (navigator.language || 'en').slice(0, 2);
    state.role = 'member';
    apply(I18N[saved] ? saved : (I18N[nl] ? nl : 'en'));
    paintUser();
    paintRole();
    paintHost();
    paintOrgMsg();
    /* no sample rows: the schedule comes from the shared server database */
    refreshEvents();
    /* restore a signed-in session from the HttpOnly cookie, if there is one */
    api('GET', '/api/auth/me').then(function (data) {
      if (data && data.user) {
        state.user = data.user;
        state.role = data.user.role;
        paintUser();
        paintRole();
        refreshEvents({ silent: true });
      }
    }, function () { /* signed out, or the API is unreachable: keep the signed-out view */ });
    runIntro();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

})();

/* ==========================================================================
   HERO MOTION - adapted from React Bits "GridMotion" (JS + CSS)
   A full-bleed wall of drifting, spotlighted tiles sitting behind the GATHER
   hero. Purely decorative: no game data or counts, hidden from assistive
   tech, paused offscreen, and off for prefers-reduced-motion (including live
   changes) and print. No dependencies: ResizeObserver + requestAnimationFrame.
   ========================================================================== */
(function () {
  'use strict';

  var root = document.getElementById('gridMotion');
  if (!root) return;

  var GM_I18N = {
    en: {
      brand: 'GATHER', brandSub: 'Msaken · since 2021',
      week: 'This week', weekSub: 'Games on the board',
      football: 'Football', footballSub: '5-a-side & Sunday league',
      free: 'Free', freeSub: 'No membership needed',
      padel: 'Padel', padelSub: 'Doubles on blue courts',
      city: 'Msaken', citySub: '14 neighbourhoods',
      join: 'Find a game', joinSub: 'Pick your sport',
      running: 'Running', runningSub: 'Olive groves & trails',
      cycling: 'Cycling', cyclingSub: 'Sunrise coffee rides',
      basketball: 'Basketball', basketballSub: 'Pick-up games, any evening',
      show: 'Show up', showSub: 'Come back, again and again',
      tags: { football: 'Football', padel: 'Padel', basketball: 'Basketball', cycling: 'Cycling', running: 'Running', runners: 'Running', soccer: 'Football', crew: 'Your people' }
    },
    fr: {
      brand: 'GATHER', brandSub: 'Msaken · depuis 2021',
      week: 'Cette semaine', weekSub: 'Matchs au programme',
      football: 'Football', footballSub: 'Foot à 5 et championnat du dimanche',
      free: 'Gratuit', freeSub: 'Sans abonnement',
      padel: 'Padel', padelSub: 'Doubles sur les courts bleus',
      city: 'Msaken', citySub: '14 quartiers',
      join: 'Trouver un match', joinSub: 'Choisissez votre sport',
      running: 'Course', runningSub: 'Oliveraies et sentiers',
      cycling: 'Vélo', cyclingSub: 'Sorties vélo au lever du soleil',
      basketball: 'Basket', basketballSub: 'Basket de quartier, tous les soirs',
      show: 'Montrez-vous', showSub: 'Revenez, encore et encore',
      tags: { football: 'Football', padel: 'Padel', basketball: 'Basket', cycling: 'Vélo', running: 'Course', runners: 'Course', soccer: 'Football', crew: 'Votre équipe' }
    },
    ar: {
      brand: 'GATHER', brandSub: 'مساكن · منذ 2021',
      week: 'هذا الأسبوع', weekSub: 'ألعاب اللوحة',
      football: 'كرة القدم', footballSub: 'خماسي وأحد عشر ضد أحد عشر',
      free: 'مجاني', freeSub: 'دون اشتراك',
      padel: 'البادل', padelSub: 'زوجي على الملاعب الزرقاء',
      city: 'مساكن', citySub: '14 حيًّا',
      join: 'ابحث عن لعبة', joinSub: 'اختر رياضتك',
      running: 'الجري', runningSub: 'بساتين الزيتون والمسارات',
      cycling: 'الدراجات', cyclingSub: 'جولات القهوة عند الشروق',
      basketball: 'كرة السلة', basketballSub: 'ألعاب الحي في كل مساء',
      show: 'احضر', showSub: 'ثم عُد من جديد',
      tags: { football: 'كرة القدم', padel: 'البادل', basketball: 'كرة السلة', cycling: 'الدراجات', running: 'الجري', runners: 'الجري', soccer: 'كرة القدم', crew: 'رفاقك' }
    }
  };

  var INERTIA = [0.42, 0.32, 0.26, 0.22];
  var PACE = [1, 0.86, 1.12, 0.94];
  var reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var reduce = !!(reduceMq && reduceMq.matches);
  var currentLang = GM_I18N[document.documentElement.lang] ? document.documentElement.lang : 'en';

  var clamp = function (v, min, max) { return Math.min(max, Math.max(min, v)); };
  var wrap = function (v, total) { return ((v % total) + total) % total; };
  var smoothstep = function (a, b, v) {
    var t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  var feather = function (side, zone) {
    var stops = [];
    for (var i = 0; i <= 12; i++) {
      var t = i / 12;
      var alpha = t * t * t * (t * (t * 6 - 15) + 10);
      stops.push('rgba(0,0,0,' + alpha.toFixed(4) + ') ' + (t * zone).toFixed(2) + '%');
    }
    var mirrored = stops.map(function (_, k) {
      var u = (12 - k) / 12;
      var a = u * u * u * (u * (u * 6 - 15) + 10);
      return 'rgba(0,0,0,' + a.toFixed(4) + ') ' + (100 - u * zone).toFixed(2) + '%';
    });
    return 'linear-gradient(' + side + ', ' + stops.join(', ') + ', ' + mirrored.join(', ') + ')';
  };

  /* Reuse the photos already on the page (no duplicate payload, no new files). */
  var PHOTOS = {};
  function photo(key, selectors, pos) {
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (!el) continue;
      var src = el.getAttribute('src') || el.currentSrc || el.src || '';
      if (src) { PHOTOS[key] = { src: src, pos: pos }; return; }
    }
  }
  photo('football', ['.sport[data-sport="football"] .sport-bg'], '50% 42%');
  photo('padel', ['.sport[data-sport="padel"] .sport-bg'], '50% 40%');
  photo('basketball', ['.pill-scene .t3 img', '.shot-basketball img'], '50% 42%');
  photo('cycling', ['.sport[data-sport="cycling"] .sport-bg', '.o-cycle img'], '50% 52%');
  photo('running', ['.sport[data-sport="running"] .sport-bg'], '50% 40%');
  photo('runners', ['.pill-scene .t4 img', '.o-run img'], '50% 52%');
  photo('soccer', ['.shot-soccer img', '.sport[data-sport="football"] .sport-bg'], '50% 58%');
  photo('crew', ['.login-art img'], '50% 38%');

  function getSettings(width) {
    var touch = window.matchMedia ? window.matchMedia('(hover: none)').matches : false;
    var small = width < 640;
    return {
      rows: 6,
      aspectRatio: small ? 1.2 : 1.28,
      gap: small ? 10 : 14,
      radius: small ? 16 : 20,
      angle: -10,
      tilt: small ? 4 : 6,
      speed: touch ? 11 : 15,
      direction: 'alternate',
      parallax: small ? 0.35 : 0.55,
      spotlight: 0.85,
      dim: touch ? 0.4 : 0.55,
      fade: small ? 0.12 : 0.18,
      grayscale: false
    };
  }

  function computeLayout(width, height, s) {
    var turn = s.angle * Math.PI / 180;
    var lean = s.tilt * Math.PI / 180;
    var cos = Math.abs(Math.cos(turn));
    var sin = Math.abs(Math.sin(turn));
    var planeHeight = ((width * sin + height * cos) / Math.max(0.3, Math.cos(lean))) * 1.12;
    var planeWidth = (width * cos + height * sin) * (1 + Math.sin(lean) * 0.9) * 1.12;
    var tileHeight = Math.max(16, (planeHeight - s.gap * (s.rows - 1)) / s.rows);
    var tileWidth = tileHeight * s.aspectRatio;
    var step = tileWidth + s.gap;
    var perRow = Math.ceil(planeWidth / step) + 1;
    var period = perRow * step;
    return {
      planeWidth: planeWidth,
      planeHeight: planeHeight,
      tileWidth: tileWidth,
      tileHeight: tileHeight,
      step: step,
      perRow: perRow,
      period: period,
      copies: Math.ceil(planeWidth / period) + 2,
      top: (planeHeight - s.rows * tileHeight - (s.rows - 1) * s.gap) / 2,
      perspective: Math.max(width, height) * 1.5
    };
  }

  function tileList() {
    var items = [];
    function addPhoto(key) {
      var p = PHOTOS[key];
      if (p) items.push({ kind: 'image', key: key, src: p.src, pos: p.pos });
    }
    function addType(tone, wordKey, subKey, extra) {
      items.push({ kind: 'type', tone: tone, wordKey: wordKey, subKey: subKey, extra: extra || '' });
    }
    addPhoto('football');
    addType('ink', 'brand', 'brandSub', 'gm-type--brand');
    addPhoto('padel');
    addType('sun', 'week', 'weekSub');
    addPhoto('basketball');
    addType('paper', 'football', 'footballSub');
    addPhoto('cycling');
    addType('cobalt', 'free', 'freeSub');
    addPhoto('running');
    addType('paper2', 'padel', 'padelSub');
    addPhoto('runners');
    addType('red', 'running', 'runningSub');
    addType('olive', 'city', 'citySub');
    addPhoto('soccer');
    addType('blue-soft', 'cycling', 'cyclingSub');
    addPhoto('crew');
    addType('terra', 'join', 'joinSub');
    addType('paper', 'show', 'showSub');
    return items;
  }

  function copyFor(key) {
    var d = GM_I18N[currentLang] || GM_I18N.en;
    return d[key] != null ? d[key] : (GM_I18N.en[key] || '');
  }

  function makeTile(item) {
    var el = document.createElement('div');
    el.className = 'grid-motion__tile';
    if (item.kind === 'image') {
      el.classList.add('gm-photo');
      var img = document.createElement('img');
      img.src = item.src;
      img.alt = '';
      img.draggable = false;
      img.decoding = 'async';
      img.style.objectPosition = item.pos || '50% 50%';
      el.appendChild(img);
      var tag = document.createElement('span');
      tag.className = 'gm-photo__tag';
      tag.setAttribute('data-gm-tag', item.key);
      tag.textContent = copyFor('tags')[item.key] || '';
      el.appendChild(tag);
    } else {
      el.classList.add('gm-type', 'gm-type--' + item.tone);
      if (item.extra) el.classList.add(item.extra);
      var word = document.createElement('span');
      word.className = 'gm-word';
      word.setAttribute('data-gm-word', item.wordKey);
      word.textContent = copyFor(item.wordKey);
      el.appendChild(word);
      var sub = document.createElement('span');
      sub.className = 'gm-sub';
      sub.setAttribute('data-gm-sub', item.subKey);
      sub.textContent = copyFor(item.subKey);
      el.appendChild(sub);
    }
    return el;
  }

  function applyGmLang(l) {
    currentLang = GM_I18N[l] ? l : 'en';
    var all = root.querySelectorAll('[data-gm-word]');
    for (var i = 0; i < all.length; i++) all[i].textContent = copyFor(all[i].getAttribute('data-gm-word'));
    var subs = root.querySelectorAll('[data-gm-sub]');
    for (var j = 0; j < subs.length; j++) subs[j].textContent = copyFor(subs[j].getAttribute('data-gm-sub'));
    var tags = root.querySelectorAll('[data-gm-tag]');
    var tagMap = copyFor('tags');
    for (var k = 0; k < tags.length; k++) tags[k].textContent = tagMap[tags[k].getAttribute('data-gm-tag')] || '';
  }

  /* ------------------------------ state ------------------------------ */
  var state = {
    w: 0, h: 0, settings: null, layout: null, plane: null,
    rows: [], tiles: [], spots: [], written: [], offsets: [], shifts: [],
    intro: 0, visible: true, raf: 0, last: 0,
    pointer: { x: 0, y: 0, active: false }, io: null
  };

  function build() {
    if (!state.w || !state.h) return;
    var s = getSettings(state.w);
    var layout = computeLayout(state.w, state.h, s);
    state.settings = s;
    state.offsets = [];
    state.shifts = [];

    root.style.setProperty('--gm-tile', '#f7f5ef');
    root.style.setProperty('--gm-text', '#0a0b0c');
    root.style.setProperty('--gm-radius', s.radius + 'px');
    root.style.setProperty('--gm-dim', s.dim);
    root.style.perspective = s.tilt > 0 ? layout.perspective + 'px' : '';
    root.classList.toggle('grid-motion--gray', !!s.grayscale);

    var mask = s.fade > 0
      ? feather('to right', s.fade * 34) + ', ' + feather('to bottom', s.fade * 44)
      : '';
    if (mask) {
      root.style.setProperty('mask-image', mask);
      root.style.setProperty('-webkit-mask-image', mask);
      root.style.setProperty('mask-composite', 'intersect');
      root.style.setProperty('-webkit-mask-composite', 'source-in');
    } else {
      root.style.removeProperty('mask-image');
      root.style.removeProperty('-webkit-mask-image');
      root.style.removeProperty('mask-composite');
      root.style.removeProperty('-webkit-mask-composite');
    }

    var plane = document.createElement('div');
    plane.className = 'grid-motion__plane';
    plane.style.width = layout.planeWidth + 'px';
    plane.style.height = layout.planeHeight + 'px';
    plane.style.transform = 'translate(-50%, -50%) rotateX(' + s.tilt + 'deg) rotateZ(' + s.angle + 'deg)';
    plane.style.setProperty('--gm-gap', s.gap + 'px');
    plane.style.setProperty('--gm-tile-w', layout.tileWidth + 'px');
    plane.style.setProperty('--gm-tile-h', layout.tileHeight + 'px');
    plane.style.setProperty('--gm-font', clamp(layout.tileHeight * 0.12, 12, 32) + 'px');
    plane.style.opacity = state.intro >= 1 ? '1' : '0';

    var items = tileList();
    var rowEls = [];
    var tileEls = [];
    var spots = [];
    var written = [];

    if (items.length) {
      for (var r = 0; r < s.rows; r++) {
        var row = document.createElement('div');
        row.className = 'grid-motion__row';
        row.style.top = (layout.top + r * (layout.tileHeight + s.gap)) + 'px';
        var seq = [];
        for (var j = 0; j < layout.perRow; j++) seq.push(items[(r * layout.perRow + j) % items.length]);
        var list = [];
        var total = layout.copies * layout.perRow;
        for (var k = 0; k < total; k++) {
          var tile = makeTile(seq[k % layout.perRow]);
          row.appendChild(tile);
          list.push(tile);
        }
        plane.appendChild(row);
        rowEls.push(row);
        tileEls.push(list);
        spots.push(new Float32Array(total));
        written.push(new Float32Array(total));
      }
    }

    root.textContent = '';
    root.appendChild(plane);
    state.plane = plane;
    state.layout = layout;
    state.rows = rowEls;
    state.tiles = tileEls;
    state.spots = spots;
    state.written = written;
  }

  function ensureLoop() {
    if (state.raf || reduce || !state.settings) return;
    state.last = performance.now();
    state.raf = window.requestAnimationFrame(frame);
  }

  function frame(now) {
    state.raf = 0;
    if (reduce) return;
    var s = state.settings;
    var layout = state.layout;
    var plane = state.plane;
    if (!s || !layout || !plane) return;

    var dt = Math.min(0.05, Math.max(0.001, (now - state.last) / 1000));
    state.last = now;

    if (state.intro < 1) {
      state.intro = Math.min(1, state.intro + dt / 0.9);
      plane.style.opacity = String(1 - Math.pow(1 - state.intro, 3));
    }

    var rect = root.getBoundingClientRect();
    var scale = rect.width ? root.clientWidth / rect.width : 1;
    var halfWidth = root.clientWidth / 2 || 1;
    var halfHeight = root.clientHeight / 2 || 1;
    var px = (state.pointer.x - rect.left) * scale - halfWidth;
    var py = (state.pointer.y - rect.top) * scale - halfHeight;
    var inside = state.pointer.active && Math.abs(px) <= halfWidth && Math.abs(py) <= halfHeight;
    var lean = s.tilt * Math.PI / 180;
    var turn = s.angle * Math.PI / 180;
    var depth = layout.perspective;
    var flatY = py;
    var flatX = px;
    if (lean > 0.0001) {
      flatY = (py * depth) / (depth * Math.cos(lean) + py * Math.sin(lean));
      flatX = (px * (depth - flatY * Math.sin(lean))) / depth;
    }
    var planeX = flatX * Math.cos(turn) + flatY * Math.sin(turn);
    var planeY = -flatX * Math.sin(turn) + flatY * Math.cos(turn);
    var nudge = state.pointer.active ? clamp(px / halfWidth, -1, 1) : 0;
    var reach = (0.6 + 2.2 * s.spotlight) * Math.max(layout.tileWidth, layout.tileHeight);
    var settle = 1 - Math.exp(-dt / 0.22);

    for (var r = 0; r < state.rows.length; r++) {
      var row = state.rows[r];
      var drift = s.direction === 'left' ? -1 : s.direction === 'right' ? 1 : (r % 2 ? 1 : -1);
      if (state.offsets[r] === undefined) {
        state.offsets[r] = r * layout.step * 0.37;
        state.shifts[r] = 0;
      }
      state.offsets[r] += s.speed * drift * PACE[r % PACE.length] * dt;
      var target = s.parallax * layout.tileWidth * 1.2 * nudge * (r % 2 ? -1 : 1);
      state.shifts[r] += (target - state.shifts[r]) * (1 - Math.exp(-dt / INERTIA[r % INERTIA.length]));
      var rowX = -layout.period + wrap(state.offsets[r] + state.shifts[r], layout.period);
      row.style.transform = 'translate3d(' + rowX.toFixed(2) + 'px, 0, 0)';

      var rowY = layout.top + r * (layout.tileHeight + s.gap) + layout.tileHeight / 2 - layout.planeHeight / 2;
      var left = rowX - layout.planeWidth / 2 + layout.tileWidth / 2;
      var list = state.tiles[r];
      var values = state.spots[r];
      var marks = state.written[r];
      for (var k = 0; k < list.length; k++) {
        var wanted = 0;
        if (inside && s.spotlight > 0) {
          var distance = Math.hypot(left + k * layout.step - planeX, rowY - planeY) / reach;
          wanted = 1 - smoothstep(0.25, 1, distance);
        }
        values[k] += (wanted - values[k]) * settle;
        if (Math.abs(values[k] - marks[k]) > 0.004 || (wanted === 0 && values[k] < 0.004 && marks[k] !== 0)) {
          marks[k] = values[k] < 0.004 ? 0 : values[k];
          list[k].style.setProperty('--spot', marks[k].toFixed(3));
        }
      }
    }

    if (state.visible) state.raf = window.requestAnimationFrame(frame);
  }

  function readSize() {
    var w = Math.round(root.clientWidth);
    var h = Math.round(root.clientHeight);
    /* hidden (reduced motion, display:none ancestor): nothing to lay out */
    if (!w || !h) { state.w = 0; state.h = 0; return; }
    if (w === state.w && h === state.h) return;
    state.w = w;
    state.h = h;
    build();
    ensureLoop();
  }

  /* Layout observer */
  if ('ResizeObserver' in window) {
    new ResizeObserver(readSize).observe(root);
  } else {
    window.addEventListener('resize', readSize);
  }

  /* Pointer spotlight + parallax */
  var onMove = function (e) {
    state.pointer.x = e.clientX;
    state.pointer.y = e.clientY;
    state.pointer.active = !reduce;
  };
  var onUp = function (e) { if (e.pointerType === 'touch') state.pointer.active = false; };
  var onLeave = function () { state.pointer.active = false; };
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onMove, { passive: true });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('blur', onLeave);
  document.documentElement.addEventListener('pointerleave', onLeave);

  /* Pause the loop when the hero leaves the viewport */
  if ('IntersectionObserver' in window) {
    state.io = new IntersectionObserver(function (entries) {
      state.visible = entries.some(function (entry) { return entry.isIntersecting; });
      if (state.visible) ensureLoop();
    });
    state.io.observe(root);
  }

  /* Respect live reduced-motion changes: stop and clear animations when
     reduced motion turns on; rebuild/restart if it turns off again. */
  if (reduceMq) {
    var onReduceChange = function (e) {
      reduce = !!e.matches;
      if (reduce) {
        state.pointer.active = false;
        if (state.raf) { window.cancelAnimationFrame(state.raf); state.raf = 0; }
        state.intro = 1;
        if (state.plane) state.plane.style.opacity = '1';
      } else {
        state.intro = 1;
        readSize();
        ensureLoop();
      }
    };
    if (reduceMq.addEventListener) reduceMq.addEventListener('change', onReduceChange);
    else if (reduceMq.addListener) reduceMq.addListener(onReduceChange);
  }

  /* Keep tile copy in sync with the page language switcher */
  if (window.MutationObserver) {
    new MutationObserver(function () {
      var l = document.documentElement.lang || 'en';
      if (l !== currentLang) applyGmLang(l);
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  }

  function init() {
    if (reduce) { state.intro = 1; return; }
    state.intro = 0;
    readSize();
    applyGmLang(currentLang);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
