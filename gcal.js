// Sincronización con Google Calendar.
//
// La app tiene 3 calendarios propios en tu cuenta: "Organizador · Uni",
// "Organizador · Tareas" y "Organizador · Gym". Cada evento que crea lleva
// una etiqueta interna (orgKey). En cada sincronización se compara lo que hay en
// la app con lo que hay en Google y solo se cambia lo necesario. Así no se
// duplican eventos aunque se pierda conexión o reinstales la app.

import { state, update, subjectById, GCOLORS, colorIdOf, EXAM_COLOR, DELIV_PENDING_COLOR, DELIV_DONE_COLOR, GYM_COLOR } from './store.js';
import { api, loadUserEmail, AuthError } from './google.js';
import {
  todayISO, addDays, firstWeekdayOnOrAfter, localDateTime, timeZone, addMinutesHM,
  monthKey, toISO, weekday,
} from './dates.js';
import { gymGoal } from './gym.js';

export const CAL_NAMES = {
  uni: 'Organizador · Uni',
  tasks: 'Organizador · Tareas',
  gym: 'Organizador · Gym',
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
          colorId: colorIdOf(subj.color) || undefined,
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
    const colorId = String(EXAM_COLOR);
    if (ex.time) {
      put(`exam:${ex.id}`, 'uni', {
        summary, description, colorId,
        ...timedFor(ex.date, ex.time, 120),
        reminders: reminders([7 * 1440, 1440]),
      });
    } else {
      // Sin hora: avisos a las 9:00 (7 días antes y el día antes)
      put(`exam:${ex.id}`, 'uni', {
        summary, description, colorId,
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
      colorId: String(done ? DELIV_DONE_COLOR : DELIV_PENDING_COLOR),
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
      ? { summary: 'Gym', ...timedFor(anchor, g.time, 120) }
      : { summary: 'Gym', ...allDay(anchor), transparency: 'transparent' };
    put('gym:plan', 'gym', { ...body, colorId: String(GYM_COLOR), recurrence: [rule], reminders: reminders([]) });
  }
  for (const [date, tag] of Object.entries(g.attended)) {
    put(`gymatt:${date}`, 'gym', {
      summary: `✓ Gym${tag ? ' · ' + tag : ''}`,
      colorId: String(GYM_COLOR),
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
      summary: `🎯 Objetivo gym: ${goal}`,
      colorId: String(GYM_COLOR),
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

const OLD_NAMES = { gym: ['Organizador · Gimnasio'] };

// Busca o crea los 3 calendarios. Devuelve sus ids y cuáles son nuevos.
async function ensureCalendars() {
  const list = await listAll(`${BASE}/users/me/calendarList?maxResults=250`);
  const ids = { ...state.settings.calendars };
  const fresh = new Set();
  for (const [key, name] of Object.entries(CAL_NAMES)) {
    let entry = ids[key] && list.find((c) => c.id === ids[key]);
    if (!entry) entry = list.find((c) => c.summary === name || (OLD_NAMES[key] || []).includes(c.summary));
    if (!entry) {
      const created = await api(`${BASE}/calendars`, { method: 'POST', json: { summary: name, timeZone: timeZone() } });
      entry = { id: created.id, summary: name };
      fresh.add(key);
    }
    if (ids[key] !== entry.id) fresh.add(key);
    ids[key] = entry.id;
    if (entry.summary !== name) {
      await api(`${BASE}/calendars/${encodeURIComponent(entry.id)}`, { method: 'PATCH', json: { summary: name } });
    }
    // El calendario del gimnasio, en verde
    if (key === 'gym' && (entry.backgroundColor || '').toLowerCase() !== GCOLORS[GYM_COLOR].hex) {
      await api(`${BASE}/users/me/calendarList/${encodeURIComponent(entry.id)}?colorRgbFormat=true`, {
        method: 'PATCH', json: { backgroundColor: GCOLORS[GYM_COLOR].hex, foregroundColor: '#ffffff' },
      }).catch((e) => console.warn('color calendario', e));
    }
  }
  update((s) => {
    s.settings.calendars = ids;
    s.gcache.calendars = list
      .filter((c) => !Object.values(ids).includes(c.id))
      .map((c) => ({ id: c.id, name: c.summaryOverride || c.summary, color: c.backgroundColor, primary: !!c.primary }));
  }, { dataChanged: false });
  return { ids, fresh };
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

// ---------- Leer cambios hechos en Google Calendar ----------

function readTime(t) {
  if (!t) return { date: '', time: '', allDay: false };
  if (t.date) return { date: t.date, time: '', allDay: true };
  const d = new Date(t.dateTime);
  return { date: toISO(d), time: hm(d), allDay: false };
}

const RRULE_TO_DAY = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };

// Aplica a la app un evento que cambiaste en Google. s = estado.
function pullEvent(s, key, ev) {
  const [kind, a, b] = key.split(':');
  const st = readTime(ev.start);
  const en = readTime(ev.end);
  if (kind === 'exam') {
    const x = s.exams.find((i) => i.id === a);
    if (!x) return;
    x.date = st.date; x.time = st.time;
    x.description = ev.description || '';
  } else if (kind === 'deliv') {
    const x = s.deliveries.find((i) => i.id === a);
    if (!x) return;
    x.date = st.date; x.time = st.time || '23:59';
    const done = (ev.summary || '').includes('✓');
    if (done) x.status = 'done';
    else if (x.status === 'done') x.status = 'pending';
  } else if (kind === 'task') {
    const x = s.tasks.find((i) => i.id === a);
    if (!x) return;
    if (ev.summary) x.title = ev.summary;
    x.date = st.date; x.time = st.time;
  } else if (kind === 'class') {
    const slot = s.subjects.find((i) => i.id === a)?.schedule?.find((i) => i.id === b);
    if (!slot || st.allDay) return;
    slot.day = weekday(st.date);
    slot.start = st.time;
    slot.end = en.time || slot.end;
    slot.room = ev.location || '';
  } else if (kind === 'gym' && a === 'plan') {
    s.gym.time = st.allDay ? '' : st.time;
    const rule = (ev.recurrence || []).find((r) => r.startsWith('RRULE')) || '';
    const m = rule.match(/BYDAY=([A-Z,]+)/);
    if (m) s.gym.days = m[1].split(',').map((d) => RRULE_TO_DAY[d]).filter(Boolean).sort();
  }
}

// Quita de la app algo que borraste en Google.
function pullDelete(s, key) {
  const [kind, a, b] = key.split(':');
  if (kind === 'exam') s.exams = s.exams.filter((i) => i.id !== a);
  else if (kind === 'deliv') s.deliveries = s.deliveries.filter((i) => i.id !== a);
  else if (kind === 'task') s.tasks = s.tasks.filter((i) => i.id !== a);
  else if (kind === 'class') {
    const subj = s.subjects.find((i) => i.id === a);
    if (subj) subj.schedule = subj.schedule.filter((i) => i.id !== b);
  } else if (kind === 'gym' && a === 'plan') s.gym.days = [];
  else if (kind === 'gymatt') delete s.gym.attended[key.slice('gymatt:'.length)];
}

// ---------- Sincronización en los dos sentidos ----------

export async function syncCalendar() {
  if (!state.settings.googleEmail) await loadUserEmail();
  const { ids, fresh } = await ensureCalendars();

  // 1. Todo lo que hay en Google en los calendarios de la app
  const masters = {};
  const exceptions = [];
  for (const [cal, calId] of Object.entries(ids)) {
    const items = await listAll(
      `${BASE}/calendars/${encodeURIComponent(calId)}/events?maxResults=2500&showDeleted=true` +
      '&fields=nextPageToken,items(id,etag,status,summary,description,location,start,end,recurrence,recurringEventId,originalStartTime,extendedProperties)'
    );
    for (const ev of items) {
      if (ev.recurringEventId) { exceptions.push(ev); continue; }
      if (ev.status === 'cancelled') continue;
      const key = ev.extendedProperties?.private?.orgKey;
      if (!key) continue; // eventos creados a mano: no se tocan
      (masters[key] ||= []).push({ ...ev, cal });
    }
  }

  // 2. Cambios hechos en Google -> a la app
  const recs = state.sync || {};
  const pulled = new Set();
  let deleted = [];
  for (const [key, rec] of Object.entries(recs)) {
    const sv = masters[key]?.find((e) => e.cal === rec.c) || masters[key]?.[0];
    if (!sv) { if (!fresh.has(rec.c)) deleted.push(key); continue; }
    if (rec.e && sv.etag !== rec.e) pulled.add(key);
  }
  // Seguridad: si de golpe "desaparece" mucho, no se borra nada en la app
  if (deleted.length > Math.max(3, Object.keys(recs).length * 0.3)) {
    console.warn('Demasiados borrados en Google; se ignoran', deleted.length);
    deleted = [];
  }

  // Clases cambiadas o anuladas una sola vez
  const masterKeyById = {};
  for (const [key, list] of Object.entries(masters)) for (const ev of list) masterKeyById[ev.id] = key;
  const excByKey = {};
  for (const ev of exceptions) {
    const key = masterKeyById[ev.recurringEventId];
    if (!key || !key.startsWith('class:')) continue;
    const orig = readTime(ev.originalStartTime).date;
    if (!orig) continue;
    const bucket = (excByKey[key] ||= {});
    if (ev.status === 'cancelled') bucket[orig] = { cancelled: true };
    else {
      const st = readTime(ev.start);
      bucket[orig] = { date: st.date, start: st.time, end: readTime(ev.end).time, room: ev.location || '' };
    }
  }

  const before = JSON.stringify([state.exams, state.deliveries, state.tasks, state.subjects, state.gym]);
  update((s) => {
    for (const key of pulled) pullEvent(s, key, masters[key][0]);
    for (const key of deleted) pullDelete(s, key);
    for (const subj of s.subjects) {
      for (const slot of subj.schedule || []) {
        const key = `class:${subj.id}:${slot.id}`;
        if (masters[key]) slot.exceptions = excByKey[key] || {};
      }
    }
    for (const key of deleted) delete s.sync[key];
  }, { dataChanged: false });
  const pulledSomething = before !== JSON.stringify([state.exams, state.deliveries, state.tasks, state.subjects, state.gym]);

  // 3. La app -> Google (solo lo que cambió)
  const desired = buildDesired();
  const newRecs = {};
  const ops = [];
  const evUrl = (cal, id = '') =>
    `${BASE}/calendars/${encodeURIComponent(ids[cal])}/events${id ? '/' + encodeURIComponent(id) : ''}`;
  const meta = (key, hash) => ({ private: { orgKey: key, orgHash: hash } });
  const withMeta = (key, d) => ({ ...d.body, extendedProperties: meta(key, d.hash) });
  const remember = (key, d) => (res) => { newRecs[key] = { e: res?.etag || '', h: d.hash, c: d.cal }; };

  for (const [key, d] of Object.entries(desired)) {
    const ex = masters[key] || [];
    const keep = ex.find((e) => e.cal === d.cal);
    for (const e of ex) if (e !== keep) ops.push(() => api(evUrl(e.cal, e.id), { method: 'DELETE' }).catch(ignore404));
    const rec = recs[key];
    const serverHash = keep?.extendedProperties?.private?.orgHash;
    if (!keep) {
      ops.push(() => api(evUrl(d.cal), { method: 'POST', json: withMeta(key, d) }).then(remember(key, d)));
    } else if (pulled.has(key)) {
      // Ya lo cambiaste en Google: solo se actualiza la marca interna
      if (serverHash === d.hash) newRecs[key] = { e: keep.etag, h: d.hash, c: d.cal };
      else ops.push(() => api(evUrl(d.cal, keep.id), { method: 'PATCH', json: { extendedProperties: meta(key, d.hash) } }).then(remember(key, d)));
    } else if ((rec ? rec.h : serverHash) !== d.hash) {
      ops.push(() => api(evUrl(d.cal, keep.id), { method: 'PUT', json: withMeta(key, d) }).then(remember(key, d)));
    } else {
      newRecs[key] = { e: keep.etag, h: d.hash, c: d.cal };
    }
  }
  // Seguridad: si la app no tiene nada que poner pero Google sí tiene eventos suyos,
  // no se borra nada (evita vaciar Calendar si la app se reinstaló)
  const appEmpty = !Object.keys(desired).filter((k) => !k.startsWith('gymgoal:')).length;
  for (const [key, ex] of Object.entries(masters)) {
    if (desired[key] || appEmpty) continue;
    for (const e of ex) ops.push(() => api(evUrl(e.cal, e.id), { method: 'DELETE' }).catch(ignore404));
  }

  const errors = await runPool(ops);
  // Guarda lo sincronizado (aunque algo fallara, lo que sí se hizo queda apuntado)
  update((s) => {
    for (const [k, r] of Object.entries(s.sync)) if (desired[k] && !newRecs[k]) newRecs[k] = r;
    s.sync = newRecs;
  }, { dataChanged: false });
  if (errors.length) {
    const auth = errors.find((e) => e instanceof AuthError);
    throw auth || errors[0];
  }
  return { changes: ops.length, pulled: pulledSomething };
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
