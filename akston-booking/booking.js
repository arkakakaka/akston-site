/* Akston — consultation booking (akston.agency/book).
   Talks to the Akston booking function («akston-book»): same schedule and bookings database as before,
   Akston-branded invitations from a separate «Akston» calendar.
   No libraries, no build step. Text from the server is only ever set through textContent. */
(function () {
  'use strict';

  var API = 'https://crrqausxktmmvwcpofgn.supabase.co/functions/v1/akston-book';
  var KEY = 'sb_publishable_f6P6uC80xLOLplNAwdD92A_l0HOkCZa';
  var LINK = 'utJuuHazw4Yc8n';
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var URL_RE = /^https:\/\/\S+$/i;
  var MAIL = 'hello@akston.agency';

  var root = document.querySelector('.akston-booking');
  if (!root) return;
  function $(id) { return document.getElementById(id); }
  var el = {
    booking: $('ab-booking'), panel: $('ab-panel'), form: $('ab-form'), when: $('ab-when'), submit: $('ab-submit'),
    fine: $('ab-fine'), formnote: $('ab-formnote'), tz: $('ab-tz'), tzHint: $('ab-tz-hint'), dur: $('ab-dur'),
    place: $('ab-place'), durs: $('ab-durs'), done: $('ab-done'), doneTitle: $('ab-done-title'), doneText: $('ab-done-text'),
    facts: $('ab-facts'), live: $('ab-live'), name: $('ab-name'), email: $('ab-email'), company: $('ab-company'),
    about: $('ab-about'), web: $('ab-web'), nameErr: $('ab-name-err'), emailErr: $('ab-email-err')
  };

  /* ---------- state ---------- */
  var S = {
    phase: 'loading', seq: 0, tz: 'UTC', h12: false, link: null, dur: 0,
    slots: [], days: [], day: null, view: null, slot: null, busy: false, pickMsg: null, sending: false, attempt: null
  };

  /* ---------- helpers ---------- */
  function h(tag, props) {
    var e = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v == null || v === false) return;
      if (k === 'text') e.textContent = v;
      else if (k === 'cls') e.className = v;
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : String(v));
    });
    for (var i = 2; i < arguments.length; i++) add(e, arguments[i]);
    return e;
  }
  function add(e, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { add(e, x); }); return; }
    e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  function svg(d) {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '1.75'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.appendChild(p);
    return s;
  }
  function say(s) { if (el.live) { el.live.textContent = ''; setTimeout(function () { el.live.textContent = s; }, 30); } }
  function reduced() { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function mailLink() { return h('a', { href: 'mailto:' + MAIL, text: MAIL }); }

  /* ---------- time and time zones ---------- */
  var FC = {};
  function F(loc, o) { var k = loc + JSON.stringify(o); return FC[k] || (FC[k] = new Intl.DateTimeFormat(loc, o)); }
  function okTz(tz) { if (typeof tz !== 'string' || !tz) return false; try { F('en-US', { timeZone: tz }); return true; } catch (e) { return false; } }
  function guestTz() { try { var z = Intl.DateTimeFormat().resolvedOptions().timeZone; return okTz(z) ? z : 'UTC'; } catch (e) { return 'UTC'; } }
  function uses12h() {
    try {
      var o = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions();
      if (o.hourCycle) return o.hourCycle === 'h12' || o.hourCycle === 'h11';
      return !!o.hour12;
    } catch (e) { return false; }
  }
  function parts(ms, tz) {
    var o = {};
    F('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    if (o.hour === '24') o.hour = '00';
    return o;
  }
  function dayKey(ms, tz) { var o = parts(ms, tz); return o.year + '-' + o.month + '-' + o.day; }
  function offMin(ms, tz) {
    var o = parts(ms, tz), base = ms - (ms % 60000);
    return Math.round((Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour, +o.minute) - base) / 60000);
  }
  function gmt(off) {
    if (!off) return 'GMT';
    var a = Math.abs(off);
    return 'GMT' + (off > 0 ? '+' : '−') + Math.floor(a / 60) + (a % 60 ? ':' + pad(a % 60) : '');
  }
  function city(tz) { return tz === 'UTC' ? 'UTC' : tz.split('/').pop().replace(/_/g, ' '); }
  function tzLabel(tz) { return tz === 'UTC' ? 'UTC' : city(tz) + ', ' + gmt(offMin(Date.now(), tz)); }
  function fTime(ms) {
    return F(S.h12 ? 'en-US' : 'en-GB', { timeZone: S.tz, hour: S.h12 ? 'numeric' : '2-digit', minute: '2-digit', hour12: S.h12 }).format(new Date(ms));
  }
  function fRange(a, b) { return fTime(a) + ' – ' + fTime(b); }
  function keyDate(key) { var p = key.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2], 12); }
  function fKeyLong(key, withYear) {
    var d = new Date(keyDate(key));
    var s = F('en-GB', { timeZone: 'UTC', weekday: 'long' }).format(d) + ', ' + d.getUTCDate() + ' ' + F('en-GB', { timeZone: 'UTC', month: 'long' }).format(d);
    return withYear ? s + ' ' + d.getUTCFullYear() : s;
  }
  function monthKey(key) { return key.slice(0, 7); }
  function shiftMonth(mk, n) {
    var y = +mk.slice(0, 4), m = +mk.slice(5, 7) - 1 + n;
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    return y + '-' + pad(m + 1);
  }

  /* ---------- time zone picker ---------- */
  function fillTz() {
    var zones = [];
    try { if (typeof Intl.supportedValuesOf === 'function') zones = Intl.supportedValuesOf('timeZone').slice(); } catch (e) { zones = []; }
    if (zones.indexOf(S.tz) < 0) zones.push(S.tz);
    if (zones.indexOf('UTC') < 0) zones.push('UTC');
    var now = Date.now();
    var list = zones.filter(okTz).map(function (z) { return { z: z, off: offMin(now, z), name: city(z) }; });
    list.sort(function (a, b) { return a.off - b.off || a.name.localeCompare(b.name); });
    var frag = document.createDocumentFragment();
    list.forEach(function (x) {
      var o = h('option', { value: x.z, text: x.z === 'UTC' ? 'UTC' : x.name + ' (' + gmt(x.off) + ')' });
      if (x.z === S.tz) o.selected = true;
      frag.appendChild(o);
    });
    el.tz.textContent = '';
    el.tz.appendChild(frag);
    el.tz.addEventListener('change', function () {
      if (!okTz(el.tz.value)) return;
      S.tz = el.tz.value;
      el.tzHint.textContent = 'Times below are shown in ' + tzLabel(S.tz);
      var keepSlot = S.slot;
      regroup();
      if (keepSlot != null) { S.day = dayKey(keepSlot, S.tz); S.view = monthKey(S.day); }
      renderPicker();
      updateWhen();
      say('Time zone: ' + tzLabel(S.tz));
    });
  }

  /* ---------- network ---------- */
  function api(body) {
    return new Promise(function (resolve, reject) {
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctrl) ctrl.abort(); reject({ net: true }); }, 20000);
      fetch(API, {
        method: 'POST', mode: 'cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        headers: { 'content-type': 'application/json', apikey: KEY },
        body: JSON.stringify(body), signal: ctrl ? ctrl.signal : undefined
      }).then(function (res) {
        return res.text().then(function (txt) {
          clearTimeout(timer);
          var data = null;
          try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
          if (res.ok && data && typeof data === 'object') resolve(data);
          else reject({ status: res.status || 0, error: data && data.error, data: (data && typeof data === 'object') ? data : {} });
        });
      }).catch(function () { clearTimeout(timer); reject({ net: true }); });
    });
  }
  function newToken() {
    var b = new Uint8Array(24), a = '';
    (window.crypto || window.msCrypto).getRandomValues(b);
    for (var i = 0; i < b.length; i++) a += String.fromCharCode(b[i]);
    return btoa(a).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function str(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }
  function cleanLink(L) {
    L = L && typeof L === 'object' ? L : {};
    var durs = (Array.isArray(L.durs) ? L.durs : []).map(Number).filter(function (n) { return n > 0 && n <= 480 && Math.floor(n) === n; });
    var dur = Number(L.dur);
    if (!durs.length) durs = [dur > 0 ? dur : 30];
    if (durs.indexOf(dur) < 0) dur = durs[0];
    return { durs: durs, dur: dur, place: str(L.place, 200) };
  }
  function cleanSlots(a) {
    var seen = {}, now = Date.now();
    return (Array.isArray(a) ? a : []).map(Number).filter(function (n) {
      if (!isFinite(n) || n < now || seen[n]) return false; seen[n] = 1; return true;
    }).sort(function (x, y) { return x - y; });
  }
  function regroup() {
    var out = [], idx = {};
    S.slots.forEach(function (ms) {
      var k = dayKey(ms, S.tz);
      if (!(k in idx)) { idx[k] = out.length; out.push({ key: k, list: [] }); }
      out[idx[k]].list.push(ms);
    });
    S.days = out;
    var has = function (k) { return out.some(function (d) { return d.key === k; }); };
    if (!S.day || !has(S.day)) S.day = out.length ? out[0].key : null;
    if (S.slot != null && S.slots.indexOf(S.slot) < 0) S.slot = null;
    if (!S.view || (S.day && monthKey(S.day) !== S.view && !S.keepView)) S.view = S.day ? monthKey(S.day) : monthKey(dayKey(Date.now(), S.tz));
  }

  /* ---------- load ---------- */
  function load(dur) {
    var seq = ++S.seq;
    if (S.phase !== 'pick') { S.phase = 'loading'; renderPicker(); }
    else { S.busy = true; S.pickMsg = null; renderPicker(); }
    var body = { a: 'get', l: LINK };
    if (dur) body.dur = dur;
    api(body).then(function (r) {
      if (seq !== S.seq) return;
      S.link = cleanLink(r.link); S.dur = S.link.dur; S.busy = false;
      S.slots = cleanSlots(r.slots);
      regroup();
      S.phase = 'pick';
      renderInfo(); renderPicker();
    }, function (e) {
      if (seq !== S.seq) return;
      S.busy = false;
      if (e.status === 410 || e.status === 404) S.phase = 'gone';
      else if (S.phase === 'pick') S.pickMsg = e.net ? 'No connection. Please try again.' : 'Something went wrong. Please try again.';
      else S.phase = e.net ? 'offline' : 'error';
      renderPicker();
    });
  }

  /* ---------- render: call info ---------- */
  function renderInfo() {
    if (!S.link) return;
    el.dur.textContent = S.dur + ' min consultation';
    el.place.textContent = /meet/i.test(S.link.place) ? 'Video call on Google Meet' : (S.link.place ? S.link.place : 'Video call');
    el.fine.hidden = !/meet/i.test(S.link.place);
    if (S.link.durs.length > 1) {
      el.durs.hidden = false;
      el.durs.textContent = '';
      S.link.durs.forEach(function (d) {
        el.durs.appendChild(h('button', {
          type: 'button', 'aria-pressed': d === S.dur ? 'true' : 'false', text: d + ' min',
          onclick: function () { if (d === S.dur || S.busy) return; S.dur = d; S.slot = null; hideForm(); renderInfo(); load(d); }
        }));
      });
    } else el.durs.hidden = true;
  }

  /* ---------- render: picker ---------- */
  function stateView(title, text, actions) {
    return h('div', { cls: 'akston-booking__state' }, title ? h('strong', { text: title }) : null, text, actions || null);
  }
  function renderPicker() {
    var P = el.panel;
    P.setAttribute('aria-busy', S.phase === 'loading' || S.busy ? 'true' : 'false');
    P.textContent = '';
    if (S.phase === 'loading') { add(P, stateView(null, h('p', { text: 'Loading available times…' }))); return; }
    if (S.phase === 'offline' || S.phase === 'error') {
      add(P, stateView(S.phase === 'offline' ? 'No connection' : 'We couldn’t load available times',
        h('p', null, 'Please try again, or email us at ', mailLink(), '.'),
        h('button', { type: 'button', cls: 'akston-booking__btn is-ghost', text: 'Try again', onclick: function () { load(S.dur); } })));
      return;
    }
    if (S.phase === 'gone') {
      add(P, stateView('Online booking is unavailable right now', h('p', null, 'Email us at ', mailLink(), ' and we’ll find a time together.')));
      return;
    }
    if (!S.days.length) {
      add(P, stateView('No times available in the next two weeks', h('p', null, 'Email us at ', mailLink(), ' and we’ll find a time together.')));
      return;
    }
    var grid = h('div', { cls: 'akston-booking__picker' + (S.busy ? ' akston-booking__busy' : '') }, calendar(), times());
    add(P, grid);
    if (S.pickMsg) add(P, h('p', { cls: 'akston-booking__note', role: 'alert', text: S.pickMsg }));
  }

  function calendar() {
    var avail = {}, todayKey = dayKey(Date.now(), S.tz);
    S.days.forEach(function (d) { avail[d.key] = d.list.length; });
    var minM = monthKey(todayKey), maxM = monthKey(S.days[S.days.length - 1].key);
    if (S.view < minM) S.view = minM;
    if (S.view > maxM) S.view = maxM;
    var y = +S.view.slice(0, 4), m = +S.view.slice(5, 7) - 1;
    var first = new Date(Date.UTC(y, m, 1)), lead = (first.getUTCDay() + 6) % 7, count = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    var title = F('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(first);
    var nav = h('div', { cls: 'akston-booking__nav' },
      h('button', { type: 'button', 'aria-label': 'Previous month', disabled: S.view <= minM, onclick: function () { S.view = shiftMonth(S.view, -1); S.keepView = true; renderPicker(); } }, svg('m15 18-6-6 6-6')),
      h('button', { type: 'button', 'aria-label': 'Next month', disabled: S.view >= maxM, onclick: function () { S.view = shiftMonth(S.view, 1); S.keepView = true; renderPicker(); } }, svg('m9 18 6-6-6-6')));
    var week = h('div', { cls: 'akston-booking__week', 'aria-hidden': 'true' },
      ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(function (d) { return h('span', { text: d }); }));
    var days = h('div', { cls: 'akston-booking__days', role: 'group', 'aria-label': title });
    for (var i = 0; i < lead; i++) days.appendChild(h('span', { 'aria-hidden': 'true' }));
    for (var d = 1; d <= count; d++) {
      var key = S.view + '-' + pad(d), n = avail[key], cls = 'akston-booking__day' + (key === todayKey ? ' is-today' : '');
      if (n) {
        days.appendChild(h('button', {
          type: 'button', cls: cls, 'aria-pressed': key === S.day ? 'true' : 'false', 'data-day': key,
          'aria-label': fKeyLong(key) + ', ' + n + (n === 1 ? ' time' : ' times') + ' available', text: String(d),
          onclick: (function (k) { return function () { pickDay(k); }; })(key)
        }));
      } else {
        days.appendChild(h('span', { cls: cls, 'aria-hidden': 'true', text: String(d) }));
      }
    }
    return h('div', { cls: 'akston-booking__cal' },
      h('div', { cls: 'akston-booking__month' }, h('h2', { text: title, 'aria-live': 'polite' }), nav), week, days);
  }

  function times() {
    var day = null;
    S.days.forEach(function (d) { if (d.key === S.day) day = d; });
    var list = h('div', { cls: 'akston-booking__slots', role: 'group', 'aria-label': day ? 'Times on ' + fKeyLong(day.key) : 'Times' });
    if (day) day.list.forEach(function (ms) {
      list.appendChild(h('button', {
        type: 'button', cls: 'akston-booking__slot', 'aria-pressed': ms === S.slot ? 'true' : 'false', 'data-slot': String(ms),
        text: fTime(ms), onclick: function () { pickSlot(ms); }
      }));
    });
    return h('div', { cls: 'akston-booking__times' },
      h('h3', { text: day ? fKeyLong(day.key) : 'Pick a day' }),
      h('p', { cls: 'akston-booking__times-tz', text: 'Shown in ' + tzLabel(S.tz) }),
      list);
  }

  function pickDay(key) {
    if (S.day === key) return;
    S.day = key; S.view = monthKey(key); S.keepView = false;
    renderPicker();
    var b = el.panel.querySelector('.akston-booking__slot');
    if (b && matchMedia('(max-width: 1100px)').matches && b.scrollIntoView) {
      var r = b.getBoundingClientRect();
      if (r.bottom > window.innerHeight - 24) el.panel.querySelector('.akston-booking__times').scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
    }
    var f = el.panel.querySelector('[data-day="' + key + '"]'); if (f) f.focus({ preventScroll: true });
  }

  function pickSlot(ms) {
    var first = S.slot == null;
    S.slot = ms; S.pickMsg = null;
    renderPicker();
    var b = el.panel.querySelector('[data-slot="' + ms + '"]'); if (b) b.focus({ preventScroll: true });
    showForm(first);
  }

  /* ---------- form ---------- */
  function updateWhen() {
    if (S.slot == null) return;
    el.when.textContent = '';
    add(el.when, [fKeyLong(dayKey(S.slot, S.tz)) + ' · ' + fRange(S.slot, S.slot + S.dur * 60000) + ' ', h('span', { text: '(' + tzLabel(S.tz) + ')' })]);
  }
  function showForm(scroll) {
    updateWhen();
    el.formnote.hidden = true;
    if (el.form.hidden) el.form.hidden = false;
    if (scroll) {
      var r = el.form.getBoundingClientRect();
      if (r.top > window.innerHeight - 160) el.form.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
    }
    say('Selected ' + fKeyLong(dayKey(S.slot, S.tz)) + ', ' + fTime(S.slot) + '. Enter your details to book.');
  }
  function hideForm() { el.form.hidden = true; }

  function setErr(input, msgEl, bad) {
    input.setAttribute('aria-invalid', bad ? 'true' : 'false');
    msgEl.hidden = !bad;
  }
  function formNote(text, withMail) {
    el.formnote.textContent = '';
    add(el.formnote, text);
    if (withMail) add(el.formnote, [' You can also email us at ', mailLink(), '.']);
    el.formnote.hidden = false;
  }

  el.form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (S.sending || S.slot == null) return;
    var name = el.name.value.trim(), email = el.email.value.trim();
    var badName = !name || name.length > 80, badEmail = !EMAIL_RE.test(email) || email.length > 120;
    setErr(el.name, el.nameErr, badName);
    setErr(el.email, el.emailErr, badEmail);
    el.formnote.hidden = true;
    if (badName || badEmail) { (badName ? el.name : el.email).focus(); say(badName ? 'Please enter your name' : 'Please enter a valid email'); return; }
    var company = el.company.value.trim(), about = el.about.value.trim();
    var note = [company ? 'Company / project: ' + company : '', about].filter(Boolean).join('\n\n').slice(0, 600);
    var start = S.slot, dur = S.dur, seq = S.seq;
    // one attempt = one token: if the answer gets lost, retrying with it returns the booking already made
    var k = start + '|' + dur;
    if (!S.attempt || S.attempt.k !== k) S.attempt = { k: k, token: newToken() };
    S.sending = true;
    el.submit.disabled = true; el.submit.textContent = 'Booking…';
    api({
      a: 'book', l: LINK, start: start, dur: dur, token: S.attempt.token,
      name: name, contact: email, note: note, tz: S.tz, lang: 'en', web: el.web.value
    }).then(function (r) {
      S.sending = false; S.attempt = null;
      var s = Number(r.start), en = Number(r.end);
      if (!isFinite(s)) s = start;
      if (!isFinite(en) || en <= s) en = s + dur * 60000;
      showDone({ start: s, end: en, dur: Math.round((en - s) / 60000), meet: URL_RE.test(str(r.place, 500)) ? r.place : '', invite: r.invite === true });
    }, function (e) {
      S.sending = false;
      el.submit.disabled = false; el.submit.textContent = 'Book consultation';
      if (seq !== S.seq) return;
      if (e.status === 409 && e.error === 'taken') {
        S.slots = cleanSlots(e.data.slots || S.slots.filter(function (x) { return x !== start; }));
        S.slot = null; regroup();
        S.pickMsg = 'That time was just booked by someone else. Please choose another time.';
        hideForm(); renderPicker();
        el.panel.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
        say(S.pickMsg);
        return;
      }
      if (e.status === 410) { S.phase = 'gone'; hideForm(); renderPicker(); return; }
      if (e.status === 429) formNote('Too many booking attempts from this network. Please try again later.', true);
      else if (e.status === 400) formNote('Please check your name and email and try again.', false);
      else formNote(e.net ? 'No connection. Please check your internet and try again.' : 'Something went wrong. Please try again.', true);
      say(el.formnote.textContent);
    });
  });

  /* ---------- confirmation ---------- */
  function showDone(b) {
    S.phase = 'done';
    // «отправили на почту» — только если сервер подтвердил, что Google принял приглашение для гостя
    el.doneText.textContent = b.invite ? 'We’ve sent the meeting details to your email.' : 'Your time is reserved.';
    el.facts.textContent = '';
    var rows = [
      ['Date', fKeyLong(dayKey(b.start, S.tz), true)],
      ['Time', fRange(b.start, b.end)],
      ['Time zone', tzLabel(S.tz)],
      ['Duration', b.dur + ' min']
    ];
    rows.forEach(function (r) { el.facts.appendChild(h('div', null, h('dt', { text: r[0] }), h('dd', { text: r[1] }))); });
    if (b.meet) el.facts.appendChild(h('div', null, h('dt', { text: 'Meeting link' }),
      h('dd', null, h('a', { href: b.meet, target: '_blank', rel: 'noopener', text: b.meet.replace(/^https:\/\//, '') }))));
    el.booking.hidden = true;
    el.done.hidden = false;
    document.title = 'You’re booked — Akston';
    window.scrollTo(0, 0);
    el.doneTitle.focus({ preventScroll: true });
    say('You’re booked. ' + rows[0][1] + ', ' + rows[1][1] + ', ' + rows[2][1] + '.');
  }

  /* ---------- start ---------- */
  S.tz = guestTz(); S.h12 = uses12h();
  el.tzHint.textContent = 'Detected from your device';
  fillTz();
  load(0);
})();
