// Inicio de sesión con Google por redirección (funciona en la app instalada del iPhone)
// y una función para llamar a las APIs de Google.

import { state, update } from './store.js';

export const SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
].join(' ');

const TOKEN_KEY = 'org_google_token';
const PENDING_KEY = 'org_google_pending';

export class AuthError extends Error {}

export function redirectUri() {
  // La dirección exacta de la app, sin "#..." ni "?..."
  return location.origin + location.pathname;
}

export function getToken() {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
    if (t && t.exp - 60_000 > Date.now()) return t.token;
  } catch { /* nada */ }
  return null;
}

export function hasValidToken() {
  return !!getToken();
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export function isConfigured() {
  return !!state.settings.googleClientId.trim();
}

export function isConnected() {
  return !!state.settings.googleEmail;
}

// Lleva a la pantalla de Google. silent = intentar sin preguntar (si ya diste permiso).
export function signIn({ silent = false, then = 'sync', returnTab = '' } = {}) {
  const clientId = state.settings.googleClientId.trim();
  if (!clientId) throw new Error('Falta el Client ID de Google (Ajustes).');
  const nonce = Math.random().toString(36).slice(2);
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ nonce, then, returnTab, silent }));
  localStorage.setItem(PENDING_KEY, JSON.stringify({ nonce, then, returnTab, silent }));
  const p = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: SCOPES,
    include_granted_scopes: 'true',
    state: nonce,
  });
  if (state.settings.googleEmail) p.set('login_hint', state.settings.googleEmail);
  if (silent) p.set('prompt', 'none');
  location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + p.toString();
}

// Se llama al abrir la app: si volvemos de Google, guarda el token.
// Devuelve { then, returnTab } si había algo pendiente, { error } si falló, o null.
export function handleRedirect() {
  if (!location.hash || location.hash.length < 2) return null;
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.has('access_token') && !h.has('error')) return null;
  history.replaceState(null, '', redirectUri());

  let pending = null;
  try {
    pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || localStorage.getItem(PENDING_KEY) || 'null');
  } catch { /* nada */ }
  sessionStorage.removeItem(PENDING_KEY);
  localStorage.removeItem(PENDING_KEY);

  if (h.has('error')) {
    return { error: h.get('error'), silent: pending?.silent, returnTab: pending?.returnTab };
  }
  if (!pending || pending.nonce !== h.get('state')) {
    return { error: 'state_mismatch' };
  }
  const expiresIn = Number(h.get('expires_in') || 3600);
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ token: h.get('access_token'), exp: Date.now() + expiresIn * 1000 }));
  return { then: pending.then, returnTab: pending.returnTab };
}

export async function api(url, opts = {}) {
  const token = getToken();
  if (!token) throw new AuthError('Sesión de Google caducada');
  const headers = { Authorization: `Bearer ${token}`, ...(opts.headers || {}) };
  if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(opts.json);
  }
  let res;
  for (let attempt = 0; attempt < 4; attempt++) {
    res = await fetch(url, { ...opts, headers });
    // Si Google pide ir más despacio, esperamos y reintentamos
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
      continue;
    }
    break;
  }
  if (res.status === 401) {
    clearToken();
    throw new AuthError('Sesión de Google caducada');
  }
  if (res.status === 204) return null;
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Error ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function loadUserEmail() {
  const info = await api('https://openidconnect.googleapis.com/v1/userinfo');
  if (info?.email) update((s) => { s.settings.googleEmail = info.email; }, { dataChanged: false });
  return info?.email;
}

export function disconnect() {
  const token = getToken();
  if (token) {
    fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(token), { method: 'POST' }).catch(() => {});
  }
  clearToken();
  // Se conserva el registro de eventos creados: si vuelves a entrar con la
  // misma cuenta, no se duplican. Si entras con otra cuenta, se reinicia (ver gcal.js).
  update((s) => {
    s.settings.googleEmail = '';
    s.gcache = { events: [], fetchedAt: 0, calendars: [] };
    s.mail = { items: [], seen: s.mail.seen || {}, fetchedAt: 0, labelId: '' };
  }, { dataChanged: false });
}
