/* ==========================================================
   pages/home.js  -  home for students and staff
   Shows the live "now serving" board for every department.
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});
  const { esc, fmtMinutes, fmtTime } = CQ.ui;

  function boardCard(code, session) {
    const d = CQ.config.departments[code];
    const link = session.role === 'staff'
      ? (session.departments.indexOf(code) >= 0
          ? '<a class="btn btn-quiet btn-small" href="#/staff?dept=' + code + '">Open this queue</a>' : '')
      : '<a class="btn btn-quiet btn-small" href="#/departments">Get a token</a>';
    return '<article class="board tone-' + d.tone + '" id="b-' + code + '">' +
      '<div class="board-head"><span>' + esc(d.name) + '</span><span class="lamp" aria-hidden="true"></span></div>' +
      '<p class="board-sub">Now serving</p>' +
      '<div class="dots-host" id="dots-' + code + '"></div>' +
      '<dl class="board-stats">' +
      '<div><dt>Waiting</dt><dd id="wait-' + code + '">-</dd></div>' +
      '<div><dt>New token wait</dt><dd id="est-' + code + '">-</dd></div></dl>' +
      '<div class="board-actions">' + link + '</div></article>';
  }

  // One strip per active token (a student may hold one token in each department)
  function tokenStrips(tokens) {
    const active = tokens.filter((t) => t.status === 'WAITING' || t.status === 'CALLED');
    if (!active.length) {
      return '<div class="strip strip-empty"><div><h2>You have no active token</h2>' +
        '<p>Pick a department and take a token to join its queue.</p></div>' +
        '<a class="btn btn-primary" href="#/departments">Get a token</a></div>';
    }
    return active.map(tokenStrip).join('');
  }

  function tokenStrip(t) {
    const d = CQ.config.departments[t.dept];
    const state = t.status === 'CALLED'
      ? '<strong>It is your turn.</strong> Go to ' + esc(t.counter || CQ.config.counterName) + '.'
      : 'Position <strong>' + t.position + '</strong> in line, about <strong>' + esc(fmtMinutes(t.estMinutes)) + '</strong> to go.';
    return '<div class="strip tone-' + d.tone + '"><div class="strip-token">' + esc(t.id) + '</div>' +
      '<div><h2>' + esc(d.name) + '</h2><p>' + state + '</p></div>' +
      '<a class="btn btn-primary" href="#/my-token?uid=' + encodeURIComponent(t.uid) + '">View my token</a></div>';
  }

  CQ.router.register('/home', {
    title: 'Home',
    access: 'user',
    render(view, params, session) {
      const first = (session.name || '').split(' ')[0];
      const isStaff = session.role === 'staff';
      const today = new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });

      view.innerHTML =
        '<section class="page-head"><h1>Hello, ' + esc(first) + '</h1><p class="lead">' + esc(today) + '. ' +
        (isStaff
          ? 'Here is where each queue stands right now.'
          : 'Here is where each queue stands right now, and where you are in line.') + '</p></section>' +
        (isStaff
          ? '<section class="strip strip-staff"><div><h2>Your tools</h2><p>Call and finish tokens, look up a token, or review the numbers.</p></div>' +
            '<div class="strip-actions"><a class="btn btn-primary" href="#/staff">Open staff panel</a>' +
            '<a class="btn btn-quiet" href="#/stats">View statistics</a></div></section>'
          : '<section id="my-strip" aria-live="polite"></section>') +
        '<section aria-labelledby="live-h"><div class="section-head"><h2 id="live-h">Live queues</h2>' +
        '<span class="live-tag"><span class="lamp" aria-hidden="true"></span>Updates every few seconds</span></div>' +
        '<div class="board-grid">' + Object.keys(CQ.config.departments).map((c) => boardCard(c, session)).join('') + '</div></section>' +
        (isStaff ? '' :
          '<section class="steps" aria-labelledby="how-h"><h2 id="how-h">How it works</h2><ol>' +
          '<li><strong>Get a token.</strong> Choose a department. Your token looks like F-001.</li>' +
          '<li><strong>Watch your place.</strong> Your position and estimated wait update on their own.</li>' +
          '<li><strong>Go to the counter.</strong> When your number appears as now serving, walk up to ' + esc(CQ.config.counterName) + '.</li>' +
          '</ol></section>');

      return CQ.ui.live.start(async () => {
        const all = await CQ.queue.getAllStatus();
        Object.keys(all).forEach((code) => {
          const s = all[code];
          CQ.ui.dotBoard(document.getElementById('dots-' + code), s.nowServing ? s.nowServing.id : '---');
          document.getElementById('wait-' + code).textContent = s.waitingCount + (s.waitingCount === 1 ? ' person' : ' people');
          document.getElementById('est-' + code).textContent = fmtMinutes(s.newTokenEstMin);
        });
        if (!isStaff) {
          const mine = await CQ.queue.getMyTokens();
          CQ.ui.setHtmlIfChanged(document.getElementById('my-strip'), tokenStrips(mine));
        }
      });
    }
  });
})();
