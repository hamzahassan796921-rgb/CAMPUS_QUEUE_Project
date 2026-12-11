/* ==========================================================
   pages/auth-page.js  -  sign in and create account
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});
  const { esc } = CQ.ui;

  const DEMO_BOARD = [
    { text: 'F-014', dept: 'FEE' },
    { text: 'A-007', dept: 'ADMISSIONS' },
    { text: 'E-021', dept: 'EXAM' },
    { text: 'F-015', dept: 'FEE' }
  ];

  const field = (o) =>
    '<div class="field">' +
    '<label for="' + o.id + '">' + o.label + '</label>' +
    (o.hint ? '<p class="hint" id="' + o.id + '-hint">' + o.hint + '</p>' : '') +
    '<input id="' + o.id + '" name="' + o.name + '" type="' + (o.type || 'text') + '" autocomplete="' + (o.auto || 'off') + '"' +
    (o.extra || '') + ' aria-describedby="' + o.id + '-msg" />' +
    '<p class="msg" id="' + o.id + '-msg" role="status"></p></div>';

  function passwordField(id, name, label, auto) {
    return '<div class="field">' +
      '<label for="' + id + '">' + label + '</label>' +
      '<div class="input-row"><input id="' + id + '" name="' + name + '" type="password" autocomplete="' + auto +
      '" aria-describedby="' + id + '-msg" />' +
      '<button type="button" class="show-btn" data-show="' + id + '" aria-pressed="false">Show</button></div>' +
      '<p class="msg" id="' + id + '-msg" role="status"></p></div>';
  }

  function setMsg(input, text, kind) {
    const msg = document.getElementById(input.id + '-msg');
    msg.textContent = text || '';
    msg.className = 'msg' + (kind ? ' msg-' + kind : '');
    if (kind === 'error') input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  CQ.router.register('/auth', {
    title: 'Sign in',
    access: 'guest',
    render(view, params) {
      view.innerHTML =
        '<section class="auth-layout">' +
        '<div class="auth-intro">' +
        '<h1>Get your token online, then wait wherever you like.</h1>' +
        '<p class="lead">Choose a department, take a digital token and watch your place in the line move. No more standing outside the office.</p>' +
        '<ul class="auth-points"><li>Fee Section, Admissions Office and Examination Section</li>' +
        '<li>Live queue position and estimated waiting time</li>' +
        '<li>An alert on your screen the moment you are called</li></ul>' +
        '<div class="board tone-fee" id="hero-board">' +
        '<div class="board-head"><span>Now serving</span><span class="lamp" aria-hidden="true"></span></div>' +
        '<div class="dots-host" id="hero-dots"></div>' +
        '<div class="board-foot" id="hero-foot">Fee Section, ' + esc(CQ.config.counterName) + '</div></div>' +
        '<p class="fine">This is an example display. The live boards appear on the home page after you sign in.</p>' +
        '</div>' +

        '<div class="auth-card">' +
        '<div class="tabs" role="tablist" aria-label="Account options">' +
        '<button type="button" role="tab" class="tab" id="tab-signin" aria-controls="panel-signin" aria-selected="true">Sign in</button>' +
        '<button type="button" role="tab" class="tab" id="tab-signup" aria-controls="panel-signup" aria-selected="false" tabindex="-1">Create account</button>' +
        '</div>' +

        /* ----- sign in ----- */
        '<div role="tabpanel" id="panel-signin" aria-labelledby="tab-signin">' +
        '<p class="notice notice-ok" id="si-notice" hidden></p>' +
        '<form id="signin-form" novalidate>' +
        '<fieldset class="segmented"><legend>I am a</legend>' +
        '<label><input type="radio" name="role" value="student" checked /><span>Student</span></label>' +
        '<label><input type="radio" name="role" value="staff" /><span>Staff member</span></label></fieldset>' +
        field({ id: 'si-id', name: 'identifier', label: '<span id="si-id-label">Username</span>', auto: 'username' }) +
        passwordField('si-pass', 'password', 'Password', 'current-password') +
        '<label class="check"><input type="checkbox" id="si-keep" /> Keep me signed in on this device</label>' +
        '<p class="notice notice-error" id="si-error" role="alert" hidden></p>' +
        '<button type="submit" class="btn btn-primary btn-block" id="si-submit">Sign in</button>' +
        '<p class="switch-line" id="si-switch">New to CampusQueue? <button type="button" class="link-btn" data-tab="signup">Create an account</button></p>' +
        '<p class="switch-line" id="si-staff-note" hidden>Staff accounts are created by the staff supervisor. There is no public staff sign-up.</p>' +
        '</form></div>' +

        /* ----- sign up ----- */
        '<div role="tabpanel" id="panel-signup" aria-labelledby="tab-signup" hidden>' +
        '<form id="signup-form" novalidate>' +
        field({ id: 'su-name', name: 'fullName', label: 'Full name', auto: 'name' }) +
        field({ id: 'su-reg', name: 'registrationNo', label: 'Registration number', hint: 'As on your university card, for example 2025-DS-157.' }) +
        field({ id: 'su-user', name: 'username', label: 'Username', auto: 'username', hint: '4 to 20 characters. Letters, numbers, dots and underscores.' }) +
        passwordField('su-pass', 'password', 'Password', 'new-password') +
        '<div class="strength" aria-live="polite"><div class="meter" id="su-meter" data-level="0"><span></span><span></span><span></span><span></span></div><span id="su-strength-text">Password strength</span></div>' +
        '<ul class="checklist" id="su-checklist"></ul>' +
        passwordField('su-confirm', 'confirm', 'Confirm password', 'new-password') +
        '<button type="submit" class="btn btn-primary btn-block" id="su-submit">Create account</button>' +
        '<p class="switch-line">Already registered? <button type="button" class="link-btn" data-tab="signin">Sign in</button></p>' +
        '</form></div>' +
        '</div></section>';

      const $ = (id) => document.getElementById(id);

      /* ----- hero board: the one animated moment on this page ----- */
      const hero = $('hero-dots');
      let step = 0;
      CQ.ui.dotBoard(hero, DEMO_BOARD[0].text);
      let ticker = null;
      if (!CQ.ui.reducedMotion()) {
        ticker = setInterval(() => {
          step = (step + 1) % DEMO_BOARD.length;
          const item = DEMO_BOARD[step];
          const d = CQ.config.departments[item.dept];
          $('hero-board').className = 'board tone-' + d.tone;
          $('hero-foot').textContent = d.name + ', ' + CQ.config.counterName;
          CQ.ui.dotBoard(hero, item.text);
        }, 5200);
      }

      /* ----- tabs ----- */
      function showTab(name, focus) {
        ['signin', 'signup'].forEach((t) => {
          const active = t === name;
          $('tab-' + t).setAttribute('aria-selected', active);
          $('tab-' + t).tabIndex = active ? 0 : -1;
          $('panel-' + t).hidden = !active;
        });
        document.title = (name === 'signup' ? 'Create account' : 'Sign in') + ' | ' + CQ.config.appName;
        if (focus) $(name === 'signup' ? 'su-name' : 'si-id').focus();
      }
      view.querySelectorAll('[role=tab]').forEach((b) =>
        b.addEventListener('click', () => showTab(b.id === 'tab-signup' ? 'signup' : 'signin', true)));
      view.querySelectorAll('[data-tab]').forEach((b) =>
        b.addEventListener('click', () => showTab(b.dataset.tab, true)));
      view.querySelector('.tabs').addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          const next = $('tab-signin').getAttribute('aria-selected') === 'true' ? 'signup' : 'signin';
          showTab(next, false);
          $('tab-' + next).focus();
        }
      });
      showTab(params.tab === 'signup' ? 'signup' : 'signin', false);

      /* ----- show / hide password ----- */
      view.querySelectorAll('[data-show]').forEach((b) =>
        b.addEventListener('click', () => {
          const input = $(b.dataset.show);
          const show = input.type === 'password';
          input.type = show ? 'text' : 'password';
          b.textContent = show ? 'Hide' : 'Show';
          b.setAttribute('aria-pressed', show);
        }));

      /* ----- sign in ----- */
      const siForm = $('signin-form');
      const siErr = $('si-error');
      function applyRole() {
        const staff = siForm.role.value === 'staff';
        $('si-id-label').textContent = staff ? 'Staff username' : 'Username';
        $('si-switch').hidden = staff;
        $('si-staff-note').hidden = !staff;
      }
      siForm.querySelectorAll('input[name=role]').forEach((r) => r.addEventListener('change', applyRole));

      siForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        siErr.hidden = true;
        $('si-notice').hidden = true;
        const btn = $('si-submit');
        btn.disabled = true;
        btn.textContent = 'Signing in...';
        const res = await CQ.auth.login({
          identifier: $('si-id').value,
          password: $('si-pass').value,
          role: siForm.role.value,
          keep: $('si-keep').checked
        });
        if (!res.ok) {
          btn.disabled = false;
          btn.textContent = 'Sign in';
          siErr.textContent = res.error;
          siErr.hidden = false;
          if (res.code === 'WRONG_ROLE') {
            // The password was right but the wrong "I am a" option was chosen: switch it for them.
            siForm.role.value = siForm.role.value === 'staff' ? 'student' : 'staff';
            applyRole();
            siErr.textContent = 'This is a ' + siForm.role.value + ' account, so we switched "I am a" to ' +
              (siForm.role.value === 'staff' ? '"Staff member"' : '"Student"') + '. Press Sign in again.';
            $('si-submit').focus();
            return;
          }
          $('si-pass').value = '';
          $('si-pass').focus();
          return;
        }
        CQ.ui.toast('Signed in. Welcome to CampusQueue.', 'ok');
      });

      /* ----- sign up: live checks ----- */
      const suForm = $('signup-form');
      const nameIn = $('su-name'), userIn = $('su-user'), regIn = $('su-reg');
      const passIn = $('su-pass'), confIn = $('su-confirm');
      let userTimer = null;

      // The format is checked here; whether the name is free is asked from the backend.
      async function checkUsername(final) {
        const v = userIn.value;
        if (!v && !final) { setMsg(userIn, '', ''); return true; }
        const bad = CQ.auth.validate.username(v);
        if (bad) { setMsg(userIn, bad, 'error'); return false; }
        const free = await CQ.auth.usernameAvailable(v);
        if (userIn.value !== v) return true;            // the user kept typing; a newer check will run
        if (!free) { setMsg(userIn, 'That username is already taken. Try a different one.', 'error'); return false; }
        setMsg(userIn, 'Username is available.', 'ok');
        return true;
      }
      userIn.addEventListener('input', () => { clearTimeout(userTimer); userTimer = setTimeout(() => { checkUsername(false); updatePassword(); }, 220); });
      userIn.addEventListener('blur', () => { if (userIn.value) checkUsername(true); });

      nameIn.addEventListener('blur', () => {
        const bad = CQ.auth.validate.fullName(nameIn.value);
        setMsg(nameIn, bad, bad ? 'error' : '');
      });

      regIn.addEventListener('blur', () => {
        if (!regIn.value) return;
        const bad = CQ.auth.validate.registrationNo(regIn.value);
        setMsg(regIn, bad, bad ? 'error' : '');
      });

      const levelText = ['Password strength', 'Weak', 'Fair', 'Good', 'Strong'];
      function updatePassword() {
        const checks = CQ.auth.validate.passwordChecks(passIn.value, userIn.value);
        $('su-checklist').innerHTML = checks
          .map((c) => '<li class="' + (c.ok ? 'is-ok' : '') + '"><span class="tick" aria-hidden="true"></span>' + esc(c.label) +
            '<span class="sr-only">' + (c.ok ? ' (done)' : ' (not yet)') + '</span></li>')
          .join('');
        const level = CQ.auth.validate.strength(passIn.value, userIn.value);
        $('su-meter').dataset.level = level;
        $('su-strength-text').textContent = levelText[level];
        if (passIn.getAttribute('aria-invalid') && !CQ.auth.validate.password(passIn.value, userIn.value)) setMsg(passIn, '', '');
        if (confIn.value) checkConfirm();
      }
      function checkConfirm() {
        if (!confIn.value) { setMsg(confIn, '', ''); return; }
        if (confIn.value !== passIn.value) setMsg(confIn, 'The two passwords do not match.', 'error');
        else setMsg(confIn, 'Passwords match.', 'ok');
      }
      passIn.addEventListener('input', updatePassword);
      confIn.addEventListener('input', checkConfirm);
      updatePassword();

      suForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = $('su-submit');
        btn.disabled = true;
        btn.textContent = 'Creating account...';
        // Check that both passwords match here; everything else is checked by the backend too.
        if (passIn.value !== confIn.value) {
          btn.disabled = false;
          btn.textContent = 'Create account';
          setMsg(confIn, 'The two passwords do not match.', 'error');
          confIn.focus();
          return;
        }
        const res = await CQ.auth.register({
          fullName: nameIn.value, username: userIn.value, registrationNo: regIn.value,
          password: passIn.value
        });
        btn.disabled = false;
        btn.textContent = 'Create account';
        if (!res.ok) {
          const order = [['fullName', nameIn], ['registrationNo', regIn], ['username', userIn], ['password', passIn]];
          let first = null;
          order.forEach(([key, input]) => {
            if (res.errors[key]) { setMsg(input, res.errors[key], 'error'); if (!first) first = input; }
          });
          if (first) first.focus();
          return;
        }
        suForm.reset();
        updatePassword();
        ['su-name', 'su-user', 'su-reg', 'su-pass', 'su-confirm'].forEach((id) => setMsg($(id), '', ''));
        showTab('signin', false);
        siForm.role.value = 'student';
        applyRole();
        $('si-id').value = res.username;
        $('si-pass').value = '';
        const note = $('si-notice');
        note.textContent = 'Account created. Sign in with your new password to continue.';
        note.hidden = false;
        $('si-pass').focus();
      });

      return () => { if (ticker) clearInterval(ticker); clearTimeout(userTimer); };
    }
  });
})();
