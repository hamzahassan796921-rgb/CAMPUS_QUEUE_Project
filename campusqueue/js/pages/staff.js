/* ==========================================================
   pages/staff.js  -  staff panel (staff accounts only)
   Select assigned department, view waiting tokens, call next,
   recall, complete, skip, view queue and service status, and
   look up a token.
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});
  const { esc, fmtTime, fmtMinutes } = CQ.ui;

  function detailsHtml(t) {
    const rows = [
      ['Token', t.id], ['Department', CQ.config.departments[t.dept].name],
      ['Student', t.studentName + (t.registrationNo ? ' (' + t.registrationNo + ')' : '')],
      ['Status', CQ.ui.statusLabel[t.status]], ['Issued', fmtTime(t.issuedAt)],
      ['Called', t.calledAt ? fmtTime(t.calledAt) : 'Not called'],
      ['Finished', t.completedAt ? fmtTime(t.completedAt) : '-']
    ];
    if (t.status === 'WAITING') rows.push(['Queue position', t.position]);
    return '<dl class="lookup-card tone-' + CQ.config.departments[t.dept].tone + '">' +
      rows.map((r) => '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>').join('') + '</dl>';
  }

  CQ.router.register('/staff', {
    title: 'Staff panel',
    access: 'staff',
    render(view, params, session) {
      const assigned = session.departments;
      let code = assigned.indexOf(params.dept) >= 0 ? params.dept : assigned[0];
      let serving = null;
      let waitingCount = 0;

      view.innerHTML =
        '<section class="page-head"><h1>Staff panel</h1>' +
        '<p class="lead">Signed in as ' + esc(session.name) + '. Pick a department to manage its queue.</p></section>' +

        '<div class="dept-tabs" role="group" aria-label="Assigned department">' +
        assigned.map((c) =>
          '<button type="button" class="dept-tab tone-' + CQ.config.departments[c].tone + '" data-dept="' + c + '" aria-pressed="' + (c === code) + '">' +
          esc(CQ.config.departments[c].name) + '</button>').join('') + '</div>' +

        '<div class="desk">' +
        '<section class="desk-control" aria-labelledby="desk-h">' +
        '<h2 id="desk-h" class="sr-only">Service desk</h2>' +
        '<div class="board" id="desk-board"><div class="board-head"><span id="desk-name">Now serving</span><span class="lamp" aria-hidden="true"></span></div>' +
        '<div class="dots-host" id="desk-dots"></div>' +
        '<div class="board-foot" id="desk-foot"></div></div>' +
        '<div id="desk-detail" class="desk-detail" aria-live="polite"></div>' +
        '<dl class="timers" id="desk-timers" hidden></dl>' +
        '<div class="btn-row">' +
        '<button type="button" class="btn btn-primary" id="act-call">Call next</button>' +
        '<button type="button" class="btn btn-quiet" id="act-recall">Recall</button>' +
        '<button type="button" class="btn btn-quiet" id="act-complete">Mark completed</button>' +
        '<button type="button" class="btn btn-danger" id="act-skip">Skip</button></div></section>' +

        '<section class="desk-list" aria-labelledby="list-h"><div class="section-head"><h2 id="list-h">Waiting tokens</h2>' +
        '<span class="live-tag"><span class="lamp" aria-hidden="true"></span>Live</span></div>' +
        '<div class="table-wrap"><table class="table"><thead><tr><th scope="col">Position</th><th scope="col">Token</th>' +
        '<th scope="col">Student</th><th scope="col">Issued</th><th scope="col">Waiting</th></tr></thead>' +
        '<tbody id="wait-rows"></tbody></table></div></section></div>' +

        '<section aria-labelledby="status-h"><h2 id="status-h">Queue and service status</h2>' +
        '<dl class="tiles" id="status-tiles"></dl></section>' +

        '<section class="lookup" aria-labelledby="lookup-h"><h2 id="lookup-h">Look up a token</h2>' +
        '<form id="lookup-form" class="inline-form" novalidate>' +
        '<div class="field"><label for="lookup-in">Token number</label>' +
        '<input id="lookup-in" type="text" inputmode="text" autocomplete="off" placeholder="For example F-004" maxlength="8" /></div>' +
        '<button type="submit" class="btn btn-quiet">Find token</button></form>' +
        '<div id="lookup-out" aria-live="polite"></div></section>';

      const $ = (id) => document.getElementById(id);

      /* ----- department tabs ----- */
      view.querySelectorAll('[data-dept]').forEach((b) =>
        b.addEventListener('click', () => {
          code = b.dataset.dept;
          view.querySelectorAll('[data-dept]').forEach((x) => x.setAttribute('aria-pressed', x === b));
          $('desk-dots')._text = null; // redraw the board for the new department
          refresh();
        }));

      /* ----- actions ----- */
      async function run(promise, okText) {
        const res = await promise;
        CQ.ui.toast(res.ok ? okText(res) : res.error, res.ok ? 'ok' : 'error');
        refresh();
      }
      $('act-call').addEventListener('click', () => run(CQ.queue.callNext(code), (r) => 'Called ' + r.token.id + '.'));
      $('act-recall').addEventListener('click', () => run(CQ.queue.recall(code), (r) => 'Recalled ' + r.token.id + '.'));
      $('act-complete').addEventListener('click', () => serving && run(CQ.queue.complete(code), (r) => r.token.id + ' marked as completed.'));
      $('act-skip').addEventListener('click', async () => {
        if (!serving) return;
        const ok = await CQ.ui.confirm({
          title: 'Skip token ' + serving.id + '?',
          message: 'Use this when the student did not appear at the counter. The token will be closed and will not count as a completed service.',
          confirmText: 'Skip token', cancelText: 'Go back', tone: 'danger'
        });
        if (ok) run(CQ.queue.skip(code), (r) => r.token.id + ' skipped.');
      });

      /* ----- lookup ----- */
      $('lookup-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const res = await CQ.queue.lookup($('lookup-in').value);
        $('lookup-out').innerHTML = res.ok
          ? detailsHtml(res.token)
          : '<p class="notice notice-error">' + esc(res.error) + '</p>';
      });

      /* ----- refresh ----- */
      async function refresh() {
        const s = await CQ.queue.getStatus(code);
        const d = CQ.config.departments[code];
        serving = s.nowServing;
        waitingCount = s.waitingCount;

        $('desk-board').className = 'board tone-' + d.tone;
        $('desk-name').textContent = d.name + ', now serving';
        $('desk-foot').textContent = CQ.config.counterName;
        CQ.ui.dotBoard($('desk-dots'), serving ? serving.id : '---', 'Now serving');

        CQ.ui.setHtmlIfChanged($('desk-detail'), serving
          ? '<p><strong>' + esc(serving.id) + '</strong> for <strong>' + esc(serving.studentName) + '</strong>' +
            (serving.registrationNo ? ' (' + esc(serving.registrationNo) + ')' : '') + ', called at ' +
            esc(fmtTime(serving.calledAt)) + '.</p>'
          : '<p>No token is being served. ' + (waitingCount ? 'Call the next token to start.' : 'Nobody is waiting yet.') + '</p>');

        $('act-call').disabled = !!serving || !waitingCount;
        $('act-complete').disabled = !serving;

        CQ.ui.setHtmlIfChanged($('wait-rows'), s.waiting.length
          ? s.waiting.map((t) =>
              '<tr><td>' + t.position + '</td><td><strong>' + esc(t.id) + '</strong></td><td>' + esc(t.studentName) +
              (t.registrationNo ? '<br><small>' + esc(t.registrationNo) + '</small>' : '') +
              '</td><td>' + esc(fmtTime(t.issuedAt)) + '</td><td class="num" data-since="' + t.issuedAt + '"></td></tr>').join('')
          : '<tr><td colspan="5" class="table-empty">Nobody is waiting in this queue.</td></tr>');

        const tile = (label, value) => '<div><dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd></div>';
        CQ.ui.setHtmlIfChanged($('status-tiles'),
          tile('Waiting now', s.waitingCount) + tile('Tokens issued today', s.issuedToday) +
          tile('Completed today', s.completedToday) + tile('Skipped today', s.skippedToday) +
          tile('Cancelled today', s.cancelledToday) +
          tile('Average service time', fmtMinutes(s.avgServiceMin)) +
          tile('Wait for a new arrival', fmtMinutes(s.newTokenEstMin)));
        tick();
      }

      /* ----- timers: redrawn every second between polls (SRS BR-9) ----- */
      const { clock, callTimers } = CQ.queue;
      function tick() {
        const now = CQ.queue.serverNow();
        view.querySelectorAll('[data-since]').forEach((el) => {
          el.textContent = clock(now - Number(el.dataset.since));
        });

        const recallBtn = $('act-recall'), skipBtn = $('act-skip');
        if (!serving) {
          $('desk-timers').hidden = true;
          recallBtn.disabled = true; recallBtn.textContent = 'Recall';
          skipBtn.disabled = true; skipBtn.textContent = 'Skip';
          return;
        }
        const tm = callTimers(serving);
        $('desk-timers').hidden = false;
        const cell = (label, value, warn) =>
          '<div' + (warn ? ' class="timer-warn"' : '') + '><dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd></div>';
        $('desk-timers').innerHTML =
          cell('Called', clock(tm.sinceCall) + ' ago') +
          cell('Recalls', tm.recalls + ' of ' + tm.maxRecalls) +
          (tm.sinceRecall !== null ? cell('Last recall', clock(tm.sinceRecall) + ' ago') : '') +
          cell('Skip allowed', tm.canSkip ? 'Now' : (tm.recalls ? 'in ' + clock(tm.skipIn) : 'after 1 recall'), tm.canSkip);

        recallBtn.disabled = !tm.canRecall;
        recallBtn.textContent = tm.recallIn === null ? 'Recall (' + tm.maxRecalls + ' used)'
          : tm.canRecall ? 'Recall (' + (tm.recalls + 1) + ' of ' + tm.maxRecalls + ')'
          : 'Recall in ' + clock(tm.recallIn);
        skipBtn.disabled = !tm.canSkip;
        skipBtn.textContent = tm.canSkip ? 'Skip' : tm.recalls ? 'Skip in ' + clock(tm.skipIn) : 'Skip (recall first)';
      }
      const ticker = setInterval(tick, 1000);
      const stopLive = CQ.ui.live.start(refresh);
      return () => { clearInterval(ticker); stopLive(); };
    }
  });
})();
