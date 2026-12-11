# CampusQueue

Web-based queue management system for the university's Fee Section, Admissions Office and
Examination Section.

```
Browser (HTML/CSS/JS)  --HTTP-->  C# ASP.NET Core backend  --TCP (port 5050)-->  Python queue server
```

## Sequence 3 of 4: website shell, sign-in and home

Sequences 1 and 2 built the queue server and the complete backend. This upload adds the
website in `campusqueue/`, which the backend serves at http://localhost:5000.

| File | New / changed | What it does |
| --- | --- | --- |
| `campusqueue/index.html` | New | The single page; loads the CSS and JavaScript files in order |
| `campusqueue/css/base.css` | New | Colours, fonts, basic elements |
| `campusqueue/css/layout.css` | New | Header, footer, page layout, mobile menu |
| `campusqueue/img/uet-logo.svg`, `uet-logo.png` | New | Logo |
| `campusqueue/js/config.js` | New | App name, department names, polling interval |
| `campusqueue/js/storage.js` | New | Small wrapper for `localStorage` / `sessionStorage` |
| `campusqueue/js/api.js` | New | `fetch` calls to the backend, error handling |
| `campusqueue/js/ui.js` | New | Toast messages, HTML escaping, "service unavailable" bar |
| `campusqueue/js/router.js` | New | Hash router (`#/home`, `#/auth`, ...), page access checks |
| `campusqueue/js/auth.js` | New | Sign-in, sign-up, sign-out, session check, form validation |
| `campusqueue/js/queue.js` | New | Polls the backend every 3 seconds for queue status |
| `campusqueue/js/app.js` | New | Header and footer, starts the router |
| `campusqueue/js/pages/auth-page.js` | New | Sign-in and create-account page (student and staff) |
| `campusqueue/js/pages/home.js` | New | Home page after sign-in, live queue summary |
| `campusqueue/js/pages/info-pages.js` | New | About, Help, Contact and "page not found" |
| `backend/Program.cs` | Changed | The website folder is now required: the backend stops with a clear message if `campusqueue/` is missing |

## How to test

```powershell
powershell -ExecutionPolicy Bypass -File .\start_all.ps1
```

Open http://localhost:5000: create a student account, sign in, see the home page and the live
queue numbers, open About / Help / Contact, sign out. Stop the Python server: a red
"Service unavailable" bar appears.

Links to Get a token, My token, Staff panel and Statistics show "page not found" for now;
those pages, `components.css` (buttons, cards, forms) and call alerts come in Sequence 4.

## Still to come

| Sequence | Adds |
| --- | --- |
| 4 | Get a token, my token, profile, staff panel, statistics, manage staff, call alerts, component styles, final documentation |

## Note

The code was written with the help of an AI assistant; each member is responsible for
understanding and explaining the files they upload.
