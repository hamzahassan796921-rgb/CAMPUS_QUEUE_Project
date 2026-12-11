/* ==========================================================
   pages/info-pages.js  -  About, Help, Contact and 404
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});
  const { esc } = CQ.ui;

  const depts = () => Object.values(CQ.config.departments);

  const formatTable =
    '<div class="table-wrap"><table class="table"><thead><tr><th scope="col">Department</th><th scope="col">Token format</th>' +
    '<th scope="col">Example tokens</th></tr></thead><tbody>' +
    depts().map((d) => '<tr><th scope="row"><span class="dot tone-' + d.tone + '"></span>' + esc(d.name) + '</th><td>' + d.prefix +
      '-###</td><td>' + d.prefix + '-001, ' + d.prefix + '-002, ...</td></tr>').join('') +
    '</tbody></table></div>';

  /* ---------------- About ---------------- */
  CQ.router.register('/about', {
    title: 'About',
    access: 'public',
    render(view) {
      const t = CQ.config.team;
      view.innerHTML =
        '<section class="page-head"><h1>About CampusQueue</h1>' +
        '<p class="lead">A simple web-based queue system for university offices, so students do not have to stand in line to find out how long they will wait.</p></section>' +

        '<div class="prose-grid">' +
        '<section><h2>The problem</h2>' +
        '<p>Students often wait outside the Fee Section, Admissions Office and Examination Section with no way to see their place in line or estimate the wait. Staff have no easy way to manage tokens or see when demand is highest.</p>' +
        '<h2>What CampusQueue does</h2>' +
        '<p>Students create an account, take a digital token for a department and follow their position. Staff call, recall, complete and skip tokens from their own panel. A statistics dashboard turns the recorded token data into reports on waiting times and busy hours.</p></section>' +

        '<section><h2>Departments in this version</h2>' + formatTable +
        '<p>Each department keeps its own first-come, first-served line. Priority queues, SMS alerts and automatic no-show timers are left for future versions.</p></section></div>' +

        '<section aria-labelledby="subj-h"><h2 id="subj-h">How three subjects fit together</h2>' +
        '<div class="subject-grid">' +
        '<article><h3>Data Structures and Algorithms</h3><p>The Python server keeps a FIFO deque per department and a dictionary of tokens. The C# backend uses a hand-written hash table to find accounts and a hand-written merge sort to rank the statistics.</p></article>' +
        '<article><h3>Introduction to Data Science</h3><p>Token records are saved as CSV. NumPy, Pandas and Matplotlib turn them into averages, counts and charts.</p></article>' +
        '<article><h3>Computer Networking</h3><p>The browser talks to the C# backend over HTTP and polls it every few seconds. The backend sends newline-framed commands to the Python queue server over TCP sockets; the server handles each connection in its own thread and protects the queues with a lock.</p></article>' +
        '</div></section>' +

        '<section aria-labelledby="team-h"><h2 id="team-h">Project team</h2><div class="team-grid">' +
        '<div><h3>Group members</h3><ul class="plain">' + t.members.map((m) => '<li>' + esc(m) + '</li>').join('') + '</ul></div>' +
        '<div><h3>Supervised by</h3><ul class="plain">' + t.supervisors.map((m) => '<li>' + esc(m) + '</li>').join('') + '</ul></div>' +
        '</div></section>';
    }
  });

  /* ---------------- Help ---------------- */
  const faq = [
    ['Can I hold more than one token?', 'You can hold one active token in each department, so up to three at once. In the same department you must finish or cancel your token before taking another.'],
    ['When can I cancel my token?', 'Only before it has been called. Once staff call your token you can no longer cancel it.'],
    ['What happens if I miss my turn?', 'Staff can recall your token. If you still do not appear, they can skip it. A skipped token is closed, and you will need to take a new one.'],
    ['How is the estimated wait worked out?', 'Number of people ahead of you multiplied by the average service time of the department. If three people are ahead and the average is four minutes, the estimate is about twelve minutes. It is an estimate, so it will move as the queue moves.'],
    ['Do I need to refresh the page?', 'No. Queue boards and your token update by themselves every few seconds.'],
    ['Who can see the statistics?', 'The statistics dashboard and the staff panel are only available to staff accounts.'],
    ['I forgot my password. What now?', 'Password reset is not part of this first version. Use the contact form and the project team will help you.']
  ];

  CQ.router.register('/help', {
    title: 'Help',
    access: 'public',
    render(view) {
      view.innerHTML =
        '<section class="page-head"><h1>Help</h1><p class="lead">Everything you need to take a token and follow it.</p></section>' +
        '<section class="steps" aria-labelledby="h1-h"><h2 id="h1-h">Taking a token</h2><ol>' +
        '<li><strong>Create an account or sign in.</strong> Use your university registration number, a username and a strong password.</li>' +
        '<li><strong>Choose a department.</strong> Open Get a token and pick the department you need.</li>' +
        '<li><strong>Follow your place.</strong> My token shows your number, your position, the token being served and your estimated wait.</li>' +
        '<li><strong>Go to the counter when called.</strong> Your token page will tell you when it is your turn.</li></ol></section>' +
        '<section aria-labelledby="h2-h"><h2 id="h2-h">Token formats</h2>' + formatTable + '</section>' +
        '<section aria-labelledby="h3-h"><h2 id="h3-h">Common questions</h2><div class="faq">' +
        faq.map((f) => '<details><summary>' + esc(f[0]) + '</summary><p>' + esc(f[1]) + '</p></details>').join('') +
        '</div></section>' +
        '<p class="help-foot">Still stuck? <a href="#/contact">Send the team a message.</a></p>';
    }
  });

  /* ---------------- Contact ---------------- */
  CQ.router.register('/contact', {
    title: 'Contact',
    access: 'public',
    render(view) {
      const session = CQ.auth.session();
      view.innerHTML =
        '<section class="page-head"><h1>Contact the team</h1>' +
        '<p class="lead">Found a problem or have a question? Leave a message and the project team will read it.</p></section>' +
        '<div class="contact-layout"><form id="contact-form" class="form-card" novalidate>' +
        '<div class="field"><label for="ct-name">Your name</label><input id="ct-name" type="text" autocomplete="name" aria-describedby="ct-name-msg" />' +
        '<p class="msg" id="ct-name-msg" role="status"></p></div>' +
        '<div class="field"><label for="ct-email">Email address</label><input id="ct-email" type="email" autocomplete="email" aria-describedby="ct-email-msg" />' +
        '<p class="msg" id="ct-email-msg" role="status"></p></div>' +
        '<div class="field"><label for="ct-msg">Message</label><textarea id="ct-msg" rows="6" maxlength="1000" aria-describedby="ct-msg-msg"></textarea>' +
        '<p class="msg" id="ct-msg-msg" role="status"></p></div>' +
        '<button type="submit" class="btn btn-primary">Send message</button></form>' +
        '<aside class="side-note"><h2>Before you write</h2><p>Questions about tokens, cancelling and waiting times are answered on the <a href="#/help">Help page</a>.</p>' +
        '<p>Messages are saved on the CampusQueue server for the project team to read.</p></aside></div>';

      const $ = (id) => document.getElementById(id);
      if (session) {
        $('ct-name').value = session.name || '';
        if (session.email) $('ct-email').value = session.email;
      }
      const setMsg = (id, text) => {
        $(id + '-msg').textContent = text;
        $(id + '-msg').className = 'msg' + (text ? ' msg-error' : '');
        if (text) $(id).setAttribute('aria-invalid', 'true'); else $(id).removeAttribute('aria-invalid');
      };

      $('contact-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const nameBad = CQ.auth.validate.fullName($('ct-name').value);
        const mailBad = CQ.auth.validate.email($('ct-email').value);
        const text = $('ct-msg').value.trim();
        const msgBad = text.length < 10 ? 'Write at least 10 characters so we can understand the problem.' : '';
        setMsg('ct-name', nameBad);
        setMsg('ct-email', mailBad);
        setMsg('ct-msg', msgBad);
        const first = nameBad ? 'ct-name' : mailBad ? 'ct-email' : msgBad ? 'ct-msg' : null;
        if (first) { $(first).focus(); return; }
        const res = await CQ.api.post('/api/contact', { name: $('ct-name').value.trim(), email: $('ct-email').value.trim(), message: text });
        if (!res.ok) { CQ.ui.toast(res.error, 'error'); return; }
        $('contact-form').reset();
        CQ.ui.toast('Message sent. Thank you for getting in touch.', 'ok');
      });
    }
  });

  /* ---------------- 404 ---------------- */
  CQ.router.register('/404', {
    title: 'Page not found',
    access: 'public',
    render(view) {
      const session = CQ.auth.session();
      view.innerHTML =
        '<section class="empty"><h1>This page does not exist</h1>' +
        '<p>The address may be mistyped, or the page may have moved.</p>' +
        '<a class="btn btn-primary" href="#' + (session ? '/home' : '/auth') + '">Back to home</a></section>';
    }
  });
})();
