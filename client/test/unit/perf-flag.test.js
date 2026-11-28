import { test } from 'node:test';
import assert from 'node:assert/strict';
import { perfRequested, shortUA } from '../../src/board/perf-flag.js';

const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };

test('?perf turns the readout on and the session remembers it', () => {
  const s = store();
  assert.equal(perfRequested({ search: '', storage: s }), false);
  assert.equal(perfRequested({ search: '?perf', storage: s }), true);
  assert.equal(perfRequested({ search: '', storage: s }), true, 'a later route without the query');
  assert.equal(perfRequested({ search: '?perf=0', storage: s }), false);
  assert.equal(perfRequested({ search: '', storage: s }), false);
});

test('a missing or broken storage falls back to the query alone', () => {
  assert.equal(perfRequested({ search: '?perf', storage: null }), true);
  assert.equal(perfRequested({ search: '', storage: null }), false);
  const broken = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() {} };
  assert.equal(perfRequested({ search: '?perf', storage: broken }), true);
});

test('shortUA reads phones and desktops', () => {
  assert.equal(shortUA('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'), 'iOS 17.5, Safari 17');
  assert.equal(shortUA('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'), 'Android 14, Chrome 126');
});
