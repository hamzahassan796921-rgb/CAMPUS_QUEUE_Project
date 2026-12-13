# CampusQueue website (front end)

HTML, CSS and JavaScript pages. They are served by the C# backend, so do **not** open
`index.html` directly or with Live Server: start the backend and open http://localhost:5000.
See `../README.md` for how to run the whole project.

```
index.html              page shell (header, service banner, footer, scripts)
css/                    colours, layout, components
js/config.js            department names and display settings
js/storage.js           tiny browser-side notes (no real data)
js/api.js               every HTTP request to the C# backend
js/ui.js                toast, confirm dialog, LED board, polling + "service unavailable" banner
js/auth.js              sign up / sign in / sign out through the backend
js/queue.js             queue operations through the backend (which forwards them over TCP)
js/router.js            page routing and access rules
js/app.js               header + footer, start-up
js/pages/*.js           one file per page
```
