// Coordina la sincronización con Google (Calendar, Gmail y copia en Drive).

import { state, update } from './store.js';
import { hasValidToken, isConfigured, isConnected, AuthError, signIn } from './google.js';
import { syncCalendar, fetchOtherEvents } from './gcal.js';
import { fetchMail, LabelMissingError } from './gmail.js';
import { backupToDrive, backupPayload, readDriveBackup } from './drive.js';
import { replaceState } from './store.js';
import { confirmBox, toast } from './ui.js';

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
    // App vacía (instalada de nuevo): antes de nada, ofrecer recuperar la copia de Drive
    if (isEmptyLocal()) {
      await offerRestore();
    }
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
    // Copia en Drive después de cada cambio (si no ha cambiado nada, no se sube)
    const snap = backupHash();
    if (snap !== localStorage.getItem('org_backup_hash') || Date.now() - (state.lastBackup || 0) > 24 * 3600 * 1000) {
      try {
        await backupToDrive();
        localStorage.setItem('org_backup_hash', snap);
      } catch (e) { console.warn('Copia en Drive', e); }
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

function backupHash() {
  const p = backupPayload();
  delete p.savedAt; delete p.lastBackup; delete p.lastSync; delete p.sync;
  const str = JSON.stringify(p);
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return String(h >>> 0);
}

export function isEmptyLocal() {
  return !state.subjects.length && !state.tasks.length && !state.exams.length && !state.deliveries.length &&
    !state.archived.length && !Object.keys(state.gym.attended).length && !state.gym.days.length;
}

function hasData(d) {
  return !!(d && ((d.subjects || []).length || (d.tasks || []).length || (d.exams || []).length ||
    (d.deliveries || []).length || (d.archived || []).length || Object.keys(d.gym?.attended || {}).length));
}

// Devuelve 'restored' o 'skip' (no hay copia o dijiste que no)
async function offerRestore() {
  const b = await readDriveBackup();
  if (!b || !hasData(b.data)) return 'skip';
  const d = b.data;
  const when = new Date(b.modifiedTime).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
  const what = [
    `${(d.subjects || []).length} asignaturas`,
    `${(d.tasks || []).filter((t) => !t.done).length} tareas`,
    `${(d.exams || []).length + (d.deliveries || []).length} exámenes y entregas`,
  ].join(', ');
  if (localStorage.getItem('org_restore_declined') === b.modifiedTime) return 'skip';
  syncStatus.running = false; emit();
  const yes = await confirmBox(`He encontrado una copia en tu Google Drive del ${when} (${what}). ¿La recupero?`, { ok: 'Recuperar' });
  syncStatus.running = true; emit();
  if (!yes) {
    // No se vuelve a preguntar por esta misma copia. Lo que haya en Calendar no se borra.
    localStorage.setItem('org_restore_declined', b.modifiedTime);
    return 'skip';
  }
  d.settings = { ...(d.settings || {}), googleClientId: state.settings.googleClientId, googleEmail: state.settings.googleEmail };
  replaceState(d);
  localStorage.setItem('org_backup_hash', backupHash());
  toast('Datos recuperados de Drive');
  return 'restored';
}
