/* ==========================================================
   app.js  -  the permanent shell (header + footer) and start-up
   The header is drawn here, once per route or session change,
   and sits outside the page area, so it is always visible.
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});
  const { esc } = CQ.ui;

  const PUBLIC_LINKS = [
    { path: '/about', label: 'About' },
    { path: '/help', label: 'Help' },
    { path: '/contact', label: 'Contact' }
  ];

  function navFor(session) {
    if (!session) return [{ path: '/auth', label: 'Home' }].concat(PUBLIC_LINKS);
    if (session.role === 'staff') {
      return [
        { path: '/home', label: 'Home' },
        { path: '/staff', label: 'Staff panel' },
        { path: '/stats', label: 'Statistics' }
      ].concat(session.canManageStaff ? [{ path: '/manage-staff', label: 'Manage staff' }] : [])
        .concat(PUBLIC_LINKS);
    }
    return [
      { path: '/home', label: 'Home' },
      { path: '/departments', label: 'Get a token' },
      { path: '/my-token', label: 'My token' }
    ].concat(PUBLIC_LINKS);
  }

  const initials = (name) =>
    (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');

  function renderHeader() {
    const session = CQ.auth.session();
    const current = CQ.router.parse().path;
    const links = navFor(session)
      .map((l) =>
        '<a class="nav-link" href="#' + l.path + '"' + (l.path === current ? ' aria-current="page"' : '') + '>' +
        esc(l.label) + '</a>')
      .join('');

    const actions = session
      ? '<a class="user-chip" href="#/profile"' + (current === '/profile' ? ' aria-current="page"' : '') +
        ' title="Open your profile"><span class="avatar" aria-hidden="true">' + esc(initials(session.name)) +
        '</span><span class="user-text"><span class="user-name">' + esc(session.name) +
        '</span><span class="user-role">' + (session.role === 'staff' ? (session.canManageStaff ? 'Supervisor' : 'Staff') : 'Student') + '</span></span></a>' +
        '<button type="button" class="btn btn-light" id="signout-btn">Sign out</button>'
      : '<a class="btn btn-light" href="#/auth?tab=signin">Sign in</a>' +
        '<a class="btn btn-amber" href="#/auth?tab=signup">Create account</a>';

    const header = document.getElementById('site-header');
    const wasOpen = header.classList.contains('open');
    header.innerHTML =
      '<div class="header-inner">' +
      '<a class="brand" href="#' + (session ? '/home' : '/auth') + '" aria-label="CampusQueue home">' +
      '<img class="brand-logo" src="img/uet-logo.svg" alt="" width="46" height="46" />' +
      '<span class="brand-text"><span class="brand-name">CampusQueue</span>' +
      '<span class="brand-sub">UET Lahore</span></span></a>' +
      '<button type="button" class="menu-btn" id="menu-btn" aria-expanded="' + wasOpen + '" aria-controls="header-panel">Menu</button>' +
      '<div class="header-panel" id="header-panel">' +
      '<nav class="main-nav" aria-label="Main">' + links + '</nav>' +
      '<div class="header-actions">' + actions + '</div></div></div>';
  }

  function renderFooter() {
    const session = CQ.auth.session();
    document.getElementById('site-footer').innerHTML =
      '<div class="footer-inner">' +
      '<div><strong class="footer-brand"><img src="img/uet-logo.svg" alt="" width="32" height="32" />CampusQueue</strong>' +
      '<p>A web-based university queue management system for the Fee Section, Admissions Office and Examination Section.</p></div>' +
      '<nav aria-label="Footer"><a href="#' + (session ? '/home' : '/auth') + '">Home</a>' +
      '<a href="#/about">About</a><a href="#/help">Help</a><a href="#/contact">Contact</a>' +
      (session ? '<a href="#/profile">Profile</a>' : '') + '</nav>' +
      '<p class="footer-note">Academic project for Data Structures and Algorithms, Introduction to Data Science and Computer Networking. Prototype for local use, not a public service.</p>' +
      '</div>';
  }

  function renderChrome() { renderHeader(); renderFooter(); }

  document.addEventListener('click', (e) => {
    const header = document.getElementById('site-header');
    if (e.target.closest('#menu-btn')) {
      const open = header.classList.toggle('open');
      document.getElementById('menu-btn').setAttribute('aria-expanded', open);
      return;
    }
    if (e.target.closest('#signout-btn')) {
      CQ.auth.logout().then(() => CQ.ui.toast('You have been signed out.', 'info'));
      return;
    }
    if (header.classList.contains('open') && e.target.closest('#header-panel a')) {
      header.classList.remove('open');
    }
  });

  window.addEventListener('cq:route', renderChrome);
  window.addEventListener('cq:session', renderChrome);
  // Ask the C# backend whether this browser already has a session, then start.
  CQ.auth.load().then(() => {
    renderChrome();
    CQ.router.start();
    if (CQ.callAlert) CQ.callAlert.start();   // call-alert.js is added in Sequence 4
  });
})();
