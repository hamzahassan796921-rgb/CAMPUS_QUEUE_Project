/* ==========================================================
   call-alert.js  -  tells a student when their token is called
   or recalled, on EVERY student page (not only "My token").

   When the token becomes CALLED, or staff press Recall:
     - a large pop-up stays on screen until the student presses OK
     - a beep plays (Web Audio, no sound file) and repeats every
       20 seconds until the student presses OK
     - the tab title blinks, so another open tab shows it too
     - a system notification appears when the page is in the
       background (only if the student allowed notifications)
     - the phone vibrates, where the phone supports it
   The pop-up also counts down to the moment staff may skip the
   token (SRS BR-9).

   Limits: sound and vibration start only after the student has
   tapped the page once (a browser rule); the pop-up, the title
   and the notification work without that. The browser must be open. A locked phone or a closed
   browser gets nothing, because that needs a push server.
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});
  const { esc } = CQ.ui;

  const ACK_KEY = 'cq_call_ack';          // "tokenUid:recalls" the student has already confirmed
  const REPEAT_MS = 20000;

  let timer = null;
  let dialog = null;                      // { el, token, key, ticker, beeper }
  let baseTitle = document.title;
  let blink = null;
  let audio = null;

  const acked = () => { try { return localStorage.getItem(ACK_KEY) || ''; } catch (e) { return ''; } };
  const keyOf = (t) => t.uid + ':' + t.recalls;

  /* ---------- sound ---------- */
  // Browsers only allow sound after the person has touched the page once, so unlock on the first touch.
  function unlockAudio() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
    } catch (e) { /* no Web Audio */ }
  }
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, unlockAudio, { passive: true }));

  function beep() {
    if (!audio || audio.state !== 'running') return;
    // Three short rising tones, like a counter bell
    [0, 0.28, 0.56].forEach((at, i) => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = 660 + i * 220;
      gain.gain.setValueAtTime(0.0001, audio.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.35, audio.currentTime + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + at + 0.24);
      osc.connect(gain).connect(audio.destination);
      osc.start(audio.currentTime + at);
      osc.stop(audio.currentTime + at + 0.25);
    });
  }

  /* ---------- tab title ---------- */
  function startBlink(text) {
    stopBlink();
    baseTitle = document.title;
    let on = false;
    blink = setInterval(() => {
      on = !on;
      document.title = on ? text : baseTitle;
    }, 1000);
  }
  function stopBlink() {
    if (blink) { clearInterval(blink); blink = null; document.title = baseTitle; }
  }

  /* ---------- system notification ---------- */
  // Asked when the student takes a token (a click), because browsers only ask after a click.
  function askPermission() {
    if (!('Notification' in window) || Notification.permission !== 'default') return;
    try { Notification.requestPermission(); } catch (e) { /* old browser */ }
  }
  function notify(title, body, tag) {
    if (!('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
    try {
      const n = new Notification(title, { body, tag, requireInteraction: true });
      n.onclick = () => { window.focus(); n.close(); };
    } catch (e) { /* some phones only allow notifications from a service worker */ }
  }

  /* ---------- pop-up ---------- */
  function skipLine(t) {
    const tm = CQ.queue.callTimers(t);
    if (tm.canSkip) return 'Staff can now skip your token. Please go to the counter immediately.';
    if (!tm.recalls) return 'If you do not arrive, staff will recall you before your token can be skipped.';
    return 'Your token can be skipped in <strong>' + CQ.queue.clock(tm.skipIn) + '</strong>.';
  }

  function saveAck(key) {
    try { localStorage.setItem(ACK_KEY, key); } catch (e) { /* ignore */ }
  }

  // Removes the pop-up without marking it as seen (the student did not press OK)
  function closeDialog() {
    if (!dialog) return;
    clearInterval(dialog.ticker);
    clearInterval(dialog.beeper);
    const el = dialog.el;
    dialog = null;
    stopBlink();
    if (el.open) el.close();
    el.remove();
  }

  function showAlert(t) {
    const key = keyOf(t);
    if (dialog && dialog.key === key) { dialog.token = t; return; }
    closeDialog();

    const where = t.counter || CQ.config.counterName;
    const dept = CQ.config.departments[t.dept].name;
    const title = t.recalls ? 'Staff are calling you again' : 'It is your turn';
    const tm = CQ.queue.callTimers(t);

    const el = document.createElement('dialog');
    el.className = 'modal call-alert tone-' + CQ.config.departments[t.dept].tone;
    el.setAttribute('aria-labelledby', 'ca-title');
    el.innerHTML =
      '<form method="dialog">' +
      '<p class="call-alert-dept">' + esc(dept) + '</p>' +
      '<h2 id="ca-title">' + esc(title) + '</h2>' +
      '<p class="call-alert-token">' + esc(t.id) + '</p>' +
      '<p>Please go to <strong>' + esc(where) + '</strong> now.' +
      (t.recalls ? ' Recall ' + t.recalls + ' of ' + tm.maxRecalls + '.' : '') + '</p>' +
      '<p class="call-alert-skip" id="ca-skip">' + skipLine(t) + '</p>' +
      '<div class="modal-actions"><button type="submit" class="btn btn-primary" autofocus>OK, I am going</button></div></form>';
    document.body.appendChild(el);
    // Only the student's own OK (or Esc) marks this call as seen. Each pop-up remembers its own key,
    // so a pop-up that is being replaced can never confirm the newer call by mistake.
    el.querySelector('form').addEventListener('submit', () => saveAck(key));
    el.addEventListener('cancel', () => saveAck(key));
    el.addEventListener('close', () => { if (dialog && dialog.el === el) closeDialog(); });
    el.showModal();

    dialog = {
      el, key, token: t,
      ticker: setInterval(() => {
        const line = el.querySelector('#ca-skip');
        if (line && dialog) line.innerHTML = skipLine(dialog.token);
      }, 1000),
      beeper: setInterval(beep, REPEAT_MS)
    };

    beep();
    const touched = !navigator.userActivation || navigator.userActivation.hasBeenActive;
    if (navigator.vibrate && touched) { try { navigator.vibrate([300, 150, 300, 150, 300]); } catch (e) { /* ignore */ } }
    startBlink('\u{1F514} ' + t.id + ': your turn');
    notify(title + ': ' + t.id, 'Please go to ' + where + ' (' + dept + ') now.', key);
  }

  /* ---------- watching ---------- */
  async function check() {
    const session = CQ.auth.session();
    if (!session || session.role !== 'student') { closeDialog(); return; }
    let mine;
    try { mine = await CQ.queue.getMyTokens(); } catch (e) { return; }   // the page shows its own error banner
    const called = mine.find((t) => t.status === 'CALLED');
    if (!called) { closeDialog(); return; }
    if (acked() === keyOf(called)) {             // already confirmed, maybe in another tab
      if (dialog) closeDialog();
      return;
    }
    showAlert(called);
  }

  function start() {
    stop();
    const session = CQ.auth.session();
    if (!session || session.role !== 'student') return;
    check();
    timer = setInterval(check, CQ.config.pollMs);
  }
  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
    closeDialog();
  }

  // The student pressed OK in another tab: close the pop-up here too.
  window.addEventListener('storage', (e) => {
    if (e.key === ACK_KEY && dialog && e.newValue === dialog.key) closeDialog();
  });
  window.addEventListener('cq:session', start);
  // Keep the real page title when the student moves to another page during a blink
  window.addEventListener('cq:route', () => {
    if (blink && document.title.indexOf('\u{1F514}') !== 0) baseTitle = document.title;
  });

  CQ.callAlert = { start, askPermission };
})();
