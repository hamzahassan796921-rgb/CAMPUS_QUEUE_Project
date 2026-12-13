/* ==========================================================
   pages/profile.js  -  account details
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});
  const { esc, fmtDate } = CQ.ui;

  CQ.router.register('/profile', {
    title: 'Profile',
    access: 'user',
    render(view, params, session) {
      const staff = session.role === 'staff';
      const rows = [
        ['Name', session.name],
        ['Username', session.username],
        ['Account type', staff ? (session.canManageStaff ? 'Staff (supervisor)' : 'Staff') : 'Student']
      ];
      if (staff) {
        rows.push(['Assigned departments', session.departments.map((c) => CQ.config.departments[c].name).join(', ')]);
      } else {
        rows.push(['Registration number', session.registrationNo || '-']);
        rows.push(['Account id', session.accountId]);
        rows.push(['Member since', fmtDate(session.createdAt)]);
      }

      view.innerHTML =
        '<section class="page-head"><h1>Your profile</h1>' +
        '<p class="lead">' + (staff
          ? (session.canManageStaff
            ? 'As a supervisor you can create and manage staff accounts from the Manage staff page.'
            : 'Staff accounts are managed by your supervisor. Ask them if your details or departments need to change.')
          : 'Your account is saved on the CampusQueue server, so you can sign in from any device on the network.') + '</p></section>' +
        '<section class="profile-card"><dl class="facts facts-list">' +
        rows.map((r) => '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>').join('') + '</dl>' +
        '<div class="btn-row">' +
        (staff
          ? '<a class="btn btn-primary" href="#/staff">Open staff panel</a>' +
            (session.canManageStaff ? '<a class="btn btn-quiet" href="#/manage-staff">Manage staff</a>' : '')
          : '<a class="btn btn-primary" href="#/my-token">View my token</a>') +
        '<button type="button" class="btn btn-quiet" id="profile-signout">Sign out</button></div></section>';

      document.getElementById('profile-signout').addEventListener('click', async () => {
        await CQ.auth.logout();
        CQ.ui.toast('You have been signed out.', 'info');
      });
    }
  });
})();
