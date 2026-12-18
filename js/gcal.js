// Sincronización con Google Calendar.
//
// La app tiene 3 calendarios propios en tu cuenta: "Organizador · Uni",
// "Organizador · Tareas" y "Organizador · Gimnasio". Cada evento que crea lleva
// una etiqueta interna (orgKey). En cada sincronización se compara lo que hay en
// la app con lo que hay en Google y solo se cambia lo necesario. Así no se
// duplican eventos aunque se pierda conexión o reinstales la app.

import { state, update, subjectById } from './store.js';
import { api, loadUserEmail, AuthError } from './google.js';
import {
  todayISO, addDays, firstWeekdayOnOrAfter, localDateTime, timeZone, addMinutesHM,
  monthKey, toISO, weekday,
} from './dates.js';
import { gymGoal } from './gym.js';

export const CAL_NAMES = {
  uni: 'Organizador · Uni',
  tasks: 'Organizador · Tareas',
  gym: 'Organizador · Gimnasio',
};

const BASE = 'https://www.googleapis.com/calendar/v3';
const RRULE_DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

// ---------- Construcción de eventos ----------

function hash(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function timed(date, start, end, extra = {}) {
  const tz = timeZone();
  return {
    start: { dateTime: localDateTime(date, start), timeZone: tz },
    end: { dateTime: localDateTime(date, end), timeZone: tz },
    ...extra,
  };
}

// Evento que empieza a una hora y dura "mins" minutos (puede pasar al día siguiente)
function timedFor(date, start, mins, extra = {}) {
  const tz = timeZone();
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = start.split(':').map(Number);
  const e = new Date(y, m - 1, d, hh, mm + mins);
  const endIso = toISO(e);
  const endHm = hm(e);
  return {
    start: { dateTime: localDateTime(date, start), timeZone: tz },
    end: { dateTime: localDateTime(endIso, endHm), timeZone: tz },
    ...extra,
  };
}

function allDay(date, extra = {}) {
  return { start: { date }, end: { date: addDays(date, 1) }, ...extra };
}

function reminders(mins) {
  return { useDefault: false, overrides: mins.map((m) => ({ method: 'popup', minutes: m })) };
}

function untilUTC(iso) {
  return iso.replace(/-/g, '') + 'T235959Z';
}

// Devuelve { clave: { cal: 'uni'|'tasks'|'gym', body } } con todo lo que debería existir en Google.
export function buildDesired(s = state) {
  const out = {};
  const put = (key, cal, body) => { out[key] = { cal, body }; };

  // Clases (repetición semanal durante el cuatrimestre)
  const { termStart, termEnd } = s.settings;
  if (termStart && termEnd && termEnd >= termStart) {
    for (const subj of s.subjects) {
      for (const slot of subj.schedule || []) {
        if (!slot.day || !slot.start || !slot.end) continue;
        const first = firstWeekdayOnOrAfter(termStart, Number(slot.day));
        if (first > termEnd) continue;
        put(`class:${subj.id}:${slot.id}`, 'uni', {
          summary: `Clase · ${subj.name}`,
          location: slot.room || '',
          ...timed(first, slot.start, slot.end > slot.start ? slot.end : addMinutesHM(slot.start, 60)),
          recurrence: [`RRULE:FREQ=WEEKLY;UNTIL=${untilUTC(termEnd)}`],
          reminders: reminders([]),
        });
      }
    }
  }

  // Exámenes: aviso 7 días antes y el día antes
  for (const ex of s.exams) {
    const subj = subjectById(ex.subjectId);
    if (!subj || !ex.date) continue;
    const summary = `Examen · ${subj.name}`;
    const description = ex.description || '';
    if (ex.time) {
      put(`exam:${ex.id}`, 'uni', {
        summary, description,
        ...timedFor(ex.date, ex.time, 120),
        reminders: reminders([7 * 1440, 1440]),
      });
    } else {
      // Sin hora: avisos a las 9:00 (7 días antes y el día antes)
      put(`exam:${ex.id}`, 'uni', {
        summary, description,
        ...allDay(ex.date),
        reminders: reminders([6 * 1440 + 900, 900]),
      });
    }
  }

  // Entregas: aviso el día antes y una hora antes
  for (const d of s.deliveries) {
    const subj = subjectById(d.subjectId);
    if (!subj || !d.date) continue;
    const done = d.status === 'done';
    const time = d.time || '23:59';
    put(`deliv:${d.id}`, 'uni', {
      summary: `Entrega${done ? ' ✓' : ''} · ${subj.name}${d.name ? ' · ' + d.name : ''}`,
      description: [d.group ? `Grupo: ${d.group}` : '', d.link || ''].filter(Boolean).join('\n'),
      ...timedFor(d.date, time, 1),
      reminders: reminders(done ? [] : [1440, 60]),
    });
  }

  // Tareas con fecha y sin hacer. Con hora: aviso a esa hora.
  for (const t of s.tasks) {
    if (t.done || !t.date) continue;
    const subj = t.subjectId ? subjectById(t.subjectId) : null;
    const description = [subj ? `Asignatura: ${subj.name}` : '', t.notes || '', t.link || ''].filter(Boolean).join('\n');
    if (t.time) {
      put(`task:${t.id}`, 'tasks', {
        summary: t.title, description,
        ...timedFor(t.date, t.time, 30),
        reminders: reminders([0]),
      });
    } else {
      put(`task:${t.id}`, 'tasks', {
        summary: t.title, description,
        ...allDay(t.date),
        reminders: reminders([]),
        transparency: 'transparent',
      });
    }
  }

  // Gimnasio: días planificados (sin avisos)
  const g = s.gym;
  if (g.days.length) {
    const days = g.days.slice().sort();
    let anchor = g.planSince || todayISO();
    for (let i = 0; i < 7 && !days.includes(weekday(anchor)); i++) anchor = addDays(anchor, 1);
    const rule = `RRULE:FREQ=WEEKLY;BYDAY=${days.map((d) => RRULE_DAYS[d - 1]).join(',')}`;
    const body = g.time
      ? { summary: 'Gimnasio', ...timedFor(anchor, g.time, 90) }
      : { summary: 'Gimnasio', ...allDay(anchor), transparency: 'transparent' };
    put('gym:plan', 'gym', { ...body, recurrence: [rule], reminders: reminders([]) });
  }
  for (const [date, tag] of Object.entries(g.attended)) {
    put(`gymatt:${date}`, 'gym', {
      summary: `✓ Gimnasio${tag ? ' · ' + tag : ''}`,
      ...allDay(date),
      reminders: reminders([]),
      transparency: 'transparent',
    });
  }
  // Objetivo del mes (lo lee el widget)
  const mk = monthKey(todayISO());
  const goal = gymGoal(s, mk);
  if (goal > 0) {
    put(`gymgoal:${mk}`, 'gym', {
      summary: `🎯 Objetivo gimnasio: ${goal}`,
      ...allDay(`${mk}-01`),
      reminders: reminders([]),
      transparency: 'transparent',
    });
  }

  for (const v of Object.values(out)) v.hash = hash(JSON.stringify(v.body));
  return out;
}

// ---------- Llamadas a Google ----------

async function listAll(url) {
  const items = [];
  let pageToken = '';
  do {
    const sep = url.includes('?') ? '&' : '?';
    const data = await api(url + (pageToken ? `${sep}pageToken=${pageToken}` : ''));
    items.push(...(data.items || []));
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return items;
}

async function ensureCalendars() {
  const list = await listAll(`${BASE}/users/me/calendarList?maxResults=250`);
  const ids = { ...state.settings.calendars };
  for (const [key, name] of Object.entries(CAL_NAMES)) {
    if (ids[key] && list.some((c) => c.id === ids[key])) continue;
    const found = list.find((c) => c.summary === name);
    if (found) { ids[key] = found.id; continue; }
    const created = await api(`${BASE}/calendars`, { method: 'POST', json: { summary: name, timeZone: timeZone() } });
    ids[key] = created.id;
  }
  update((s) => {
    s.settings.calendars = ids;
    s.gcache.calendars = list
      .filter((c) => !Object.values(ids).includes(c.id))
      .map((c) => ({ id: c.id, name: c.summaryOverride || c.summary, color: c.backgroundColor, primary: !!c.primary }));
  }, { dataChanged: false });
  return ids;
}

async function runPool(tasks, n = 4) {
  const errors = [];
  let i = 0;
  async function worker() {
    while (i < tasks.length) {
      const t = tasks[i++];
      try { await t(); } catch (e) { errors.push(e); }
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, worker));
  return errors;
}

export async function syncCalendar() {
  if (!state.settings.googleEmail) await loadUserEmail();
  const ids = await ensureCalendars();
  const desired = buildDesired();

  // Lo que ya existe en Google, por clave
  const existing = {};
  for (const [cal, calId] of Object.entries(ids)) {
    const items = await listAll(
      `${BASE}/calendars/${encodeURIComponent(calId)}/events?maxResults=2500&showDeleted=false` +
      '&fields=nextPageToken,items(id,extendedProperties)'
    );
    for (const ev of items) {
      const p = ev.extendedProperties?.private;
      if (!p?.orgKey) continue; // eventos creados a mano: no se tocan
      (existing[p.orgKey] ||= []).push({ id: ev.id, cal, hash: p.orgHash });
    }
  }

  const ops = [];
  const evUrl = (cal, id = '') =>
    `${BASE}/calendars/${encodeURIComponent(ids[cal])}/events${id ? '/' + encodeURIComponent(id) : ''}`;
  const withMeta = (key, d) => ({ ...d.body, extendedProperties: { private: { orgKey: key, orgHash: d.hash } } });

  for (const [key, d] of Object.entries(desired)) {
    const ex = existing[key] || [];
    const keep = ex.find((e) => e.cal === d.cal);
    for (const e of ex) if (e !== keep) ops.push(() => api(evUrl(e.cal, e.id), { method: 'DELETE' }).catch(ignore404));
    if (!keep) {
      ops.push(() => api(evUrl(d.cal), { method: 'POST', json: withMeta(key, d) }));
    } else if (keep.hash !== d.hash) {
      ops.push(() => api(evUrl(d.cal, keep.id), { method: 'PUT', json: withMeta(key, d) }));
    }
  }
  for (const [key, ex] of Object.entries(existing)) {
    if (desired[key]) continue;
    for (const e of ex) ops.push(() => api(evUrl(e.cal, e.id), { method: 'DELETE' }).catch(ignore404));
  }

  const errors = await runPool(ops);
  if (errors.length) {
    const auth = errors.find((e) => e instanceof AuthError);
    throw auth || errors[0];
  }
  return { changes: ops.length };
}

function ignore404(e) {
  if (e.status === 404 || e.status === 410) return null;
  throw e;
}

// Eventos de tus otros calendarios (para la pantalla "Hoy")
export async function fetchOtherEvents() {
  const from = addDays(todayISO(), -2);
  const to = addDays(todayISO(), 9);
  const hidden = new Set(state.settings.hiddenCalendars);
  const cals = state.gcache.calendars.filter((c) => !hidden.has(c.id));
  const events = [];
  for (const c of cals) {
    const url = `${BASE}/calendars/${encodeURIComponent(c.id)}/events?singleEvents=true&orderBy=startTime` +
      `&timeMin=${encodeURIComponent(new Date(from + 'T00:00:00').toISOString())}` +
      `&timeMax=${encodeURIComponent(new Date(to + 'T00:00:00').toISOString())}&maxResults=250`;
    let items = [];
    try { items = await listAll(url); } catch (e) { if (e.status !== 404) throw e; }
    for (const ev of items) {
      if (ev.status === 'cancelled') continue;
      if (ev.start?.date) {
        events.push({ id: ev.id, cal: c.id, color: c.color, title: ev.summary || '(sin título)', allDay: true,
          start: ev.start.date, end: ev.end?.date || addDays(ev.start.date, 1), location: ev.location || '' });
      } else if (ev.start?.dateTime) {
        const s = new Date(ev.start.dateTime);
        const e = new Date(ev.end?.dateTime || ev.start.dateTime);
        events.push({ id: ev.id, cal: c.id, color: c.color, title: ev.summary || '(sin título)', allDay: false,
          start: toISO(s), time: hm(s), endTime: hm(e), location: ev.location || '' });
      }
    }
  }
  update((s) => { s.gcache.events = events; s.gcache.fetchedAt = Date.now(); }, { dataChanged: false });
}

function hm(d) {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function otherEventsOn(iso) {
  return state.gcache.events.filter((e) => (e.allDay ? e.start <= iso && iso < e.end : e.start === iso));
}
