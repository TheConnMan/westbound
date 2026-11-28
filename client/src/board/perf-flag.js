// The ?perf switch (and the short user agent the readout prints). Kept apart from perf.js so a page without it never loads the readout: the callers check
// perfRequested() and only then import('./perf.js'). `?perf` turns it on and is remembered for the browser session
// (the app's client-side navigation drops the query string); `?perf=0` turns it off again.
const KEY = 'wb.perf';

/** @param {{ search?: string, storage?: Storage | null }} [env] */
export function perfRequested({ search = globalThis.location?.search ?? '', storage } = {}) {
  let store = storage;
  if (store === undefined) { try { store = globalThis.sessionStorage; } catch { store = null; } }
  const q = new URLSearchParams(search);
  try {
    if (q.has('perf')) {
      const on = q.get('perf') !== '0';
      if (on) store?.setItem(KEY, '1'); else store?.removeItem(KEY);
      return on;
    }
    return store?.getItem(KEY) === '1';
  } catch { return q.has('perf') && q.get('perf') !== '0'; }
}

/** a short device string from a user agent: "iOS 17.5, Safari 17" */
export function shortUA(ua = '') {
  const os = /iPhone OS (\d+)[_.](\d+)/.exec(ua) ? `iOS ${RegExp.$1}.${RegExp.$2}` : /iPad.*OS (\d+)[_.](\d+)/.exec(ua) ? `iPadOS ${RegExp.$1}.${RegExp.$2}`
    : /Android (\d+)/.exec(ua) ? `Android ${RegExp.$1}` : /Windows NT/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'unknown OS';
  const br = /(Edg|OPR|Firefox|FxiOS|CriOS|SamsungBrowser)\/(\d+)/.exec(ua);
  const name = br ? { Edg: 'Edge', OPR: 'Opera', FxiOS: 'Firefox', CriOS: 'Chrome', SamsungBrowser: 'Samsung Internet' }[br[1]] ?? br[1] : null;
  const browser = name ? `${name} ${br[2]}` : /Chrome\/(\d+)/.exec(ua) ? `Chrome ${RegExp.$1}` : /Version\/(\d+).*Safari/.exec(ua) ? `Safari ${RegExp.$1}` : 'unknown browser';
  return `${os}, ${browser}`;
}
