/* ==========================================================
   auth.js  -  sign up, sign in, sign out and the current session
   The real work happens in the C# backend:
     - accounts are stored in data/accounts.json on the server
     - passwords are hashed with ASP.NET Core's PasswordHasher
     - the session is an HttpOnly cookie that sign-out invalidates
   The checks below only give instant feedback while typing; the
   backend repeats every check before saving anything.
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});

  /* ---------- validation (same rules as AccountService.cs) ---------- */
  const COMMON = ['password', 'qwerty', '123456', 'letmein', 'welcome', 'admin123', 'iloveyou', 'abc123', 'passw0rd'];

  const validate = {
    fullName(v) {
      v = (v || '').trim();
      if (!v) return 'Enter your full name.';
      if (v.length < 3 || v.length > 50) return 'Your name must be 3 to 50 characters long.';
      if (!/^[A-Za-z][A-Za-z .'-]*$/.test(v)) return 'Use letters, spaces, dots, hyphens or apostrophes only.';
      return '';
    },
    registrationNo(v) {
      v = (v || '').trim();
      if (!v) return 'Enter your university registration number.';
      if (!/^\d{4}-[A-Za-z]{2,5}-\d{1,4}$/.test(v)) return 'Use the format 2025-DS-157.';
      return '';
    },
    username(v) {
      v = (v || '').trim();
      if (!v) return 'Choose a username.';
      if (v.length < 4 || v.length > 20) return 'Your username must be 4 to 20 characters long.';
      if (!/^[A-Za-z]/.test(v)) return 'Your username must start with a letter.';
      if (!/^[A-Za-z0-9._]+$/.test(v)) return 'Use letters, numbers, dots or underscores only.';
      return '';
    },
    email(v) {
      v = (v || '').trim();
      if (!v) return 'Enter your email address.';
      if (v.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'Enter a valid email address, like name@example.com.';
      return '';
    },
    passwordChecks(pw, username) {
      pw = pw || '';
      const lower = pw.toLowerCase();
      const u = (username || '').trim().toLowerCase();
      return [
        { id: 'len', label: 'At least 8 characters', ok: pw.length >= 8 && pw.length <= 64 },
        { id: 'upper', label: 'One uppercase letter', ok: /[A-Z]/.test(pw) },
        { id: 'lower', label: 'One lowercase letter', ok: /[a-z]/.test(pw) },
        { id: 'num', label: 'One number', ok: /[0-9]/.test(pw) },
        { id: 'sym', label: 'One special character, like ! @ # $', ok: /[^A-Za-z0-9\s]/.test(pw) },
        { id: 'space', label: 'No spaces', ok: pw.length > 0 && !/\s/.test(pw) },
        { id: 'common', label: 'Not a common password or your username', ok: pw.length > 0 && !COMMON.some((c) => lower.includes(c)) && !(u.length >= 3 && lower.includes(u)) }
      ];
    },
    password(pw, username) {
      if (!pw) return 'Create a password.';
      const failed = validate.passwordChecks(pw, username).filter((c) => !c.ok);
      return failed.length ? 'Your password is not strong enough yet. ' + failed[0].label + '.' : '';
    },
    // 0 = empty, 1 = weak, 2 = fair, 3 = good, 4 = strong
    strength(pw, username) {
      if (!pw) return 0;
      const checks = validate.passwordChecks(pw, username);
      const passed = checks.filter((c) => c.ok).length;
      if (passed < checks.length) return passed >= 5 ? 2 : 1;
      return pw.length >= 12 ? 4 : 3;
    }
  };

  /* ---------- session (kept in memory, filled from the backend) ---------- */
  let current = null;

  // Tell other open tabs that the session changed, so they reload it.
  function announce() {
    try { localStorage.setItem(CQ.store.KEYS.session, String(Date.now())); } catch (e) { /* ignore */ }
  }

  function setUser(user) {
    current = user || null;
    window.dispatchEvent(new Event('cq:session'));
  }

  // Ask the backend who is signed in (called once at start-up)
  async function load() {
    const res = await CQ.api.get('/api/auth/me');
    current = res.ok ? res.user || null : null;
    return current;
  }

  async function usernameAvailable(name) {
    const res = await CQ.api.get('/api/auth/username-available?username=' + encodeURIComponent((name || '').trim()));
    return res.ok ? res.available : true;
  }

  async function register(form) {
    const res = await CQ.api.post('/api/auth/register', {
      fullName: form.fullName,
      registrationNo: form.registrationNo,
      username: form.username,
      password: form.password
    });
    if (res.ok) return { ok: true, username: res.username };
    return { ok: false, errors: res.errors || { username: res.error } };
  }

  async function login(form) {
    const id = (form.identifier || '').trim();
    if (!id || !form.password) return { ok: false, error: 'Enter your username and password.' };
    const res = await CQ.api.post('/api/auth/login', {
      username: id, password: form.password, role: form.role, keep: !!form.keep
    });
    if (!res.ok) return { ok: false, error: res.error, code: res.code };
    setUser(res.user);
    announce();
    return { ok: true, role: res.user.role };
  }

  async function logout() {
    await CQ.api.post('/api/auth/logout');
    setUser(null);
    announce();
  }

  // Called by api.js when the backend says the session is no longer valid
  function expired() {
    if (!current) return;
    current = null;
    CQ.ui.toast('Your session has ended. Please sign in again.', 'info');
    window.dispatchEvent(new Event('cq:session'));
  }

  // Another tab signed in or out: reload the session from the backend
  window.addEventListener('storage', async (e) => {
    if (e.key !== CQ.store.KEYS.session) return;
    const before = current && current.accountId;
    await load();
    if ((current && current.accountId) !== before) window.dispatchEvent(new Event('cq:session'));
  });

  CQ.auth = {
    validate, usernameAvailable, register, login, logout, load, expired,
    session: () => current
  };
})();
