/* ==========================================================
   pages/my-token.js  -  the student's token
   Shows: token number, queue position, currently served token,
   estimated waiting time, status, and a cancel button for
   tokens that have not been called yet.
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});
  const { esc, fmtTime, fmtMinutes } = CQ.ui;

  function ticketHtml(t) {
    const d = CQ.config.departments[t.dept];
    return '<div class="ticket-wrap"><article class="ticket tone-' + d.tone + '" aria-label="Token ' + esc(t.id) + '">' +
      '<div class="ticket-main"><p class="ticket-dept">' + esc(d.name) + '</p>' +
      '<p class="ticket-id">' + esc(t.id) + '</p>' +
      '<p><span class="stamp stamp-' + t.status.toLowerCase() + '">' + esc(CQ.ui.statusLabel[t.status]) + '</span></p></div>' +
      '<div class="ticket-stub"><dl>' +
      '<div><dt>Issued</dt><dd>' + esc(fmtTime(t.issuedAt)) + '</dd></div>' +
      '<div><dt>Counter</dt><dd>' + esc(t.counter || 'When called') + '</dd></div>' +
      '</dl></div></article></div>';
  }

  function factsHtml(t) {
    const row = (label, value, big) =>
      '<div><dt>' + esc(label) + '</dt><dd' + (big ? ' class="big"' : '') + '>' + value + '</dd></div>';
    if (t.status === 'WAITING') {
      const avg = Math.round(t.avgServiceMin * 10) / 10;
      return row('Queue position', t.position, true) +
        row('People ahead of you', t.ahead) +
        row('Estimated wait', esc(fmtMinutes(t.estMinutes)) +
          '<small>' + t.ahead + ' ahead x ' + avg + ' min average</small>') +
        row('Status', esc(CQ.ui.statusLabel[t.status]));
    }
    if (t.status === 'CALLED') {
      return row('Status', 'Being served') + row('Go to', esc(t.counter || CQ.config.counterName)) +
        row('Called at', esc(fmtTime(t.calledAt)));
    }
    if (t.status === 'COMPLETED') {
      return row('Status', 'Completed') + row('Called at', esc(fmtTime(t.calledAt))) +
        row('Finished at', esc(fmtTime(t.completedAt)));
    }
    if (t.status === 'SKIPPED') {
      return row('Status', 'Skipped') + row('Called at', esc(fmtTime(t.calledAt)));
    }
    return row('Status', 'Cancelled') + row('Issued at', esc(fmtTime(t.issuedAt)));
  }

  function bannerHtml(t) {
    if (t.status === 'CALLED') {
      return '<div class="banner banner-call"><span class="lamp" aria-hidden="true"></span><div>' +
        '<strong>It is your turn.</strong> Please go to ' + esc(t.counter || CQ.config.counterName) + ' now.' +
        (t.recalls ? '<br><small>Staff recalled your token at ' + esc(fmtTime(t.lastRecallAt)) + '.</small>' : '') +
        '</div></div>';
    }
    if (t.status === 'WAITING') {
      return '<div class="banner banner-wait"><div>' +
        (t.position === 1 ? '<strong>You are next in line.</strong> Stay close to the department.'
          : '<strong>You are in line.</strong> This page updates on its own, so you can keep it open.') +
        '</div></div>';
    }
    if (t.status === 'COMPLETED') {
      return '<div class="banner banner-done"><div><strong>Service completed.</strong> Thank you for using CampusQueue.</div></div>';
    }
    if (t.status === 'SKIPPED') {
      return '<div class="banner banner-bad"><div><strong>Your token was skipped</strong> because you did not appear at the counter. Take a new token if you still need service.</div></div>';
    }
    return '<div class="banner banner-bad"><div><strong>This token was cancelled.</strong> You can take a new one whenever you are ready.</div></div>';
  }

  function trackHtml(t) {
    const cap = 12;
    const shown = Math.min(t.ahead, cap);
    let pips = '';
    for (let i = 0; i < shown; i++) {
      const serving = i === 0 && t.nowServing && t.ahead <= cap;
      pips += '<span class="pip' + (serving ? ' pip-serving' : '') + '"></span>';
    }
    return '<div class="track" role="img" aria-label="' + t.ahead + ' people ahead of you">' +
      '<div class="track-line">' + (t.ahead > cap ? '<span class="track-more">+' + (t.ahead - cap) + '</span>' : '') + pips +
      '<span class="pip pip-you">You</span></div>' +
      '<div class="track-legend"><span class="key key-serving"></span>At the counter<span class="key key-wait"></span>Waiting</div></div>';
  }

  CQ.router.register('/my-token', {
    title: 'My token',
    access: 'student',
    render(view, params, session) {
      const printUid = CQ.store.readSession('cq_print', null);
      let chosenUid = params.uid || null;     // which token to show when the student holds several
      CQ.store.removeSession('cq_print');

      view.innerHTML =
        '<section class="page-head"><h1>My token</h1></section>' +
        '<section id="mt-empty" class="empty" hidden>' +
        '<h2>You have not taken a token yet</h2><p>Choose a department to join its queue. Your token and position will show up here.</p>' +
        '<a class="btn btn-primary" href="#/departments">Get a token</a></section>' +
        '<nav id="mt-switch" class="token-switch" aria-label="Your tokens"></nav>' +
        '<section id="mt-main" class="token-layout" hidden>' +
        '<div id="mt-ticket"></div>' +
        '<div class="token-side">' +
        '<div id="mt-banner" aria-live="polite"></div>' +
        '<dl class="timers" id="mt-timers" hidden></dl>' +
        '<dl class="facts" id="mt-facts"></dl>' +
        '<div id="mt-live"><div class="board board-small" id="mt-board"><div class="board-head"><span>Currently serving</span>' +
        '<span class="lamp" aria-hidden="true"></span></div><div class="dots-host" id="mt-dots"></div></div>' +
        '<div id="mt-track"></div></div>' +
        '<div class="token-actions" id="mt-actions"></div></div></section>';

      const $ = (id) => document.getElementById(id);
      let animate = true, current = null;

      $('mt-actions').addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-cancel]');
        if (!btn || !current) return;
        const ok = await CQ.ui.confirm({
          title: 'Cancel token ' + current.id + '?',
          message: 'You will lose your place in line. You can take a new token later, but it will go to the back of the queue.',
          confirmText: 'Cancel my token', cancelText: 'Keep my token', tone: 'danger'
        });
        if (!ok) return;
        const res = await CQ.queue.cancel(current.uid);
        CQ.ui.toast(res.ok ? 'Token ' + current.id + ' cancelled.' : res.error, res.ok ? 'ok' : 'error');
        refresh();
      });

      async function refresh() {
        const mine = await CQ.queue.getMyTokens();
        const isActive = (x) => x.status === 'WAITING' || x.status === 'CALLED';
        // show the chosen token, else the first active one, else the newest one
        const t = mine.find((x) => x.uid === chosenUid) || mine.find(isActive) || mine[0] || null;
        current = t;
        CQ.ui.setHtmlIfChanged($('mt-switch'), mine.length > 1
          ? mine.map((x) => '<a class="btn btn-quiet btn-small" href="#/my-token?uid=' + encodeURIComponent(x.uid) + '"' +
              (t && x.uid === t.uid ? ' aria-current="true"' : '') + '>' + esc(x.id) + ' &middot; ' +
              esc(CQ.ui.statusLabel[x.status]) + '</a>').join('')
          : '');
        $('mt-empty').hidden = !!t;
        $('mt-main').hidden = !t;
        if (!t) return;

        const d = CQ.config.departments[t.dept];
        const active = t.status === 'WAITING' || t.status === 'CALLED';

        CQ.ui.setHtmlIfChanged($('mt-ticket'), ticketHtml(t));
        if (animate && printUid === t.uid && !CQ.ui.reducedMotion()) {
          const wrap = $('mt-ticket').querySelector('.ticket-wrap');
          if (wrap) wrap.classList.add('print');
        }
        animate = false;

        CQ.ui.setHtmlIfChanged($('mt-banner'), bannerHtml(t));
        CQ.ui.setHtmlIfChanged($('mt-facts'), factsHtml(t));

        $('mt-live').hidden = !active;
        $('mt-board').className = 'board board-small tone-' + d.tone;
        if (active) {
          CQ.ui.dotBoard($('mt-dots'), t.nowServing || '---', 'Currently serving');
          CQ.ui.setHtmlIfChanged($('mt-track'), t.status === 'WAITING' ? trackHtml(t) : '');
        }

        CQ.ui.setHtmlIfChanged($('mt-actions'),
          t.status === 'WAITING'
            ? '<button type="button" class="btn btn-danger" data-cancel>Cancel this token</button>'
            : (active ? '' : '<a class="btn btn-primary" href="#/departments">Get another token</a>'));

        // The call / recall pop-up, sound and notification come from call-alert.js on every page.
        tick();
      }

      /* ----- the same timers the staff member sees (SRS BR-9) ----- */
      const { clock, callTimers } = CQ.queue;
      function tick() {
        const box = $('mt-timers');
        if (!current || current.status !== 'CALLED') { box.hidden = true; return; }
        const tm = callTimers(current);
        const cell = (label, value, warn) =>
          '<div' + (warn ? ' class="timer-warn"' : '') + '><dt>' + esc(label) + '</dt><dd>' + value + '</dd></div>';
        box.hidden = false;
        box.innerHTML =
          cell('Called', esc(clock(tm.sinceCall)) + ' ago') +
          cell('Recalls', tm.recalls + ' of ' + tm.maxRecalls) +
          (tm.sinceRecall !== null ? cell('Last recall', esc(clock(tm.sinceRecall)) + ' ago') : '') +
          cell('Can be skipped', tm.canSkip ? 'Now, please hurry'
            : tm.recalls ? 'in ' + esc(clock(tm.skipIn)) : 'Only after a recall', tm.canSkip || (tm.recalls > 0 && tm.skipIn < 30000));
      }
      const ticker = setInterval(tick, 1000);
      const stopLive = CQ.ui.live.start(refresh);
      return () => { clearInterval(ticker); stopLive(); };
    }
  });
})();
