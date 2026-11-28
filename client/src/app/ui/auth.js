import { h } from './dom.js';

/**
 * Sign in or register form. Resolves through onDone(user).
 * @param {{ api: import('../ports.js').Api, onDone: (u: any) => void, heading?: string, lede?: string, submitLabel?: (mode: string) => string }} o
 */
export function authForm({ api, onDone, heading = 'Westbound', lede = 'A railroad game for friends, one turn at a time.' }) {
  let mode = 'login', busy = false;
  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  const username = h('input', { class: 'input', name: 'username', autocomplete: 'username', autocapitalize: 'none', autocorrect: 'off', spellcheck: false, required: true, minLength: 3, maxLength: 24 });
  const display = h('input', { class: 'input', name: 'displayName', autocomplete: 'nickname', maxLength: 40 });
  const password = h('input', { class: 'input', name: 'password', type: 'password', required: true, minLength: 1 });
  const displayField = h('label', { class: 'field' }, h('span', { text: 'Name shown to others' }), display);
  const passHint = h('p', { class: 'hint', text: 'At least 12 characters.' });
  const submit = h('button', { class: 'btn primary block', type: 'submit' });
  const tabLogin = h('button', { class: 'btn', type: 'button', onClick: () => set('login'), text: 'Sign in' });
  const tabReg = h('button', { class: 'btn', type: 'button', onClick: () => set('register'), text: 'Register' });
  function set(m) {
    mode = m;
    tabLogin.setAttribute('aria-pressed', String(m === 'login'));
    tabReg.setAttribute('aria-pressed', String(m === 'register'));
    displayField.hidden = m === 'login';
    passHint.hidden = m === 'login';
    password.autocomplete = m === 'login' ? 'current-password' : 'new-password';
    submit.textContent = m === 'login' ? 'Sign in' : 'Create account';
    err.hidden = true;
  }
  const form = h('form', { class: 'stack', onSubmit: async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true; submit.disabled = true; err.hidden = true;
    try {
      const uname = username.value.trim().toLowerCase();
      const user = mode === 'login'
        ? await api.login({ username: uname, password: password.value })
        : await api.register({ username: uname, displayName: display.value.trim() || uname, password: password.value });
      onDone(user);
    } catch (ex) {
      err.textContent = ex.message; err.hidden = false;
    } finally { busy = false; submit.disabled = false; }
  } },
    h('div', { class: 'tabs', role: 'group', 'aria-label': 'Sign in or register' }, tabLogin, tabReg),
    h('label', { class: 'field' }, h('span', { text: 'Username' }), username),
    displayField,
    h('label', { class: 'field' }, h('span', { text: 'Password' }), password),
    passHint, err, submit);
  set('login');
  return h('section', { class: 'sheet' }, h('h1', { text: heading }), h('p', { class: 'lede', text: lede }), h('hr', { class: 'rule' }), form);
}
