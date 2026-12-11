/* ==========================================================
   router.js  -  tiny hash router (#/home, #/staff ...)
   The header and footer live OUTSIDE the view container, so the
   main buttons never disappear when you move between pages.

   access levels:
     public  - anyone
     guest   - only people who are signed out (the sign-in page)
     user    - any signed-in person
     student - students only
     staff   - staff only
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});

  const routes = {};
  let cleanup = null;
  let renderToken = 0;

  function register(path, def) { routes[path] = def; }

  function parse() {
    const raw = (location.hash || '').replace(/^#/, '');
    const [path, query] = raw.split('?');
    const params = {};
    if (query) {
      query.split('&').forEach((pair) => {
        const [k, v] = pair.split('=');
        if (k) params[decodeURIComponent(k)] = decodeURIComponent(v || '');
      });
    }
    return { path: path || '', params };
  }

  function go(path) {
    if (location.hash === '#' + path) resolve();
    else location.hash = '#' + path;
  }

  function replace(path) {
    history.replaceState(null, '', '#' + path);
    resolve();
  }

  async function resolve() {
    const { path, params } = parse();
    const session = CQ.auth.session();

    if (!path || path === '/') {
      return replace(session ? '/home' : '/auth');
    }

    const route = routes[path] || routes['/404'];
    const access = route.access || 'public';

    if (access === 'guest' && session) return replace('/home');
    if (access !== 'public' && access !== 'guest') {
      if (!session) {
        CQ.store.writeSession('cq_next', path);
        CQ.ui.toast('Please sign in to continue.', 'info');
        return replace('/auth');
      }
      if (access === 'student' && session.role !== 'student') {
        CQ.ui.toast('That page is for students. Staff can use the staff panel.', 'info');
        return replace('/home');
      }
      if (access === 'staff' && session.role !== 'staff') {
        CQ.ui.toast('That page is for staff only.', 'error');
        return replace('/home');
      }
    }

    if (typeof cleanup === 'function') { try { cleanup(); } catch (e) { /* ignore */ } }
    cleanup = null;

    const view = document.getElementById('view');
    CQ.ui.serviceUp(true);
    view.innerHTML = '';
    view.classList.remove('view-enter');
    void view.offsetWidth; // restart the short fade
    view.classList.add('view-enter');

    const myToken = ++renderToken;
    document.title = (route.title ? route.title + ' | ' : '') + CQ.config.appName;
    const result = await route.render(view, params, session);
    if (myToken !== renderToken) {
      if (typeof result === 'function') result();
    } else {
      cleanup = typeof result === 'function' ? result : null;
    }

    window.scrollTo(0, 0);
    const h1 = view.querySelector('h1');
    if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
    window.dispatchEvent(new CustomEvent('cq:route', { detail: { path } }));
  }

  function start() {
    window.addEventListener('hashchange', resolve);
    window.addEventListener('cq:session', () => {
      const { path } = parse();
      // After sign-in or sign-out, re-check where this person is allowed to be.
      if (!CQ.auth.session()) replace('/auth');
      else if (path === '/auth' || !path) {
        const next = CQ.store.readSession('cq_next', null);
        CQ.store.removeSession('cq_next');
        replace(next || '/home');
      }
    });
    resolve();
  }

  CQ.router = { register, go, replace, start, parse };
})();
