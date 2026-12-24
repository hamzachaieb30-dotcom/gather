/* GATHER — interactions: i18n, intro film, hero, sports, events, login, nav, forms. */
(function () {
  'use strict';

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (id) { return document.getElementById(id); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var I18N = window.I18N || { en: {} };
  var lang = 'en';
  var state = { role: 'member', user: null, emailSent: '', shot: 0, introDone: false };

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
     EVENTS — sample games + organizer-created games (any sport)
     ============================================================ */
  var items = [];
  var listEl = $('list');
  var filterEl = document.querySelector('.filters');
  var CUSTOM_KEY = 'gather-custom-events';
  var MAX_CUSTOM = 12;
  var CHAT_KEY = 'gather-chats';
  var STATIC_META = [
    { x: 'e1x', h: 'eh1', p: 'pl1' },
    { x: 'e2x', h: 'eh2', p: 'pl2' },
    { x: 'e3x', h: 'eh3', p: 'pl3' },
    { x: 'e4x', h: 'eh4', p: 'pl4' },
    { x: 'e5x', h: 'eh5', p: 'pl5' }
  ];
  var staticIdx = 0;

  function loadChats() {
    try {
      var o = JSON.parse(load(CHAT_KEY) || '{}');
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (e) { return {}; }
  }
  var chats = loadChats();
  function saveChats() { store(CHAT_KEY, JSON.stringify(chats)); }
  function chatFor(li, mode, create) {
    var eid = li.dataset.eid;
    if (!eid) return null;
    var c = chats[eid];
    if (!c) { if (!create) return null; c = chats[eid] = {}; }
    var ch = c[mode];
    if (!ch || typeof ch !== 'object') { if (!create) return null; ch = c[mode] = { joined: false, msgs: [] }; }
    if (!Array.isArray(ch.msgs)) ch.msgs = [];
    return ch;
  }

  /* ascii slug for a sport name ("Basket Ball" -> "basket-ball"); non-latin names get a stable hash key */
  function sportKey(name) {
    var raw = String(name || '').trim();
    var base = raw.toLowerCase();
    if (base.normalize) base = base.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    base = base.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (base === 'all') base = 'sport-all';
    if (base) return base;
    var h = 0;
    for (var i = 0; i < raw.length; i++) h = ((h << 5) - h + raw.charCodeAt(i)) | 0;
    return 'sport-' + Math.abs(h).toString(36);
  }

  function paintCopy(li) {
    var e = li._ev;
    if (!e) return;
    var day = li.querySelector('.day');
    if (day) day.textContent = t('d' + (e.day + 1));
    var title = li.querySelector('.ev-title');
    if (title) title.textContent = e.title;
    var desc = li.querySelector('.ev-desc');
    if (desc) { desc.textContent = e.desc || ''; desc.hidden = !e.desc; }
    var meta = li.querySelector('.ev-meta');
    if (meta) meta.textContent = t('organisedBy', { name: e.org }) + (e.place ? ' · ' + e.place : '');
    var badge = li.querySelector('.ev-new');
    if (badge) badge.textContent = t('evNew');
  }

  function paint(li) {
    if (li._ev) paintCopy(li);
    var cap = +li.dataset.cap, taken = +li.dataset.taken, left = Math.max(0, cap - taken);
    var full = cap <= +li.dataset.base;
    var seats = li._seats || 0;
    var spots = li.querySelector('.spots b');
    if (spots) spots.textContent = left > 0 ? t('left', { left: left, cap: cap }) : t('full', { cap: cap });
    var bar = li.querySelector('.bar i');
    if (bar) bar.style.width = Math.min(100, (taken / cap) * 100) + '%';
    var btn = li.querySelector('.join');
    var on = btn.getAttribute('aria-pressed') === 'true';
    btn.textContent = on ? t(full ? 'onWait' : 'joined') : t(full ? 'wait' : 'join');
    li.classList.toggle('is-joined', on && !full);
    li.classList.toggle('is-wait', on && full);
    var canPick = !full && !on;
    btn.setAttribute('aria-haspopup', canPick ? 'true' : 'false');
    if (!canPick && li._menu && !li._menu.hidden) closeJoinMenu(li, false);
    paintEvLinks(li, on && !full, seats);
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

  /* full info for the details sheet + chats (works for sample and custom games) */
  function evInfo(li) {
    var e = li._ev, sm = li._static || null;
    var q = function (s) { return li.querySelector(s); };
    var titleEl = q('.ev-title'), dayEl = q('.when .day'), timeEl = q('.when-text small'), descEl = q('.ev-desc');
    var chip = filterEl ? filterEl.querySelector('.chip[data-f="' + li.dataset.s + '"] span') : null;
    var day = dayEl ? dayEl.textContent : '', time = timeEl ? timeEl.textContent : '';
    return {
      eid: li.dataset.eid,
      title: e ? e.title : (titleEl ? titleEl.textContent : ''),
      sport: e ? e.sport : (chip ? chip.textContent : ''),
      desc: e ? (e.desc || '') : (descEl ? descEl.textContent : ''),
      extra: e ? (e.desc || '') : (sm ? t(sm.x) : ''),
      host: e ? (e.org || '—') : (sm ? t(sm.h) : '—'),
      place: e ? (e.place || '—') : (sm ? t(sm.p) : '—'),
      when: (day + (time ? ' · ' + time : '')).replace(/^ · /, ''),
      custom: !!e,
      hasDesc: e ? !!e.desc : true
    };
  }

  function updateCount() {
    var n = items.filter(function (li) { return !li.hidden; }).length;
    var el = $('evCount');
    if (el) el.textContent = t('evCount', { n: n });
  }

  function saveCustom() {
    store(CUSTOM_KEY, JSON.stringify(items.filter(function (li) { return li._ev; }).map(function (li) { return li._ev; })));
  }

  /* ---------- party-size join menu ---------- */
  var openMenuLi = null;

  function buildJoinMenu(li) {
    var menu = li._menu;
    if (!menu) return;
    var left = Math.max(0, +li.dataset.cap - +li.dataset.taken);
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

  function joinWith(li, n) {
    var left = +li.dataset.cap - +li.dataset.taken;
    if (!(n >= 1) || n > left) { closeJoinMenu(li, true); return; }
    var btn = li.querySelector('.join');
    li.dataset.taken = +li.dataset.taken + n;
    li._seats = n;
    btn.setAttribute('aria-pressed', 'true');
    if (li._ev) { li._ev.taken = +li.dataset.taken; saveCustom(); }
    closeJoinMenu(li, false);
    paint(li);
    btn.focus({ preventScroll: true });
    /* draw the eye to the new group-chat option on the card */
    var g = li.querySelector('.ev-act[data-act="group"]');
    if (g && !g.hidden) {
      g.classList.remove('is-new');
      void g.offsetWidth;
      g.classList.add('is-new');
      window.setTimeout(function () { g.classList.remove('is-new'); }, 1700);
    }
  }

  function onJoinClick(li) {
    var btn = li.querySelector('.join');
    var on = btn.getAttribute('aria-pressed') === 'true';
    var full = +li.dataset.taken >= +li.dataset.cap;
    if (on) {
      /* leave the game (release every seat taken) or the waitlist */
      if (li._seats > 0) {
        li.dataset.taken = Math.max(0, +li.dataset.taken - li._seats);
        li._seats = 0;
      }
      btn.setAttribute('aria-pressed', 'false');
      if (li._ev) { li._ev.taken = +li.dataset.taken; saveCustom(); }
      closeJoinMenu(li, false);
      paint(li);
      return;
    }
    if (full) {
      /* waitlist stays one tap */
      li._seats = 0;
      btn.setAttribute('aria-pressed', 'true');
      paint(li);
      return;
    }
    openJoinMenu(li);
  }

  function bindEv(li) {
    if (li._bound) return;
    li._bound = true;
    li.dataset.base = li.dataset.taken;
    li._seats = 0;
    if (li._ev) {
      li.dataset.eid = li._ev.id;
    } else {
      li._static = STATIC_META[staticIdx] || STATIC_META[0];
      staticIdx++;
      li.dataset.eid = 'g' + staticIdx;
    }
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

    /* small action strip under every event: details, host chat, event chat */
    var links = document.createElement('div');
    links.className = 'ev-links';
    links.innerHTML =
      '<button class="ev-act" type="button" data-act="details"><svg aria-hidden="true"><use href="#i-info"/></svg><span></span></button>' +
      '<button class="ev-act" type="button" data-act="host"><svg aria-hidden="true"><use href="#i-chat"/></svg><span></span></button>' +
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
      openEventSheet(li, act.dataset.act, act);
    });
    paint(li);
  }
  $$('#list .ev').forEach(bindEv);

  document.addEventListener('click', function (e) {
    if (openMenuLi && openMenuLi._box && !openMenuLi._box.contains(e.target)) closeJoinMenu(openMenuLi, false);
  });
  window.addEventListener('scroll', function () {
    if (openMenuLi) closeJoinMenu(openMenuLi, false);
  }, { passive: true });
  window.addEventListener('resize', function () {
    if (openMenuLi) closeJoinMenu(openMenuLi, false);
  });

  function setFilter(f) {
    if (!document.querySelector('.chip[data-f="' + f + '"]')) f = 'all';
    $$('.chip').forEach(function (x) { x.setAttribute('aria-pressed', String(x.dataset.f === f)); });
    items.forEach(function (li) { li.hidden = f !== 'all' && li.dataset.s !== f; });
    updateCount();
    return f;
  }

  function bindChip(c) {
    if (c._bound) return;
    c._bound = true;
    c.addEventListener('click', function () { setFilter(c.dataset.f); });
  }
  $$('.chip').forEach(bindChip);

  /* make sure a filter chip exists for the sport (new chips allow any sport) */
  function chipFor(key, label) {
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

  function addCustomEvent(e, animate) {
    var key = e.key || sportKey(e.sport);
    chipFor(key, e.sport);
    var li = document.createElement('li');
    li.className = 'ev' + (animate ? ' is-fresh' : '');
    li.dataset.s = key;
    li.dataset.custom = '1';
    li.dataset.cap = +e.cap;
    li.dataset.taken = +(e.taken || 0);
    li._ev = {
      id: e.id || 'ev-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      sport: e.sport, key: key, title: e.title, desc: e.desc || '',
      day: +e.day || 0, time: e.time || '', place: e.place || '',
      cap: +e.cap, taken: +(e.taken || 0), org: e.org || '', email: e.email || ''
    };
    li.innerHTML =
      '<div class="when"><span class="ico sm any" aria-hidden="true"><svg><use href="#i-any"/></svg></span><span class="when-text"><span class="day"></span><small></small></span></div>' +
      '<div class="what"><span class="ev-title"></span><span class="ev-new"></span><small class="ev-desc"></small><small class="ev-meta"></small></div>' +
      '<div class="spots"><b></b><span class="bar" aria-hidden="true"><i></i></span></div>' +
      '<button class="join" type="button" aria-pressed="false"></button>';
    li.querySelector('.when-text small').textContent = li._ev.time;
    if (listEl) listEl.insertBefore(li, listEl.firstChild);
    bindEv(li);
    paintCopy(li);
    paint(li);
    updateCount();
    if (animate) window.setTimeout(function () { li.classList.remove('is-fresh'); }, 1750);
    return li;
  }

  function loadCustom() {
    try {
      var arr = JSON.parse(load(CUSTOM_KEY) || '[]');
      return Array.isArray(arr) ? arr.filter(function (e) { return e && typeof e.title === 'string' && typeof e.sport === 'string' && +e.cap >= 2; }) : [];
    } catch (e) { return []; }
  }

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
     HOST FORM
     ============================================================ */
  var hostForm = $('form');
  if (hostForm) {
    var hostEmail = $('em'), hostThanks = $('thanks');
    var emailOk = function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v); };
    hostEmail.addEventListener('input', function () {
      if (hostEmail.getAttribute('aria-invalid') === 'true' && emailOk(hostEmail.value.trim())) {
        hostEmail.removeAttribute('aria-invalid');
        hostThanks.textContent = '';
        hostThanks.classList.remove('err');
      }
    });
    hostForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = hostEmail.value.trim();
      if (!emailOk(v)) {
        hostEmail.setAttribute('aria-invalid', 'true');
        state.emailSent = null;
        hostThanks.textContent = t('login.errEmail');
        hostThanks.classList.add('err');
        hostEmail.focus();
        return;
      }
      hostEmail.removeAttribute('aria-invalid');
      state.emailSent = v;
      hostThanks.classList.remove('err');
      hostThanks.textContent = t('thanks', { email: v });
      hostForm.reset();
    });
  }

  /* ============================================================
     ORGANIZER BUILDER — publish a game in ANY sport
     ============================================================ */
  var evForm = $('evForm');
  var orgMsg = $('orgMsg');
  var orgState = { key: '', sport: '', isErr: false, lastKey: '' };
  var orgEmailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var orgFields = {
    sport: { el: $('evSport'), err: 'orgErrSport', test: function (v) { return v.trim().length >= 2; } },
    title: { el: $('evTitle'), err: 'orgErrTitle', test: function (v) { return v.trim().length >= 2; } },
    time: { el: $('evTime'), err: 'orgErrTime', test: function (v) { return v.trim().length >= 2; } },
    cap: { el: $('evCap'), err: 'orgErrCap', test: function (v) { var s = String(v).trim(); var n = +s; return /^\d+$/.test(s) && n >= 2 && n <= 200; } },
    place: { el: $('evPlace'), err: 'orgErrPlace', test: function (v) { return v.trim().length >= 2; } },
    org: { el: $('evOrg'), err: 'orgErrName', test: function (v) { return v.trim().length >= 2; } },
    email: { el: $('evOrgEmail'), err: 'orgErrEmail', test: function (v) { return orgEmailRe.test(v.trim()); } }
  };

  function paintOrgMsg() {
    if (!orgMsg) return;
    orgMsg.classList.toggle('err', !!orgState.isErr);
    if (!orgState.key) { orgMsg.textContent = ''; return; }
    if (orgState.key === 'orgDone') {
      orgMsg.textContent = t('orgDone', { sport: orgState.sport }) + ' ';
      var a = document.createElement('a');
      a.href = '#events';
      a.textContent = t('orgSee');
      a.addEventListener('click', function () {
        var chip = document.querySelector('.chip[data-f="' + orgState.lastKey + '"]');
        if (chip) chip.click();
      });
      orgMsg.appendChild(a);
    } else {
      orgMsg.textContent = t(orgState.key);
    }
  }

  function fillOrganizer() {
    if (!state.user) return;
    var nm = $('evOrg'), em = $('evOrgEmail');
    if (nm && !nm.value.trim()) nm.value = state.user.name;
    if (em && !em.value.trim()) em.value = state.user.email;
  }

  function hasInvalidOrgField() {
    return Object.keys(orgFields).some(function (k) { return orgFields[k].el && orgFields[k].el.getAttribute('aria-invalid') === 'true'; });
  }

  if (evForm) {
    Object.keys(orgFields).forEach(function (k) {
      var f = orgFields[k];
      if (!f.el) return;
      var evt = f.el.tagName === 'SELECT' ? 'change' : 'input';
      f.el.addEventListener(evt, function () {
        if (f.el.getAttribute('aria-invalid') === 'true' && f.test(f.el.value)) {
          f.el.removeAttribute('aria-invalid');
          if (orgState.isErr && !hasInvalidOrgField()) {
            orgState = { key: '', sport: '', isErr: false, lastKey: orgState.lastKey };
            paintOrgMsg();
          }
        }
      });
    });

    evForm.addEventListener('submit', function (e) {
      e.preventDefault();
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
        orgState = { key: firstKey, sport: '', isErr: true, lastKey: orgState.lastKey };
        paintOrgMsg();
        firstBad.focus();
        return;
      }
      if (items.filter(function (li) { return li._ev; }).length >= MAX_CUSTOM) {
        orgState = { key: 'orgErrCount', sport: '', isErr: true, lastKey: orgState.lastKey };
        paintOrgMsg();
        return;
      }
      var val = function (id) { var el = $(id); return el ? el.value.trim().replace(/\s+/g, ' ') : ''; };
      var li = addCustomEvent({
        id: 'ev-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        sport: val('evSport').slice(0, 40), key: sportKey(val('evSport')),
        title: val('evTitle').slice(0, 80),
        desc: val('evDesc').slice(0, 140),
        day: +($('evDay') ? $('evDay').value : 0) || 0,
        time: val('evTime').slice(0, 16),
        place: val('evPlace').slice(0, 60),
        org: val('evOrg').slice(0, 40),
        email: val('evOrgEmail').slice(0, 80),
        cap: Math.round(+val('evCap')),
        taken: 0
      }, true);
      saveCustom();
      setFilter('all');
      orgState = { key: 'orgDone', sport: li._ev.sport, isErr: false, lastKey: li.dataset.s };
      paintOrgMsg();
      ['evTitle', 'evPlace', 'evDesc'].forEach(function (id) { if ($(id)) $(id).value = ''; });
      var see = orgMsg ? orgMsg.querySelector('a') : null;
      if (see) see.focus({ preventScroll: true });
    });
  }

  function restoreCustom() { loadCustom().forEach(function (e) { addCustomEvent(e, false); }); }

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
     LOGIN (member / host / moderator demo sign-in)
     ============================================================ */
  var ROLE = {
    member: { sub: 'login.subMember', hint: 'login.hintMember', submit: 'login.submitMember', done: 'login.doneMember', cta: 'login.ctaMember', label: 'role.member', href: '#events' },
    host: { sub: 'login.subHost', hint: 'login.hintHost', submit: 'login.submitHost', done: 'login.doneHost', cta: 'login.ctaHost', label: 'role.host', href: '#host' },
    moderator: { sub: 'login.subMod', hint: 'login.hintMod', submit: 'login.submitMod', done: 'login.doneMod', cta: 'login.ctaMod', label: 'role.mod', href: '#events' }
  };
  var modal = $('loginModal');
  var loginCard = modal ? modal.querySelector('.login') : null;
  var loginForm = $('loginForm');
  var fields = {
    name: { el: $('loginName'), err: $('errName'), key: 'login.errName', test: function (v) { return v.trim().length >= 2; } },
    email: { el: $('loginEmail'), err: $('errEmail'), key: 'login.errEmail', test: function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()); } },
    pass: { el: $('loginPass'), err: $('errPass'), key: 'login.errPass', test: function (v) { return v.length >= 6; } }
  };
  var passToggle = $('passToggle');
  var lastFocus = null;

  function loadUser() {
    try {
      var u = JSON.parse(load('gather-user') || 'null');
      if (u && typeof u.name === 'string' && typeof u.email === 'string' && ROLE[u.role]) return u;
    } catch (e) {}
    return null;
  }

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
  }

  function paintRole() {
    if (!loginCard) return;
    var r = ROLE[state.role] || ROLE.member;
    loginCard.dataset.role = state.role;
    $$('.role', loginCard).forEach(function (b) {
      var on = b.dataset.role === state.role;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    $('loginSub').textContent = t(r.sub);
    $('roleHintText').textContent = t(r.hint);
    $('loginSubmitText').textContent = t(r.submit);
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
    fillOrganizer();
  }

  function setFieldError(key, on) {
    var f = fields[key];
    if (!f.el) return;
    var field = f.el.closest('.field');
    if (field) field.classList.toggle('invalid', on);
    f.el.setAttribute('aria-invalid', String(on));
    if (f.err) f.err.textContent = on ? t(f.key) : '';
  }
  function clearErrors() {
    Object.keys(fields).forEach(function (k) { setFieldError(k, false); });
  }

  function openLogin(role) {
    if (!modal) return;
    lastFocus = document.activeElement;
    if (state.user) {
      state.role = state.user.role;
    } else if (role && ROLE[role]) {
      state.role = role;
    }
    clearErrors();
    paintRole();
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    setBackgroundInert(true);
    setMenu(false);
    window.setTimeout(function () {
      if (!modal.classList.contains('open')) return;
      var target = state.user ? $('loginDoneCta') : loginCard;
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
      el.addEventListener('click', function (e) { e.preventDefault(); openLogin(el.dataset.openLogin); });
    });
    $$('[data-close-login]', modal).forEach(function (el) { el.addEventListener('click', closeLogin); });

    $$('.role', loginCard).forEach(function (b, i, arr) {
      b.addEventListener('click', function () {
        state.role = b.dataset.role;
        paintRole();
      });
      b.addEventListener('keydown', function (e) {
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
        if (wrap && wrap.classList.contains('invalid') && f.test(f.el.value)) setFieldError(k, false);
      });
    });

    if (loginForm) {
      loginForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var firstBad = null;
        Object.keys(fields).forEach(function (k) {
          var f = fields[k], ok = f.test(f.el.value);
          setFieldError(k, !ok);
          if (!ok && !firstBad) firstBad = f.el;
        });
        if (firstBad) { firstBad.focus(); return; }
        state.user = {
          name: fields.name.el.value.trim().replace(/\s+/g, ' '),
          email: fields.email.el.value.trim(),
          role: state.role
        };
        store('gather-user', JSON.stringify(state.user));
        loginForm.reset();
        if (fields.pass.el.type === 'text') { fields.pass.el.type = 'password'; paintEye(); }
        clearErrors();
        paintUser();
        renderDone();
        var cta = $('loginDoneCta');
        if (cta) cta.focus({ preventScroll: true });
      });
    }

    var logoutBtn = $('logoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', function () {
        state.user = null;
        store('gather-user', null);
        paintUser();
        renderDone();
        clearErrors();
        if (fields.name.el) fields.name.el.focus({ preventScroll: true });
      });
    }

    modal.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeLogin(); return; }
      if (e.key !== 'Tab') return;
      var focusables = $$('button, a[href], input', modal).filter(function (el) {
        return el.tabIndex >= 0 && !el.disabled && el.offsetParent !== null && !el.closest('[hidden]');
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
     EVENT SHEET — details, event group chat, private host chat
     Front-end demo: chats live in this browser (localStorage).
     ============================================================ */
  var evModal = $('evModal');
  var evSheet = $('evSheet');
  var evSheetBody = $('evSheetBody');
  var evUi = { li: null, mode: '', lastFocus: null };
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
    var others = Math.max(0, +li.dataset.taken - (li._seats || 0));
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
      var others = Math.max(0, +li.dataset.taken - (li._seats || 0));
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

  function renderEventSheet() {
    if (!evSheet || !evSheetBody || !evUi.li || !evUi.mode) return;
    var li = evUi.li, mode = evUi.mode;
    var prevInput = $('chatInput');
    var draft = prevInput ? prevInput.value : '';
    var info = evInfo(li);
    var on = li.querySelector('.join').getAttribute('aria-pressed') === 'true';
    var joined = on && !li.classList.contains('is-wait');
    var seats = li._seats || 0;
    var chG = chatFor(li, 'group', false);
    var inChat = !!(chG && chG.joined);
    var hostName = info.host || t('chatHostTag');
    var html = '';
    evSheet.dataset.mode = mode;
    if (mode === 'details') {
      var spotsEl = li.querySelector('.spots b');
      var spots = spotsEl ? spotsEl.textContent : '';
      var status = joined && seats > 0 ? t('joinedWith', { n: seats }) : (li.classList.contains('is-wait') ? t('onWait') : t('evStatusNone'));
      var about = info.custom ? (info.desc || t('evNoDesc')) : (info.extra || info.desc || t('evNoDesc'));
      var fact = function (k, v) {
        return '<div class="evfact"><dt>' + esc(t(k)) + '</dt><dd>' + esc(v || '—') + '</dd></div>';
      };
      html +=
        '<span class="eyebrow"><i aria-hidden="true"></i><span>' + esc(info.sport || t('aboutEvent')) + '</span></span>' +
        '<h2 class="evsheet-title" id="evSheetTitle">' + esc(info.title) + '</h2>' +
        '<p class="evsheet-sub">' + esc(info.when) + '</p>' +
        '<dl class="evfacts">' +
          fact('evHostLabel', hostName) +
          fact('evPlaceLabel', info.place) +
          fact('evPlacesLabel', spots) +
          fact('evStatusLabel', status) +
        '</dl>' +
        '<div class="evabout"><h3>' + esc(t('aboutEvent')) + '</h3><p>' + esc(about) + '</p></div>' +
        '<div class="evsheet-actions">' +
          (joined ? '<button class="btn btn-blue" type="button" data-sheet-act="group"><svg aria-hidden="true"><use href="#i-chat"/></svg><span>' + esc(t(inChat ? 'openChat' : 'joinChat')) + '</span></button>' : '') +
          '<button class="btn btn-line" type="button" data-sheet-act="host"><svg aria-hidden="true"><use href="#i-chat"/></svg><span>' + esc(t('chatHost')) + '</span></button>' +
        '</div>';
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
        '<h2 class="evsheet-title" id="evSheetTitle">' + esc(info.title) + '</h2>' +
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
      b.addEventListener('click', function () { setSheetMode(b.dataset.sheetAct); });
    });
    if (mode !== 'details') {
      var input = $('chatInput'), form = $('chatForm');
      if (input && draft) input.value = draft;
      if (form) form.addEventListener('submit', function (e) { e.preventDefault(); sendChatMessage(); });
      renderChatMessages();
    }
  }

  function setSheetMode(mode) {
    if (!evUi.li || !evUi.mode) return;
    if (mode === 'group') {
      if (!evUi.li.classList.contains('is-joined')) return;
      var ch = chatFor(evUi.li, 'group', true);
      if (!ch.joined) { ch.joined = true; saveChats(); paint(evUi.li); }
    }
    evUi.mode = mode;
    renderEventSheet();
    window.setTimeout(function () {
      if (!evModal || !evModal.classList.contains('open')) return;
      var input = $('chatInput');
      if (input) input.focus({ preventScroll: true });
      else if (evSheet) evSheet.focus({ preventScroll: true });
    }, 60);
  }

  function openEventSheet(li, mode, fromEl) {
    if (!evModal || !evSheet || !evSheetBody) return;
    closeAllMenus();
    mode = mode || 'details';
    if (mode === 'group') {
      if (!li.classList.contains('is-joined')) {
        mode = 'details';
      } else {
        var ch = chatFor(li, 'group', true);
        if (!ch.joined) { ch.joined = true; saveChats(); paint(li); }
      }
    }
    evUi.li = li;
    evUi.mode = mode;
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
    updateCount();
    if (state.emailSent) $('thanks').textContent = t('thanks', { email: state.emailSent });
    paintOrgMsg();
    paintUser();
    paintRole();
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
    state.user = loadUser();
    if (state.user) state.role = state.user.role;
    restoreCustom();
    var saved = load('gather-lang');
    var nl = (navigator.language || 'en').slice(0, 2);
    apply(I18N[saved] ? saved : (I18N[nl] ? nl : 'en'));
    runIntro();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

})();
