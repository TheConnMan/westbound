// Client-side routing with the History API. The Worker serves index.html for unknown paths.
const ROUTES = [
  { name: 'inbox', re: /^\/$/ },
  { name: 'new', re: /^\/new\/?$/ },
  { name: 'game', re: /^\/games\/([A-Za-z0-9-]+)\/?$/, keys: ['id'] },
  { name: 'join', re: /^\/join\/([A-Za-z0-9_-]+)\/?$/, keys: ['token'] },
];

/** @param {string} path */
export function matchRoute(path) {
  for (const r of ROUTES) {
    const m = r.re.exec(path);
    if (m) return { name: r.name, params: Object.fromEntries((r.keys ?? []).map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
  }
  return { name: 'notfound', params: {} };
}

/** @param {(route: {name: string, params: Record<string,string>, path: string}) => void} onRoute */
export function createRouter(onRoute, win = window) {
  const run = () => onRoute({ ...matchRoute(win.location.pathname), path: win.location.pathname });
  win.addEventListener('popstate', run);
  win.document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!a || a.target || a.origin !== win.location.origin || a.hasAttribute('download')) return;
    e.preventDefault();
    navigate(a.pathname);
  });
  function navigate(path, { replace = false } = {}) {
    if (path !== win.location.pathname) win.history[replace ? 'replaceState' : 'pushState']({}, '', path);
    run();
  }
  return { navigate, start: run };
}
