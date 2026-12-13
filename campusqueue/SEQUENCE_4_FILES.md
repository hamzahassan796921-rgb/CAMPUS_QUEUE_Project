# Sequence 4 of 4: student and staff pages, call alerts, final docs

After this upload the project is complete. Sequences 1-3 gave the queue server, the full
backend and the website shell with sign-in.

| File | New / changed | What it does |
| --- | --- | --- |
| `campusqueue/css/components.css` | New | Buttons, cards, forms, tables, token display, timers |
| `campusqueue/js/call-alert.js` | New | Alert with sound on every page when the student's token is called |
| `campusqueue/js/pages/departments.js` | New | Get a token: choose Fee, Admissions or Exam |
| `campusqueue/js/pages/my-token.js` | New | Student's live token, place in line, estimated wait, cancel |
| `campusqueue/js/pages/profile.js` | New | Account details |
| `campusqueue/js/pages/staff.js` | New | Staff counter panel: call next, recall, complete, skip, lookup, fair-call timers |
| `campusqueue/js/pages/stats.js` | New | Statistics page with the analysis charts and merge-sorted rankings |
| `campusqueue/js/pages/manage-staff.js` | New | Supervisor: add staff, reset password, activate / deactivate |
| `campusqueue/README.md` | New | Notes about the website folder |
| `campusqueue/index.html` | Changed | Loads `components.css`, `call-alert.js` and the new pages |
| `campusqueue/js/app.js` | Changed | Starts call alerts after sign-in |
| `README.md` | Changed | Final full project documentation |

## How to test

```powershell
powershell -ExecutionPolicy Bypass -File .\start_all.ps1
```

Open http://localhost:5000 in two browser windows: a student takes a token, a staff member
(see "Demo staff accounts" in README.md) calls it; the student gets the call alert.
Statistics: run `python analysis\generate_sample.py` and `python analysis\analyze.py --sample` first.
