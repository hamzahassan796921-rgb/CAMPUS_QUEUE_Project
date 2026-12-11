/* ==========================================================
   storage.js  -  small wrapper around localStorage
   Used only for small browser-side notes (which page to open
   after sign-in, which ticket to animate). All real data is on
   the server: accounts in JSON, token history in CSV.
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});

  // Only small browser-side notes are kept here. Accounts, sessions and
  // the queues live on the server.
  const KEYS = {
    session: 'cq_session'   // changed when someone signs in or out, so other tabs reload
  };

  // If the browser blocks storage, fall back to memory so the page still works.
  const memory = {};
  function backend(kind) {
    try {
      const s = window[kind];
      const probe = '__cq_probe__';
      s.setItem(probe, '1');
      s.removeItem(probe);
      return s;
    } catch (e) {
      return {
        getItem: (k) => (k in memory ? memory[k] : null),
        setItem: (k, v) => { memory[k] = String(v); },
        removeItem: (k) => { delete memory[k]; }
      };
    }
  }

  const local = backend('localStorage');
  const session = backend('sessionStorage');

  function parse(raw, fallback) {
    if (raw === null || raw === undefined) return fallback;
    try { return JSON.parse(raw); } catch (e) { return fallback; }
  }

  CQ.store = {
    KEYS,
    read(key, fallback) { return parse(local.getItem(key), fallback); },
    write(key, value) { local.setItem(key, JSON.stringify(value)); },
    remove(key) { local.removeItem(key); },
    readSession(key, fallback) { return parse(session.getItem(key), fallback); },
    writeSession(key, value) { session.setItem(key, JSON.stringify(value)); },
    removeSession(key) { session.removeItem(key); }
  };
})();
