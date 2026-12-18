// Estado de la app y guardado en el móvil (IndexedDB).

const DB_NAME = 'organizador';
const STORE = 'kv';
const KEY = 'state';
export const SCHEMA_VERSION = 2;

export const DEFAULT_TAGS = ['Pecho', 'Espalda', 'Pierna', 'Hombro', 'Brazo', 'Full body', 'Cardio'];
// Colores de Google Calendar (los únicos que admite para eventos).
// Flamingo está reservado para los exámenes; Grafito para entregas pendientes.
export const GCOLORS = {
  1: { name: 'Lavanda', hex: '#7986cb' },
  2: { name: 'Salvia', hex: '#33b679' },
  3: { name: 'Uva', hex: '#8e24aa' },
  4: { name: 'Flamingo', hex: '#e67c73' },
  5: { name: 'Plátano', hex: '#f6bf26' },
  6: { name: 'Mandarina', hex: '#f4511e' },
  7: { name: 'Pavo real', hex: '#039be5' },
  8: { name: 'Grafito', hex: '#616161' },
  9: { name: 'Arándano', hex: '#3f51b5' },
  10: { name: 'Albahaca', hex: '#0b8043' },
  11: { name: 'Tomate', hex: '#d50000' },
};
export const EXAM_COLOR = 4; // Flamingo
export const DELIV_PENDING_COLOR = 8; // Grafito
export const DELIV_DONE_COLOR = 2; // Salvia
export const GYM_COLOR = 10; // Albahaca (verde)
export const PALETTE = [9, 7, 1, 3, 11, 6, 5, 2, 10, 8].map((id) => GCOLORS[id].hex);

export function colorIdOf(hex) {
  const e = Object.entries(GCOLORS).find(([, c]) => c.hex.toLowerCase() === String(hex).toLowerCase());
  return e ? e[0] : '';
}

// Convierte un color cualquiera al color de Google más parecido (sin Flamingo)
export function nearestPalette(hex) {
  if (PALETTE.includes(hex)) return hex;
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(String(h).slice(i, i + 2), 16) || 0);
  const a = rgb(hex);
  let best = PALETTE[0]; let bd = Infinity;
  for (const p of PALETTE) {
    const b = rgb(p);
    const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

export function defaultState() {
  return {
    schema: SCHEMA_VERSION,
    settings: {
      googleClientId: '',
      googleEmail: '',
      termStart: '',
      termEnd: '',
      gmailLabel: 'Uni',
      calendars: { uni: '', tasks: '' },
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
    mail: { items: [], seen: {}, hidden: {}, fetchedAt: 0, labelId: '' },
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
  // Versiones antiguas: colores al formato de Google y subpartes vacías
  for (const subj of out.subjects) {
    subj.color = nearestPalette(subj.color || PALETTE[0]);
    subj.schedule = subj.schedule || [];
    for (const sl of subj.schedule) sl.exceptions = sl.exceptions || {};
    subj.components = (subj.components || []).map((c) => ({ ...c, subs: c.subs || [] }));
  }
  if (!out.sync || typeof out.sync !== 'object') out.sync = {};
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
