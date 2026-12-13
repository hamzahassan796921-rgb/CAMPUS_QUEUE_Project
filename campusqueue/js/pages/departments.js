/* ==========================================================
   pages/departments.js  -  choose a department and get a token
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});
  const { esc, fmtMinutes } = CQ.ui;

  CQ.router.register('/departments', {
    title: 'Get a token',
    access: 'student',
    render(view, params, session) {
      const depts = Object.values(CQ.config.departments);

      view.innerHTML =
        '<section class="page-head"><h1>Get a token</h1>' +
        '<p class="lead">Choose the department you need. Each department has its own line, served in the order tokens are taken.</p></section>' +
        '<div id="active-note" aria-live="polite"></div>' +
        '<div class="dept-grid">' +
        depts.map((d) =>
          '<article class="dept-card tone-' + d.tone + '">' +
          '<div class="dept-top"><h2>' + esc(d.name) + '</h2>' +
          '<span class="dept-format" title="Token format">' + d.prefix + '-###</span></div>' +
          '<p class="dept-blurb">' + esc(d.blurb) + '</p>' +
          '<dl class="dept-stats">' +
          '<div><dt>Now serving</dt><dd id="serve-' + d.code + '">-</dd></div>' +
          '<div><dt>Waiting</dt><dd id="wait-' + d.code + '">-</dd></div>' +
          '<div><dt>Your wait if you join now</dt><dd id="est-' + d.code + '">-</dd></div></dl>' +
          '<button type="button" class="btn btn-primary btn-block" data-get="' + d.code + '" disabled>Get ' + (/^[AEIOU]/.test(d.name) ? 'an ' : 'a ') + esc(d.name) + ' token</button>' +
          '</article>').join('') + '</div>';

      // department code -> the student's active token there (one per department, SRS FR-3.7)
      let activeByDept = {};
      const buttons = view.querySelectorAll('[data-get]');

      function setButtons() {
        buttons.forEach((b) => { b.disabled = !!activeByDept[b.dataset.get]; });
      }

      buttons.forEach((b) =>
        b.addEventListener('click', async () => {
          b.disabled = true;
          CQ.callAlert.askPermission();      // so the student can be told when the token is called
          const res = await CQ.queue.getToken(b.dataset.get);
          if (!res.ok) {
            CQ.ui.toast(res.error, 'error');
            setButtons();
            return;
          }
          CQ.store.writeSession('cq_print', res.token.uid);
          CQ.ui.toast('Token ' + res.token.id + ' issued.', 'ok');
          CQ.router.go('/my-token?uid=' + encodeURIComponent(res.token.uid));
        }));

      return CQ.ui.live.start(async () => {
        const all = await CQ.queue.getAllStatus();
        Object.keys(all).forEach((code) => {
          const s = all[code];
          document.getElementById('serve-' + code).textContent = s.nowServing ? s.nowServing.id : 'None yet';
          document.getElementById('wait-' + code).textContent = s.waitingCount + (s.waitingCount === 1 ? ' person' : ' people');
          document.getElementById('est-' + code).textContent = fmtMinutes(s.newTokenEstMin);
        });
        const mine = await CQ.queue.getMyTokens();
        activeByDept = {};
        mine.forEach((t) => { if (t.status === 'WAITING' || t.status === 'CALLED') activeByDept[t.dept] = t; });
        const held = Object.values(activeByDept);
        CQ.ui.setHtmlIfChanged(document.getElementById('active-note'), held.length
          ? '<p class="notice notice-info">You already hold ' +
            held.map((t) => '<strong>' + esc(t.id) + '</strong> (' + esc(CQ.config.departments[t.dept].name) + ')').join(', ') +
            '. You can hold one token in each department at a time. <a href="#/my-token">View my tokens</a></p>'
          : '');
        setButtons();
      });
    }
  });
})();
