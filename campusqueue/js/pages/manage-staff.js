/* ==========================================================
   pages/manage-staff.js  -  staff accounts (supervisor only)
   A supervisor is a staff account with the manage-staff
   permission (SRS FR-1.11 to FR-1.14). From here they can:
     - create a staff account and assign its departments
     - deactivate or reactivate a staff account
     - set a new password for a staff account
   The backend repeats every check, so hiding this page is
   only a convenience, not the protection.
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});
  const { esc, fmtDate } = CQ.ui;

  const deptNames = (codes) => codes.map((c) => CQ.config.departments[c].name).join(', ');

  function passwordField(id, label) {
    return '<div class="field"><label for="' + id + '">' + label + '</label>' +
      '<div class="input-row"><input id="' + id + '" type="password" autocomplete="new-password" aria-describedby="' + id + '-msg" />' +
      '<button type="button" class="show-btn" data-show="' + id + '" aria-pressed="false">Show</button></div>' +
      '<p class="msg" id="' + id + '-msg" role="status"></p></div>';
  }

  function wireShowButtons(root) {
    root.querySelectorAll('[data-show]').forEach((b) =>
      b.addEventListener('click', () => {
        const input = document.getElementById(b.dataset.show);
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        b.textContent = show ? 'Hide' : 'Show';
        b.setAttribute('aria-pressed', show);
      }));
  }

  function setMsg(id, text) {
    const msg = document.getElementById(id + '-msg');
    if (!msg) return;
    msg.textContent = text || '';
    msg.className = 'msg' + (text ? ' msg-error' : '');
    const input = document.getElementById(id);
    if (input && input.setAttribute) {
      if (text) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
  }

  // Small dialog that asks for a new password. Resolves to the password, or null.
  function askPassword(member) {
    return new Promise((resolve) => {
      const dlg = document.createElement('dialog');
      dlg.className = 'modal';
      dlg.setAttribute('aria-labelledby', 'rp-title');
      dlg.innerHTML =
        '<form method="dialog" id="rp-form" novalidate>' +
        '<h2 id="rp-title">New password for ' + esc(member.name) + '</h2>' +
        '<p>Give this password to ' + esc(member.name) + ' in person. They will be signed out on every device.</p>' +
        passwordField('rp-pass', 'New password') +
        '<div class="modal-actions">' +
        '<button type="button" class="btn btn-quiet" id="rp-cancel">Go back</button>' +
        '<button type="submit" class="btn btn-primary">Set password</button></div></form>';
      document.body.appendChild(dlg);
      wireShowButtons(dlg);
      let result = null;
      dlg.querySelector('#rp-cancel').addEventListener('click', () => dlg.close());
      dlg.querySelector('#rp-form').addEventListener('submit', (e) => {
        const pw = dlg.querySelector('#rp-pass').value;
        const problem = CQ.auth.validate.password(pw, member.username);
        if (problem) {
          e.preventDefault();
          setMsg('rp-pass', problem);
          return;
        }
        result = pw;
      });
      dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
      dlg.showModal();
      dlg.querySelector('#rp-pass').focus();
    });
  }

  CQ.router.register('/manage-staff', {
    title: 'Manage staff',
    access: 'staff',
    render(view, params, session) {
      if (!session.canManageStaff) {
        CQ.ui.toast('Only a supervisor can manage staff accounts.', 'error');
        CQ.router.replace('/home');
        return;
      }

      const deptBoxes = Object.keys(CQ.config.departments);

      view.innerHTML =
        '<section class="page-head"><h1>Manage staff</h1>' +
        '<p class="lead">Create staff accounts and choose which departments each person can serve. ' +
        'Accounts are never deleted, so their past work stays in the records.</p></section>' +

        '<section class="form-card manage-form" aria-labelledby="new-h"><h2 id="new-h">New staff account</h2>' +
        '<p class="notice notice-ok" id="ms-done" role="status" hidden></p>' +
        '<form id="ms-form" novalidate>' +
        '<div class="field"><label for="ms-name">Full name</label>' +
        '<input id="ms-name" type="text" autocomplete="off" aria-describedby="ms-name-msg" />' +
        '<p class="msg" id="ms-name-msg" role="status"></p></div>' +
        '<div class="field"><label for="ms-user">Username</label>' +
        '<p class="hint">4 to 20 characters. Letters, numbers, dots and underscores, for example ali.staff.</p>' +
        '<input id="ms-user" type="text" autocomplete="off" aria-describedby="ms-user-msg" />' +
        '<p class="msg" id="ms-user-msg" role="status"></p></div>' +
        passwordField('ms-pass', 'First password') +
        '<fieldset class="field dept-checks" aria-describedby="ms-depts-msg"><legend>Departments</legend>' +
        deptBoxes.map((c) =>
          '<label class="check"><input type="checkbox" name="dept" value="' + c + '" /> ' +
          esc(CQ.config.departments[c].name) + '</label>').join('') +
        '<p class="msg" id="ms-depts-msg" role="status"></p></fieldset>' +
        '<button type="submit" class="btn btn-primary" id="ms-submit">Create staff account</button>' +
        '</form></section>' +

        '<section aria-labelledby="list-h"><h2 id="list-h">Staff accounts</h2>' +
        '<div class="table-wrap"><table class="table"><thead><tr>' +
        '<th scope="col">Name</th><th scope="col">Username</th><th scope="col">Departments</th>' +
        '<th scope="col">Status</th><th scope="col">Actions</th></tr></thead>' +
        '<tbody id="ms-rows"><tr><td colspan="5" class="table-empty">Loading...</td></tr></tbody></table></div></section>';

      const $ = (id) => document.getElementById(id);
      wireShowButtons(view);
      let staff = [];

      /* ----- list ----- */
      function drawRows() {
        $('ms-rows').innerHTML = staff.map((m) => {
          let actions;
          if (m.supervisor) actions = '<span class="muted">Supervisor</span>';
          else actions =
            '<div class="row-actions">' +
            '<button type="button" class="btn btn-quiet btn-small" data-act="reset-password" data-id="' + esc(m.accountId) + '">New password</button>' +
            (m.active
              ? '<button type="button" class="btn btn-danger btn-small" data-act="deactivate" data-id="' + esc(m.accountId) + '">Deactivate</button>'
              : '<button type="button" class="btn btn-quiet btn-small" data-act="activate" data-id="' + esc(m.accountId) + '">Reactivate</button>') +
            '</div>';
          return '<tr' + (m.active ? '' : ' class="row-off"') + '>' +
            '<th scope="row">' + esc(m.name) + '<br><small>Added ' + esc(fmtDate(m.createdAt)) + '</small></th>' +
            '<td>' + esc(m.username) + '</td><td>' + esc(deptNames(m.departments)) + '</td>' +
            '<td><span class="state ' + (m.active ? 'state-on' : 'state-off') + '">' + (m.active ? 'Active' : 'Deactivated') + '</span></td>' +
            '<td>' + actions + '</td></tr>';
        }).join('') || '<tr><td colspan="5" class="table-empty">No staff accounts yet.</td></tr>';
      }

      async function load() {
        const res = await CQ.api.get('/api/manage/staff');
        if (!res.ok) {
          $('ms-rows').innerHTML = '<tr><td colspan="5" class="table-empty">' + esc(res.error) + '</td></tr>';
          return;
        }
        staff = res.staff;
        drawRows();
      }

      $('ms-rows').addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        const member = staff.find((m) => m.accountId === btn.dataset.id);
        const act = btn.dataset.act;
        let body = {};

        if (act === 'deactivate') {
          const ok = await CQ.ui.confirm({
            title: 'Deactivate ' + member.name + '?',
            message: member.name + ' will be signed out and will not be able to sign in. Their past work stays in the records, and you can reactivate the account later.',
            confirmText: 'Deactivate', cancelText: 'Go back', tone: 'danger'
          });
          if (!ok) return;
        } else if (act === 'reset-password') {
          const pw = await askPassword(member);
          if (!pw) return;
          body = { password: pw };
        }

        btn.disabled = true;
        const res = await CQ.api.post('/api/manage/staff/' + encodeURIComponent(member.accountId) + '/' + act, body);
        if (!res.ok) {
          btn.disabled = false;
          CQ.ui.toast(res.error, 'error');
          return;
        }
        CQ.ui.toast({
          'deactivate': member.name + ' has been deactivated.',
          'activate': member.name + ' can sign in again.',
          'reset-password': 'New password set for ' + member.name + '.'
        }[act], 'ok');
        load();
      });

      /* ----- create ----- */
      $('ms-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        $('ms-done').hidden = true;
        const form = {
          fullName: $('ms-name').value,
          username: $('ms-user').value.trim(),
          password: $('ms-pass').value,
          departments: Array.from(view.querySelectorAll('input[name=dept]:checked')).map((b) => b.value)
        };
        const v = CQ.auth.validate;
        const errors = {
          fullName: v.fullName(form.fullName),
          username: v.username(form.username),
          password: v.password(form.password, form.username),
          departments: form.departments.length ? '' : 'Choose at least one department.'
        };
        let res = { ok: true };
        if (!Object.values(errors).some(Boolean)) {
          $('ms-submit').disabled = true;
          res = await CQ.api.post('/api/manage/staff', form);
          $('ms-submit').disabled = false;
          if (!res.ok && res.errors) Object.assign(errors, res.errors);
          else if (!res.ok) { CQ.ui.toast(res.error, 'error'); return; }
        }
        setMsg('ms-name', errors.fullName);
        setMsg('ms-user', errors.username);
        setMsg('ms-pass', errors.password);
        setMsg('ms-depts', errors.departments);
        const firstBad = ['ms-name', 'ms-user', 'ms-pass'].find((id) => $(id).getAttribute('aria-invalid'));
        if (firstBad) { $(firstBad).focus(); return; }
        if (errors.departments) { view.querySelector('input[name=dept]').focus(); return; }
        if (!res.ok) return;

        $('ms-form').reset();
        $('ms-done').textContent = 'Account created for ' + res.staff.name + '. They can now sign in as "' +
          res.staff.username + '" with the password you chose.';
        $('ms-done').hidden = false;
        load();
      });

      load();
    }
  });
})();
