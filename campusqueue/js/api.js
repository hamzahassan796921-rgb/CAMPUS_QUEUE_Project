/* ==========================================================
   api.js  -  every request to the C# backend goes through here
   The browser only ever talks HTTP to the C# backend. It never
   opens a TCP connection to the Python queue server and never
   reads the JSON or CSV files (SRS 1.10).

   Every call resolves to { ok: true, ...data } or
   { ok: false, code, error, unavailable? }.
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});

  const UNAVAILABLE = 'The queue service is not available right now. Please try again in a moment.';

  async function request(method, url, body) {
    let response;
    try {
      response = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined
      });
    } catch (e) {
      // The C# backend itself cannot be reached
      return { ok: false, code: 'SERVICE_UNAVAILABLE', unavailable: true, error: UNAVAILABLE };
    }

    let data = {};
    try { data = await response.json(); } catch (e) { /* empty or non-JSON body */ }

    if (response.status === 401 && url.indexOf('/api/auth/') !== 0) {
      // Session ended (signed out in another tab, or the backend restarted)
      if (CQ.auth) CQ.auth.expired();
      return { ok: false, code: 'UNAUTHORISED', error: 'Your session has ended. Please sign in again.' };
    }
    if (response.ok) return Object.assign({ ok: true }, data);
    return Object.assign({ ok: false, code: 'ERROR', error: 'Something went wrong. Please try again.' }, data, {
      ok: false,
      unavailable: response.status === 503 || data.code === 'SERVICE_UNAVAILABLE'
    });
  }

  CQ.api = {
    get: (url) => request('GET', url),
    post: (url, body) => request('POST', url, body || {})
  };
})();
