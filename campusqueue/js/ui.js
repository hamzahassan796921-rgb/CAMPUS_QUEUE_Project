/* ==========================================================
   ui.js  -  shared interface helpers
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});

  /* ---------- text + time helpers ---------- */
  const esc = (v) =>
    String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const pad = (n) => String(n).padStart(2, '0');

  const fmtTime = (ts) =>
    ts ? new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '-';

  const fmtDate = (ts) =>
    ts ? new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '-';

  const fmtStamp = (ts) => {
    if (!ts) return '';
    const d = new Date(ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
      pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  };

  // 0 -> "under 1 min", 12 -> "12 min", 75 -> "1 h 15 min"
  function fmtMinutes(min) {
    if (min === null || min === undefined || isNaN(min)) return '-';
    if (min < 1) return 'under 1 min';
    const m = Math.round(min);
    if (m < 60) return m + ' min';
    return Math.floor(m / 60) + ' h ' + (m % 60 ? (m % 60) + ' min' : '');
  }

  function sinceMinutes(ts) {
    return Math.max(0, Math.floor((Date.now() - ts) / 60000));
  }

  const dept = (code) => CQ.config.departments[code];
  const tone = (code) => (dept(code) ? 'tone-' + dept(code).tone : '');

  const statusLabel = {
    WAITING: 'Waiting',
    CALLED: 'Being served',
    COMPLETED: 'Completed',
    CANCELLED: 'Cancelled',
    SKIPPED: 'Skipped'
  };

  /* ---------- toast ---------- */
  function toast(message, kind) {
    const host = document.getElementById('toasts');
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast toast-' + (kind || 'info');
    el.textContent = message;
    host.appendChild(el);
    setTimeout(() => {
      el.classList.add('toast-out');
      setTimeout(() => el.remove(), 220);
    }, 4200);
  }

  /* ---------- confirm dialog (native <dialog>) ---------- */
  function confirmDialog(opts) {
    return new Promise((resolve) => {
      const dlg = document.createElement('dialog');
      dlg.className = 'modal';
      dlg.setAttribute('aria-labelledby', 'modal-title');
      dlg.innerHTML =
        '<form method="dialog">' +
        '<h2 id="modal-title">' + esc(opts.title) + '</h2>' +
        '<p>' + esc(opts.message) + '</p>' +
        '<div class="modal-actions">' +
        '<button type="submit" value="cancel" class="btn btn-quiet" autofocus>' + esc(opts.cancelText || 'Go back') + '</button>' +
        '<button type="submit" value="ok" class="btn ' + (opts.tone === 'danger' ? 'btn-danger-solid' : 'btn-primary') + '">' +
        esc(opts.confirmText || 'Confirm') + '</button>' +
        '</div></form>';
      document.body.appendChild(dlg);
      dlg.addEventListener('close', () => {
        const ok = dlg.returnValue === 'ok';
        dlg.remove();
        resolve(ok);
      });
      dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close('cancel'); });
      dlg.showModal();
    });
  }

  /* ---------- LED dot-matrix board ---------- */
  const GLYPHS = {
    '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
    '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
    '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
    '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
    '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
    '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
    '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
    '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
    '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
    '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
    'A': ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
    'E': ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
    'F': ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
    '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
    ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000']
  };

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function buildBoard(host, len) {
    const cols = len * 6 - 1;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + cols * 10 + ' 70');
    svg.setAttribute('class', 'dots');
    svg.setAttribute('aria-hidden', 'true');
    const dots = [];
    for (let i = 0; i < len; i++) {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 5; c++) {
          const dot = document.createElementNS(SVG_NS, 'circle');
          dot.setAttribute('cx', (i * 6 + c) * 10 + 5);
          dot.setAttribute('cy', r * 10 + 5);
          dot.setAttribute('r', 3.7);
          svg.appendChild(dot);
          dots.push(dot);
        }
      }
    }
    host.textContent = '';
    host.appendChild(svg);
    host._dots = dots;
    host._len = len;
    host._text = null;
  }

  // Draws `text` on the board. Only dots that change are switched, left to
  // right, like a real LED sign refreshing.
  function dotBoard(host, text, label) {
    if (!host) return;
    text = String(text || '---').toUpperCase();
    if (host._len !== text.length) buildBoard(host, text.length);
    if (host._text === text) return;
    host.setAttribute('role', 'img');
    host.setAttribute('aria-label', (label || 'Now serving') + ' ' + text);
    const first = host._text === null;
    const apply = () => {
      for (let i = 0; i < text.length; i++) {
        const glyph = GLYPHS[text[i]] || GLYPHS[' '];
        for (let r = 0; r < 7; r++) {
          for (let c = 0; c < 5; c++) {
            const dot = host._dots[i * 35 + r * 5 + c];
            const on = glyph[r][c] === '1';
            if (dot.classList.contains('on') !== on) {
              dot.style.transitionDelay = (i * 6 + c) * 16 + 'ms';
              dot.classList.toggle('on', on);
            }
          }
        }
      }
    };
    host._text = text;
    if (first) requestAnimationFrame(() => requestAnimationFrame(apply));
    else apply();
  }

  /* ---------- service status banner (SRS NFR-8, BR-5) ---------- */
  // When a poll fails, the page is marked as stale and a clear message with a
  // Retry button is shown, instead of silently showing old data as current.
  let lastGood = null;
  let retryFn = null;
  function serviceDown(message) {
    const banner = document.getElementById('service-banner');
    if (!banner) return;
    banner.innerHTML =
      '<div class="service-inner"><div><strong>Service unavailable.</strong> ' + esc(message) +
      (lastGood ? ' The information below was last updated at ' + esc(fmtTime(lastGood)) + ' and may be out of date.' : '') +
      '</div><button type="button" class="btn btn-light btn-small" id="service-retry">Retry now</button></div>';
    banner.hidden = false;
    document.getElementById('view').classList.add('is-stale');
    document.getElementById('service-retry').onclick = () => { if (retryFn) retryFn(); };
  }
  // silent = true when a new page opens (just clear the old message)
  function serviceUp(silent) {
    if (!silent) lastGood = Date.now();
    const banner = document.getElementById('service-banner');
    if (banner && !banner.hidden) {
      banner.hidden = true;
      if (!silent) toast('Connection restored.', 'ok');
    }
    const view = document.getElementById('view');
    if (view) view.classList.remove('is-stale');
  }

  /* ---------- live refresh (HTTP polling, SRS FR-5.1) ---------- */
  const live = {
    start(fn) {
      let busy = false;
      let stopped = false;
      const run = async () => {
        if (busy || stopped) return;
        busy = true;
        try {
          await fn();
          serviceUp();
        } catch (e) {
          if (e && e.unavailable) serviceDown(e.message);
          else if (!(e && e.code === 'UNAUTHORISED')) console.error(e);
        }
        busy = false;
      };
      retryFn = run;
      run();
      const timer = setInterval(run, CQ.config.pollMs);
      return () => {
        stopped = true;
        clearInterval(timer);
        if (retryFn === run) retryFn = null;
      };
    }
  };

  /* ---------- tiny helpers ---------- */
  const setHtmlIfChanged = (el, html) => {
    if (el && el._html !== html) { el.innerHTML = html; el._html = html; }
  };

  const reducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  CQ.ui = {
    esc, pad, fmtTime, fmtDate, fmtStamp, fmtMinutes, sinceMinutes,
    dept, tone, statusLabel, toast, confirm: confirmDialog,
    dotBoard, live, setHtmlIfChanged, reducedMotion, serviceUp
  };
})();
