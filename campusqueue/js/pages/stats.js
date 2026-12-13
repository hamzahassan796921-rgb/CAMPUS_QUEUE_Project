/* ==========================================================
   pages/stats.js  -  statistics dashboard (staff only)
   Shows the reports made by the Python analysis script
   (analysis/analyze.py: Pandas + NumPy + Matplotlib) and the
   rankings sorted by the C# merge sort in the backend.
   Only aggregate numbers are shown, never student records
   (SRS FR-8.8, FR-8.9).
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});
  const { esc, fmtMinutes } = CQ.ui;

  const hourLong = (h) => (h % 12 || 12) + (h < 12 ? ' am' : ' pm');
  const minutes = (v) => (v === null || v === undefined ? 'No data' : fmtMinutes(v));
  const range = (lo, hi) => (lo === null || lo === undefined ? '' : '<br><small>' + esc(fmtMinutes(lo)) + ' to ' + esc(fmtMinutes(hi)) + '</small>');

  const CHART_TITLES = {
    'avg_wait_by_department.png': ['Average waiting time by department', 'Minutes between taking a token and being called.'],
    'completed_by_department.png': ['Completed tokens by department', 'Workload handled by each department.'],
    'peak_hours.png': ['Peak hours', 'Tokens requested during each hour of the day, including cancelled and skipped ones.'],
    'waiting_time_histogram.png': ['Waiting-time distribution', 'How many completed tokens waited within each 5-minute range.']
  };

  CQ.router.register('/stats', {
    title: 'Statistics',
    access: 'staff',
    render(view) {
      view.innerHTML =
        '<section class="page-head"><h1>Statistics</h1>' +
        '<p class="lead">Reports built from the recorded token history by the Python analysis module. Only completed tokens count as served.</p></section>' +
        '<div id="st-body"></div>' +
        '<section class="definitions" aria-labelledby="def-h"><h2 id="def-h">How these numbers are worked out</h2>' +
        '<dl><div><dt>Waiting time</dt><dd>First call time minus issue time.</dd></div>' +
        '<div><dt>Service time</dt><dd>Completion time minus first call time. Recall does not reset the first call time.</dd></div>' +
        '<div><dt>Tokens served</dt><dd>Tokens marked as completed. Cancelled and skipped tokens are not counted.</dd></div>' +
        '<div><dt>Hourly demand</dt><dd>Every issued token is counted once by the hour it was issued, even if it was later cancelled or skipped.</dd></div>' +
        '<div><dt>Incomplete records</dt><dd>Tokens with a missing or impossible time are left out of the time averages. A missing time is never treated as zero.</dd></div>' +
        '<div><dt>Updating the report</dt><dd>The operator runs <span class="code-line">python analysis/analyze.py</span>. This page shows the latest run.</dd></div></dl></section>';

      const body = document.getElementById('st-body');
      let lastSig = '';

      function draw(r) {
        if (!r.available) {
          return '<section class="empty"><h2>No report has been generated yet</h2>' +
            '<p>Reports are made by the Python analysis script from the token history CSV. On the server computer, run:</p>' +
            '<p><span class="code-line">python analysis/analyze.py</span></p>' +
            '<p>To preview with demo data, run <span class="code-line">python analysis/generate_sample.py</span> and then ' +
            '<span class="code-line">python analysis/analyze.py --sample</span>.</p></section>';
        }
        const c = r.cleaning || {};
        const o = r.overall || {};
        const generated = new Date(r.generatedAt);

        const meta = '<div class="report-meta">' +
          '<span>Generated <strong>' + esc(generated.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })) + '</strong></span>' +
          '<span>Source <strong>' + esc(r.source) + '</strong></span>' +
          '<span>Records read <strong>' + esc(c.rowsRead) + '</strong></span>' +
          '<span>Duplicates removed <strong>' + esc(c.duplicatesRemoved) + '</strong></span>' +
          '<span>Completed but left out of averages <strong>' + esc(c.completedButInvalid) + '</strong></span></div>' +
          (r.isSample ? '<p class="notice notice-info">These charts use <strong>sample data</strong> from analysis/generate_sample.py, not real tokens. Run <span class="code-line">python analysis/analyze.py</span> to report on the real history.</p>' : '');

        const tiles = '<section aria-labelledby="np-h"><h2 id="np-h">All departments (NumPy)</h2><dl class="tiles">' +
          [['Completed tokens used', o.validCompleted],
            ['Mean wait', minutes(o.avgWaitMin)], ['Median wait', minutes(o.medianWaitMin)],
            ['Standard deviation', minutes(o.stdWaitMin)], ['90% of students waited at most', minutes(o.p90WaitMin)],
            ['Longest wait', minutes(o.maxWaitMin)]]
            .map((t) => '<div><dt>' + esc(t[0]) + '</dt><dd>' + esc(t[1] === undefined ? '-' : t[1]) + '</dd></div>').join('') +
          '</dl></section>';

        const table = '<section aria-labelledby="sum-h"><h2 id="sum-h">Department summary (Pandas groupby)</h2>' +
          '<div class="table-wrap"><table class="table"><thead><tr><th scope="col">Department</th>' +
          '<th scope="col">Issued</th><th scope="col">Completed</th><th scope="col">Skipped</th><th scope="col">Cancelled</th>' +
          '<th scope="col">Average wait</th><th scope="col">Average service</th></tr></thead><tbody>' +
          r.departments.map((d) =>
            '<tr><th scope="row"><span class="dot ' + CQ.ui.tone(d.code) + '"></span>' + esc(d.name) + '</th>' +
            '<td>' + d.issued + '</td><td>' + d.completed + '</td><td>' + d.skipped + '</td><td>' + d.cancelled + '</td>' +
            '<td>' + esc(minutes(d.avgWaitMin)) + range(d.minWaitMin, d.maxWaitMin) + '</td>' +
            '<td>' + esc(minutes(d.avgServiceMin)) + range(d.minServiceMin, d.maxServiceMin) + '</td></tr>').join('') +
          '</tbody></table></div></section>';

        const charts = '<div class="chart-grid">' + r.chartLinks.map((ch) => {
          const t = CHART_TITLES[ch.name] || [ch.name, ''];
          const wide = ch.name === 'peak_hours.png' || ch.name === 'waiting_time_histogram.png';
          return '<section class="chart-card' + (wide ? ' chart-wide' : '') + '"><h2>' + esc(t[0]) + '</h2>' +
            '<p class="chart-sub">' + esc(t[1]) + '</p>' +
            '<img class="chart-img" src="' + esc(ch.url) + '" alt="' + esc(t[0]) + ' chart made with Matplotlib" loading="lazy" /></section>';
        }).join('') + '</div>';

        const ranks = '<div class="rank-grid">' +
          '<section aria-labelledby="r1-h"><h2 id="r1-h">Departments by average waiting time</h2><ol class="rank">' +
          (r.rankByWait.length
            ? r.rankByWait.map((d) => '<li><span>' + esc(d.name) + '</span><strong>' + esc(fmtMinutes(d.avgWaitMin)) + '</strong></li>').join('')
            : '<li class="rank-empty">Not enough completed tokens yet.</li>') + '</ol></section>' +
          '<section aria-labelledby="r2-h"><h2 id="r2-h">Busiest hours</h2><ol class="rank">' +
          (r.rankByDemand.length
            ? r.rankByDemand.map((h) => '<li><span>' + hourLong(h.hour) + '</span><strong>' + h.requests + ' tokens</strong></li>').join('')
            : '<li class="rank-empty">No token requests recorded yet.</li>') + '</ol></section></div>' +
          '<p class="fine">Rankings sorted on the server with ' + esc(r.sortedWith) + '.</p>';

        return meta + tiles + table + charts + ranks;
      }

      return CQ.ui.live.start(async () => {
        const r = await CQ.queue.reports();
        const sig = r.available ? r.generatedAt + '|' + r.chartLinks.map((c) => c.url).join() : 'none';
        if (sig === lastSig) return;
        lastSig = sig;
        body.innerHTML = draw(r);
      });
    }
  });
})();
