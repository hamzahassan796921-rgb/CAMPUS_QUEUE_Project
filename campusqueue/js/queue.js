/* ==========================================================
   queue.js  -  queue operations, sent to the C# backend
   The C# backend forwards each one to the Python queue server
   over TCP (SRS Table 3.13):

     getToken     -> POST /api/tokens              -> GET_TOKEN|dept|studentId
     getMyTokens  -> GET  /api/tokens/mine         -> GET_STATUS|dept|studentId
     cancel       -> POST /api/tokens/{uid}/cancel -> CANCEL|tokenUid|studentId
     getAllStatus -> GET  /api/queues              -> GET_STATUS / GET_QUEUE
     getStatus    -> GET  /api/staff/{dept}/queue  -> GET_QUEUE|dept
     callNext     -> POST /api/staff/{dept}/call-next -> CALL_NEXT|dept
     recall       -> POST /api/staff/{dept}/recall    -> RECALL|tokenUid
     complete     -> POST /api/staff/{dept}/complete  -> COMPLETE|tokenUid
     skip         -> POST /api/staff/{dept}/skip      -> SKIP|tokenUid
     lookup       -> GET  /api/staff/lookup?q=F-004   -> FIND|F-004

   The browser keeps NO copy of the queue (SRS NFR-3).
   Read functions throw a QueueUnavailable error when the
   service is down, so the live refresh can show a clear
   "service unavailable" message (NFR-8, BR-5).
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});

  class QueueUnavailable extends Error {
    constructor(res) {
      super(res.error);
      this.unavailable = !!res.unavailable;
      this.code = res.code;
    }
  }

  const ms = (iso) => (iso ? new Date(iso).getTime() : null);

  // Server token -> the shape the pages use
  function normalize(t) {
    if (!t) return null;
    return {
      uid: t.tokenUid,
      id: t.displayNumber,
      dept: t.departmentCode,
      student: t.studentAccountId,
      studentName: t.studentName || t.studentAccountId,
      registrationNo: t.registrationNo || '',
      status: t.status,
      issuedAt: ms(t.issuedAt),
      calledAt: ms(t.firstCalledAt),
      completedAt: ms(t.completedAt),
      counter: t.counterId,
      recalls: t.recalls || 0,
      lastRecallAt: ms(t.lastRecallAt),
      position: t.position,
      ahead: t.ahead || 0,
      estMinutes: t.estimateMin || 0,
      avgServiceMin: t.avgServiceMin,
      nowServing: t.nowServing
    };
  }

  function summary(s) {
    return {
      dept: s.dept,
      nowServing: s.nowServing ? { id: s.nowServing } : null,
      waitingCount: s.waitingCount,
      avgServiceMin: s.avgServiceMin,
      newTokenAhead: s.newTokenAhead,
      newTokenEstMin: s.newTokenEstMin,
      issuedToday: s.issuedToday,
      completedToday: s.completedToday,
      skippedToday: s.skippedToday,
      cancelledToday: s.cancelledToday
    };
  }

  /* ---------- fair-call timers (SRS BR-9) ----------
     The backend sends its rules and its clock with every status, so the
     staff panel and the student page count down to the same moment, even
     when a phone's clock is a little wrong. The backend repeats the check. */
  let rules = { recallAfterSeconds: 60, skipAfterRecallSeconds: 120, maxRecalls: 3 };
  let clockOffset = 0;                    // server time minus this device's time, in ms
  function takeRules(r) {
    if (!r) return;
    rules = r;
    if (r.serverTime) clockOffset = Date.parse(r.serverTime) - Date.now();
  }
  const serverNow = () => Date.now() + clockOffset;

  // Timer state of a CALLED token right now
  function callTimers(t) {
    const now = serverNow();
    const recalls = t.recalls || 0;
    const base = recalls ? (t.lastRecallAt || t.calledAt) : t.calledAt;
    const recallAt = recalls >= rules.maxRecalls ? null : base + rules.recallAfterSeconds * 1000;
    // Without a recall the earliest skip is one recall gap plus the skip gap away
    const skipAt = recalls
      ? (t.lastRecallAt || t.calledAt) + rules.skipAfterRecallSeconds * 1000
      : t.calledAt + (rules.recallAfterSeconds + rules.skipAfterRecallSeconds) * 1000;
    return {
      sinceCall: Math.max(0, now - t.calledAt),
      sinceRecall: recalls && t.lastRecallAt ? Math.max(0, now - t.lastRecallAt) : null,
      recalls, maxRecalls: rules.maxRecalls,
      recallIn: recallAt === null ? null : Math.max(0, recallAt - now),
      canRecall: recallAt !== null && now >= recallAt,
      skipIn: Math.max(0, skipAt - now),
      canSkip: recalls > 0 && now >= skipAt
    };
  }

  // 83000 -> "1:23"
  function clock(msLeft) {
    const s = Math.max(0, Math.ceil(msLeft / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  const must = (res) => { if (!res.ok) throw new QueueUnavailable(res); return res; };
  const action = (res) => (res.ok ? { ok: true, token: normalize(res.token) } : res);

  /* ---------- everyone signed in ---------- */
  async function getAllStatus() {
    const res = must(await CQ.api.get('/api/queues'));
    const out = {};
    Object.keys(res.departments).forEach((code) => { out[code] = summary(res.departments[code]); });
    return out;
  }

  /* ---------- students ---------- */
  async function getToken(dept) {
    return action(await CQ.api.post('/api/tokens', { dept }));
  }

  // All of the student's tokens of this run (at most one per department), newest first
  async function getMyTokens() {
    const res = must(await CQ.api.get('/api/tokens/mine'));
    takeRules(res.rules);
    return res.tokens.map(normalize).sort((a, b) => b.issuedAt - a.issuedAt);
  }

  async function cancel(uid) {
    return action(await CQ.api.post('/api/tokens/' + encodeURIComponent(uid) + '/cancel'));
  }

  /* ---------- staff ---------- */
  async function getStatus(dept) {
    const res = must(await CQ.api.get('/api/staff/' + dept + '/queue'));
    takeRules(res.rules);
    const out = summary(res);
    out.nowServing = normalize(res.current);
    out.waiting = res.waiting.map((w) => ({
      uid: w.tokenUid, id: w.displayNumber, student: w.studentAccountId,
      studentName: w.studentName || w.studentAccountId, registrationNo: w.registrationNo || '',
      issuedAt: ms(w.issuedAt), position: w.position
    }));
    return out;
  }

  const staffAction = (dept, name) => async () => action(await CQ.api.post('/api/staff/' + dept + '/' + name));
  const callNext = (dept) => staffAction(dept, 'call-next')();
  const recall = (dept) => staffAction(dept, 'recall')();
  const complete = (dept) => staffAction(dept, 'complete')();
  const skip = (dept) => staffAction(dept, 'skip')();

  async function lookup(text) {
    const q = (text || '').trim().toUpperCase();
    if (!/^[AEF]-\d{1,4}$/.test(q)) return { ok: false, error: 'Enter a token like F-001, A-012 or E-003.' };
    const [letter, num] = q.split('-');
    return action(await CQ.api.get('/api/staff/lookup?q=' + encodeURIComponent(letter + '-' + num.padStart(3, '0'))));
  }

  // Statistics made by analysis/analyze.py and ranked by the C# merge sort
  async function reports() {
    return must(await CQ.api.get('/api/reports'));
  }

  CQ.queue = {
    getAllStatus, getToken, getMyTokens, cancel,
    getStatus, callNext, recall, complete, skip, lookup, reports, QueueUnavailable,
    callTimers, clock, serverNow, rules: () => rules
  };
})();
