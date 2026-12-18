// Estado de la app y guardado en el móvil (IndexedDB).

const DB_NAME = 'organizador';
const STORE = 'kv';
const KEY = 'state';
export const SCHEMA_VERSION = 1;

export const DEFAULT_TAGS = ['Pecho', 'Espalda', 'Pierna', 'Hombro', 'Brazo', 'Full body', 'Cardio'];
export const PALETTE = ['#e5484d', '#f76b15', '#ffc53d', '#46a758', '#12a594', '#0090ff',
  '#3e63dd', '#8e4ec6', '#d6409f', '#8d8d86', '#a18072', '#29a383'];

export function defaultState() {
  return {
    schema: SCHEMA_VERSION,
    settings: {
      googleClientId: '',
      googleEmail: '',
      termStart: '',
      termEnd: '',
      gmailLabel: 'Uni',
      calendars: { uni: '', tasks: '', gym: '' },
      hiddenCalendars: [],
      autoSync: true,
    },
    subjects: [],
    archived: [],
    exams: [],
    deliveries: [],
    tasks: [],
    gym: {
      days: [],
      time: '',
      goals: {}, // { "2026-01": 12 } objetivo manual
      attended: {}, // { "2026-01-05": "Pecho" | "" }
      off: {}, // { "2026-01-10": true }
      tags: DEFAULT_TAGS.slice(),
    },
    mail: { items: [], seen: {}, fetchedAt: 0, labelId: '' },
    gcache: { events: [], fetchedAt: 0, calendars: [] },
    sync: {}, // clave -> { cal, id, hash }
    lastSync: 0,
    lastBackup: 0,
  };
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const r = tx.objectStore(STORE).get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function idbSet(key, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Mezcla lo guardado con los valores por defecto, para que las versiones
// nuevas de la app no fallen con datos antiguos.
export function normalize(saved) {
  const base = defaultState();
  if (!saved || typeof saved !== 'object') return base;
  const out = { ...base, ...saved };
  out.settings = { ...base.settings, ...(saved.settings || {}) };
  out.settings.calendars = { ...base.settings.calendars, ...((saved.settings || {}).calendars || {}) };
  out.gym = { ...base.gym, ...(saved.gym || {}) };
  out.mail = { ...base.mail, ...(saved.mail || {}) };
  out.gcache = { ...base.gcache, ...(saved.gcache || {}) };
  for (const k of ['subjects', 'archived', 'exams', 'deliveries', 'tasks']) {
    if (!Array.isArray(out[k])) out[k] = [];
  }
  out.schema = SCHEMA_VERSION;
  return out;
}

export let state = defaultState();
const listeners = new Set();
let saveTimer = null;

export async function loadState() {
  try {
    const saved = await idbGet(KEY);
    if (saved) state = normalize(saved);
  } catch (e) {
    console.error('No se pudo leer la base de datos', e);
  }
  // Pide al navegador que no borre los datos
  try { await navigator.storage?.persist?.(); } catch { /* nada */ }
  return state;
}

export function replaceState(newState) {
  state = normalize(newState);
  saveNow();
  emit({ data: true });
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(info) {
  for (const fn of listeners) fn(info);
}

// Cambia el estado. dataChanged = true indica que hay que sincronizar con Google.
export function update(fn, { dataChanged = true } = {}) {
  fn(state);
  scheduleSave();
  emit({ data: dataChanged });
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}

export function saveNow() {
  clearTimeout(saveTimer);
  return idbSet(KEY, JSON.parse(JSON.stringify(state))).catch((e) => console.error('Error al guardar', e));
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function subjectById(id) {
  return state.subjects.find((s) => s.id === id) || null;
}

window.addEventListener('pagehide', () => saveNow());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveNow();
});
