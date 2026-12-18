// Coordina la sincronización con Google (Calendar, Gmail y copia en Drive).

import { state, update } from './store.js';
import { hasValidToken, isConfigured, isConnected, AuthError, signIn } from './google.js';
import { syncCalendar, fetchOtherEvents } from './gcal.js';
import { fetchMail, LabelMissingError } from './gmail.js';
import { backupToDrive } from './drive.js';

export const syncStatus = {
  running: false,
  error: '',
  mailError: '',
  needsAuth: false,
  pending: localStorage.getItem('org_pending_sync') === '1',
};

const listeners = new Set();
export function onSyncStatus(fn) { listeners.add(fn); }
function emit() { for (const fn of listeners) fn(syncStatus); }

let timer = null;
let again = false;

function setPending(v) {
  syncStatus.pending = v;
  localStorage.setItem('org_pending_sync', v ? '1' : '0');
}

// Llamar cuando cambian datos: sincroniza a los pocos segundos si hay sesión.
export function dataChanged() {
  if (!isConnected()) return;
  setPending(true);
  clearTimeout(timer);
  if (hasValidToken()) timer = setTimeout(() => runSync(), 2500);
  else { syncStatus.needsAuth = true; emit(); }
}

export async function runSync({ mail = true } = {}) {
  if (!isConfigured()) return;
  if (!hasValidToken()) { syncStatus.needsAuth = true; emit(); return; }
  if (syncStatus.running) { again = true; return; }
  syncStatus.running = true;
  syncStatus.error = '';
  syncStatus.needsAuth = false;
  emit();
  try {
    setPending(false);
    await syncCalendar();
    await fetchOtherEvents();
    if (mail) {
      try {
        await fetchMail();
        syncStatus.mailError = '';
      } catch (e) {
        if (e instanceof LabelMissingError) syncStatus.mailError = e.message;
        else throw e;
      }
    }
    if (Date.now() - (state.lastBackup || 0) > 60 * 60 * 1000) {
      await backupToDrive().catch((e) => console.warn('Copia en Drive', e));
    }
    update((s) => { s.lastSync = Date.now(); }, { dataChanged: false });
  } catch (e) {
    console.error(e);
    setPending(true);
    if (e instanceof AuthError) syncStatus.needsAuth = true;
    else syncStatus.error = e.message || String(e);
  } finally {
    syncStatus.running = false;
    emit();
    if (again) { again = false; runSync({ mail: false }); }
  }
}

// Al abrir la app: si la sesión de Google ha caducado, se renueva sola
// (sin preguntarte nada) como mucho una vez cada 20 minutos.
export function autoSyncOnOpen() {
  if (!isConfigured() || !isConnected() || !state.settings.autoSync) return;
  if (hasValidToken()) { runSync(); return; }
  const last = Number(localStorage.getItem('org_last_silent') || 0);
  if (Date.now() - last < 20 * 60 * 1000) { syncStatus.needsAuth = true; emit(); return; }
  localStorage.setItem('org_last_silent', String(Date.now()));
  try { signIn({ silent: true }); } catch { /* nada */ }
}

export function reconnect(returnTab) {
  signIn({ silent: false, returnTab });
}
