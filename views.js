// Pantallas de la app.

import { state, update, subjectById, GCOLORS, EXAM_COLOR, DELIV_PENDING_COLOR, DELIV_DONE_COLOR } from './store.js';
import { acts, esc, icon, openSheet, closeSheet, toast, confirmBox, parseGrade, enableSwipe, timeField } from './ui.js';
import {
  todayISO, addDays, weekday, formatLong, formatRelative, formatRelativeDay, formatShort, nowHM,
  monthKey, monthName, addMonths, monthDays, DIAS_CORTOS, DIAS, cap,
} from './dates.js';
import { computeGrades, gradeSummaryText, fmt } from './grades.js';
import { groupTasks, toggleTask, deleteTask, toggleSubtask } from './tasks.js';
import { isPlanned, gymGoal, autoGoal, attendedCount, historyMonths } from './gym.js';
import { otherEventsOn, CAL_NAMES } from './gcal.js';
import { unseenCount, fetchBody, detectDates, gmailLink, subjectForEmail } from './gmail.js';
import { statusButtons, examForm, deliveryForm, taskForm } from './forms.js';
import { syncStatus, runSync, reconnect } from './sync.js';
import { isConfigured, isConnected, hasValidToken, signIn, disconnect, redirectUri } from './google.js';
import { backupPayload, readDriveBackup, backupToDrive } from './drive.js';
import { replaceState } from './store.js';

export const view = {
  tab: 'hoy',
  day: todayISO(),
  uniSeg: 'proximos',
  subject: null,
  taskFilter: '',
  showDone: false,
  gymMonth: monthKey(todayISO()),
};

const subjColor = (id) => subjectById(id)?.color || 'var(--muted)';
const subjName = (id) => subjectById(id)?.name || '';

function block(title, body, extra = '') {
  return `<section class="block">${title ? `<h3>${title}${extra}</h3>` : ''}${body}</section>`;
}

// ====================== Elementos comunes ======================

function taskRow(t, { showDate = true } = {}) {
  const subs = t.subtasks || [];
  const subsDone = subs.filter((s) => s.done).length;
  const meta = [];
  if (showDate && t.date) meta.push(formatRelative(t.date, t.time));
  else if (t.time) meta.push(t.time);
  if (t.subjectId && subjName(t.subjectId)) meta.push(`<span class="dot" style="--c:${subjColor(t.subjectId)}"></span>${esc(subjName(t.subjectId))}`);
  if (subs.length) meta.push(`${subsDone}/${subs.length} pasos`);
  if (t.repeat && t.repeat.type !== 'none') meta.push(icon('repeat', 'tiny'));
  const late = t.date && t.date < todayISO() && !t.done;
  return `<div class="swipe" data-id="${t.id}">
    <div class="swipe-bg"><span>${icon('check')} Hecha</span><span>Borrar ${icon('trash')}</span></div>
    <div class="swipe-inner row task prio-${t.priority || 2} ${t.done ? 'done' : ''}">
      <button type="button" class="check ${t.done ? 'on' : ''}" data-act="task-toggle" data-id="${t.id}" aria-label="Marcar hecha">${icon('check')}</button>
      <div class="row-main" data-act="edit-task" data-id="${t.id}">
        <div class="row-title">${t.priority === 1 ? '<b class="prio">!</b> ' : ''}${esc(t.title)}</div>
        ${meta.length ? `<div class="row-meta ${late ? 'late' : ''}">${meta.join(' · ')}</div>` : ''}
      </div>
    </div></div>`;
}

function itemRow(it, kind, ref = todayISO()) {
  const isEx = kind === 'exam';
  const s = subjectById(it.subjectId);
  const dot = `<span class="dot" style="--c:${s?.color || 'var(--muted)'}"></span> `;
  const title = dot + (isEx ? `Examen · ${esc(s?.name || '')}` : `${esc(s?.name || '')}${it.name ? ' · ' + esc(it.name) : ''}`);
  const late = !isEx && it.status !== 'done' && it.date < ref;
  const when = `${late ? 'Atrasada · ' : ''}${isEx ? '' : 'Entrega · '}${formatRelative(it.date, it.time || (isEx ? '' : '23:59'), ref)}`;
  const color = isEx ? GCOLORS[EXAM_COLOR].hex : GCOLORS[it.status === 'done' ? DELIV_DONE_COLOR : DELIV_PENDING_COLOR].hex;
  return `<div class="row item ${isEx ? 'exam' : 'deliv'} ${!isEx && it.status === 'done' ? 'is-done' : ''}" style="--c:${color}">
    <span class="bar"></span>
    <div class="row-main" data-act="${isEx ? 'edit-exam' : 'edit-delivery'}" data-id="${it.id}">
      <div class="row-title">${title}</div>
      <div class="row-meta ${late ? 'late' : ''}">${when}${isEx && it.description ? ' · ' + esc(it.description) : ''}${it.grade != null ? ` · Nota ${fmt(it.grade)}` : ''}</div>
    </div>
    ${!isEx ? statusButtons(it) : ''}
  </div>`;
}

export function bindCommon(root) {
  enableSwipe(root, {
    right: (id) => toggleTask(id),
    left: (id) => deleteTask(id),
  });
}

acts['task-toggle'] = (el) => toggleTask(el.dataset.id);
acts['sub-toggle'] = (el) => toggleSubtask(el.dataset.task, el.dataset.id);

// ====================== HOY ======================

function classesOn(iso) {
  const { termStart, termEnd } = state.settings;
  const inTerm = (d) => !(termStart && d < termStart) && !(termEnd && d > termEnd);
  const wd = weekday(iso);
  const out = [];
  for (const s of state.subjects) {
    for (const slot of s.schedule || []) {
      const ex = slot.exceptions || {};
      // Clase normal de ese día (si no se cambió en Google Calendar)
      if (Number(slot.day) === wd && inTerm(iso)) {
        const e = ex[iso];
        if (!e) out.push({ kind: 'class', title: s.name, time: slot.start, endTime: slot.end, location: slot.room, color: s.color });
        else if (!e.cancelled && e.date === iso) out.push({ kind: 'class', title: s.name, time: e.start, endTime: e.end, location: e.room ?? slot.room, color: s.color, changed: true });
      }
      // Clases movidas a este día desde otro
      for (const [orig, e] of Object.entries(ex)) {
        if (orig !== iso && !e.cancelled && e.date === iso) {
          out.push({ kind: 'class', title: s.name, time: e.start, endTime: e.end, location: e.room ?? slot.room, color: s.color, changed: true });
        }
      }
    }
  }
  return out;
}

function agendaOn(iso) {
  const classes = classesOn(iso);
  const others = otherEventsOn(iso).map((e) => ({ kind: 'event', title: e.title, time: e.allDay ? '' : e.time,
    endTime: e.allDay ? '' : e.endTime, location: e.location, color: e.color, allDay: e.allDay }));
  return [...classes, ...others].sort((a, b) => (a.time || '').localeCompare(b.time || ''));
}

export function renderHoy() {
  const day = view.day;
  const today = todayISO();
  const isToday = day === today;
  const agenda = agendaOn(day);
  const g = groupTasks(state.tasks, day);
  const dayTasks = isToday ? [...g.overdue, ...g.today] : g.today;
  const end = addDays(day, 7);
  const exams = state.exams.filter((e) => e.date >= day && e.date <= end);
  const delivs = state.deliveries.filter((d) => d.status !== 'done' && d.date <= end && (d.date >= day || isToday));
  const upcoming = [...exams.map((x) => ({ x, k: 'exam' })), ...delivs.map((x) => ({ x, k: 'deliv' }))]
    .sort((a, b) => (a.x.date + (a.x.time || '23:59')).localeCompare(b.x.date + (b.x.time || '23:59')));

  const planned = isPlanned(state, day) && !state.gym.off[day];
  const attended = state.gym.attended[day] !== undefined;
  const mk = monthKey(day);
  const goal = gymGoal(state, mk);
  const done = attendedCount(state, mk);

  // Resumen
  const nClasses = agenda.filter((a) => a.kind === 'class').length;
  const parts = [];
  if (nClasses) parts.push(`${nClasses} ${nClasses === 1 ? 'clase' : 'clases'}`);
  if (dayTasks.length) parts.push(`${dayTasks.length} ${dayTasks.length === 1 ? 'tarea' : 'tareas'}`);
  if (planned) parts.push(attended ? 'gimnasio ✓' : 'gimnasio');
  const summary = parts.join(' · ') || 'Día libre';

  // Siguiente/en curso
  const now = nowHM();
  const nextIdx = isToday ? agenda.findIndex((a) => !a.allDay && a.time && (a.endTime || a.time) > now) : -1;

  let html = `<header class="top">
    <div class="top-row">
      <span class="icon-btn"></span>
      <button type="button" class="icon-btn" data-act="day-prev" aria-label="Día anterior">${icon('left')}</button>
      <div class="top-title" data-act="day-today">
        <h1>${isToday ? 'Hoy' : esc(cap(formatRelativeDay(day)))}</h1>
        <div class="sub">${esc(formatLong(day))}</div>
      </div>
      <button type="button" class="icon-btn" data-act="day-next" aria-label="Día siguiente">${icon('right')}</button>
      <button type="button" class="icon-btn" data-act="tab" data-tab="ajustes" aria-label="Ajustes">${icon('gear')}</button>
    </div>
    <div class="summary">${esc(summary)}</div>
    ${syncBanner()}
  </header><div class="swipe-day">`;

  if (agenda.length) {
    html += block('Clases y eventos', agenda.map((a, i) => `<div class="row agenda ${i === nextIdx ? 'next' : ''}" style="--c:${a.color || 'var(--muted)'}">
      <span class="bar"></span>
      <div class="time">${a.allDay ? 'Todo el día' : esc(a.time)}${a.endTime ? `<small>${esc(a.endTime)}</small>` : ''}</div>
      <div class="row-main"><div class="row-title">${esc(a.title)}${a.changed ? ' <small class="muted">(cambiada)</small>' : ''}</div>
      ${a.location ? `<div class="row-meta">${esc(a.location)}</div>` : ''}</div>
      ${i === nextIdx ? `<span class="badge">${a.time <= now ? 'Ahora' : 'Siguiente'}</span>` : ''}
    </div>`).join(''));
  }

  if (dayTasks.length) {
    html += block('Tareas', dayTasks.map((t) => taskRow(t, { showDate: t.date !== day })).join(''));
  }

  if (upcoming.length) {
    html += block('Entregas y exámenes', upcoming.map(({ x, k }) => itemRow(x, k, day)).join(''));
  }

  if (planned || attended) {
    html += block('Gimnasio', `<div class="gym-today">
      <button type="button" class="big-btn ${attended ? 'on' : ''}" data-act="gym-toggle" data-date="${day}">
        ${icon('check')} ${attended ? 'He ido' : 'Marcar "He ido"'}</button>
      ${attended ? tagChips(day) : ''}
      ${progress(done, goal)}
    </div>`);
  } else if (goal > 0 && isToday) {
    html += `<div class="line-info" data-act="tab" data-tab="gym">${icon('gym')} Gimnasio: ${done} de ${goal} este mes</div>`;
  }

  const unseen = unseenCount();
  if (unseen && isToday) {
    html += `<div class="line-info mail" data-act="tab" data-tab="correo">${icon('mail')} ${unseen} ${unseen === 1 ? 'correo nuevo' : 'correos nuevos'} de la uni ${icon('right', 'tiny')}</div>`;
  }

  if (!agenda.length && !dayTasks.length && !upcoming.length && !planned && !attended) {
    html += `<div class="empty">${icon('sun')}<p>Nada para ${isToday ? 'hoy' : 'este día'}.</p></div>`;
  }
  html += '</div>';
  return html;
}

function progress(done, goal) {
  const pct = goal ? Math.min(100, Math.round((done / goal) * 100)) : 0;
  return `<div class="progress"><div class="progress-label"><span>Este mes</span><b>${done} de ${goal}</b></div>
    <div class="progress-bar"><i style="width:${pct}%"></i></div></div>`;
}

function tagChips(date) {
  const cur = state.gym.attended[date] || '';
  return `<div class="chips">${state.gym.tags.map((t) =>
    `<button type="button" class="chip ${cur === t ? 'on' : ''}" data-act="gym-tag" data-date="${date}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>`;
}

function syncBanner() {
  if (!isConnected()) return '';
  if (syncStatus.running) return `<div class="sync-line">${icon('sync', 'spin')} Sincronizando…</div>`;
  if (syncStatus.needsAuth) return `<button type="button" class="sync-line warn" data-act="reconnect">${icon('sync')} Toca para sincronizar con Google</button>`;
  if (syncStatus.error) return `<button type="button" class="sync-line warn" data-act="sync-now">${icon('alert')} Error al sincronizar. Reintentar</button>`;
  return '';
}

acts['day-prev'] = () => { view.day = addDays(view.day, -1); window.rerender(); };
acts['day-next'] = () => { view.day = addDays(view.day, 1); window.rerender(); };
acts['day-today'] = () => { view.day = todayISO(); window.rerender(); };
acts['reconnect'] = () => reconnect(view.tab);
acts['sync-now'] = () => { if (hasValidToken()) runSync(); else reconnect(view.tab); };

acts['gym-toggle'] = (el) => {
  const date = el.dataset.date;
  update((s) => {
    if (s.gym.attended[date] !== undefined) delete s.gym.attended[date];
    else s.gym.attended[date] = '';
  });
};
acts['gym-tag'] = (el) => {
  const { date, tag } = el.dataset;
  update((s) => { s.gym.attended[date] = s.gym.attended[date] === tag ? '' : tag; });
};

// ====================== UNI ======================

export function renderUni() {
  if (view.subject) {
    const s = subjectById(view.subject);
    if (s) return renderSubject(s);
    view.subject = null;
  }
  const seg = view.uniSeg;
  let html = `<header class="top"><div class="top-row"><h1 class="h-left">Universidad</h1>
    <button type="button" class="icon-btn" data-act="new-subject" aria-label="Nueva asignatura">${icon('plus')}</button></div>
    <div class="seg-tabs">${[['proximos', 'Próximos'], ['asignaturas', 'Asignaturas'], ['archivo', 'Archivo']].map(([k, l]) =>
      `<button type="button" class="${seg === k ? 'on' : ''}" data-act="uni-seg" data-seg="${k}">${l}</button>`).join('')}</div></header>`;

  if (seg === 'proximos') {
    const today = todayISO();
    const items = [
      ...state.exams.filter((e) => e.date >= today).map((x) => ({ x, k: 'exam' })),
      ...state.deliveries.filter((d) => d.date >= today || d.status !== 'done').map((x) => ({ x, k: 'deliv' })),
    ].sort((a, b) => (a.x.date + (a.x.time || '23:59')).localeCompare(b.x.date + (b.x.time || '23:59')));
    if (!state.subjects.length) {
      html += `<div class="empty">${icon('book')}<p>Empieza creando tus asignaturas.</p>
        <button type="button" class="btn primary" data-act="new-subject">Nueva asignatura</button></div>`;
    } else if (!items.length) {
      html += `<div class="empty">${icon('sun')}<p>No hay exámenes ni entregas próximas.</p></div>`;
    } else {
      // Agrupado por semanas para que sea fácil de leer
      let lastLabel = '';
      let body = '';
      for (const { x, k } of items) {
        const n = Math.floor((new Date(x.date) - new Date(today)) / 86400000);
        const label = x.date < today ? 'Atrasadas' : n < 7 ? 'Esta semana' : n < 14 ? 'La semana que viene' : cap(monthName(monthKey(x.date)));
        if (label !== lastLabel) { body += `<h4 class="group">${label}</h4>`; lastLabel = label; }
        body += itemRow(x, k);
      }
      html += `<section class="block">${body}</section>`;
    }
  } else if (seg === 'asignaturas') {
    if (!state.subjects.length) {
      html += `<div class="empty">${icon('book')}<p>No hay asignaturas.</p>
        <button type="button" class="btn primary" data-act="new-subject">Nueva asignatura</button></div>`;
    } else {
      html += `<section class="block">${state.subjects.slice().sort((a, b) => a.name.localeCompare(b.name, 'es')).map((s) => {
        const g = computeGrades(s, state.exams, state.deliveries);
        const next = [...state.exams, ...state.deliveries].filter((i) => i.subjectId === s.id && i.date >= todayISO() && i.status !== 'done')
          .sort((a, b) => a.date.localeCompare(b.date))[0];
        return `<div class="row subj" style="--c:${s.color}" data-act="open-subject" data-id="${s.id}">
          <span class="bar"></span>
          <div class="row-main"><div class="row-title">${esc(s.name)}</div>
          <div class="row-meta">${[s.term, s.professor].filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</div>
          ${next ? `<div class="row-meta">Próximo: ${'status' in next ? 'entrega' : 'examen'} ${formatRelativeDay(next.date)}</div>` : ''}</div>
          ${g.points && g.status !== 'sin-notas' ? `<span class="grade">${fmt(g.points)}</span>` : ''}
          ${icon('right', 'tiny muted')}
        </div>`;
      }).join('')}</section>`;
    }
  } else {
    if (!state.archived.length) html += `<div class="empty">${icon('archive')}<p>Aquí aparecerán las asignaturas archivadas con su nota.</p></div>`;
    else {
      html += `<section class="block">${state.archived.slice().sort((a, b) => (b.archivedAt || 0) - (a.archivedAt || 0)).map((a) => `
        <div class="row arch">
          <div class="row-main"><div class="row-title">${esc(a.name)}</div>
          <div class="row-meta">${[a.term, a.email ? `<a href="mailto:${esc(a.email)}">${esc(a.email)}</a>` : ''].filter(Boolean).join(' · ')}</div></div>
          <span class="grade ${a.grade != null && a.grade < 5 ? 'bad' : ''}">${a.grade != null ? fmt(a.grade) : '–'}</span>
          <button type="button" class="icon-btn" data-act="arch-edit" data-id="${a.id}" aria-label="Editar">${icon('edit')}</button>
        </div>`).join('')}</section>`;
    }
  }
  return html;
}

acts['uni-seg'] = (el) => { view.uniSeg = el.dataset.seg; window.rerender(); };
acts['open-subject'] = (el) => { view.subject = el.dataset.id; window.rerender(); window.scrollTo(0, 0); };
acts['close-subject'] = () => { view.subject = null; window.rerender(); };
window.addEventListener('subject-deleted', () => { view.subject = null; window.rerender(); });

function renderSubject(s) {
  const g = computeGrades(s, state.exams, state.deliveries);
  const exams = state.exams.filter((e) => e.subjectId === s.id).sort((a, b) => a.date.localeCompare(b.date));
  const delivs = state.deliveries.filter((d) => d.subjectId === s.id).sort((a, b) => a.date.localeCompare(b.date));
  const sched = (s.schedule || []).slice().sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
  let html = `<header class="top"><div class="top-row">
    <button type="button" class="icon-btn" data-act="close-subject" aria-label="Volver">${icon('left')}</button>
    <h1 class="h-left subj-h"><span class="dot big" style="--c:${s.color}"></span>${esc(s.name)}</h1>
    <button type="button" class="icon-btn" data-act="edit-subject" data-id="${s.id}" aria-label="Editar">${icon('edit')}</button>
  </div></header>`;

  const info = [
    s.professor ? `${icon('user', 'tiny')} ${esc(s.professor)}` : '',
    s.email ? `${icon('mail', 'tiny')} <a href="mailto:${esc(s.email)}">${esc(s.email)}</a>` : '',
    s.term ? `${icon('book', 'tiny')} ${esc(s.term)}` : '',
  ].filter(Boolean);
  if (info.length) html += `<section class="block info">${info.map((i) => `<div>${i}</div>`).join('')}</section>`;

  if (sched.length) {
    html += block('Horario', sched.map((sl) => `<div class="row compact"><b class="wd">${DIAS[sl.day - 1].slice(0, 3)}</b>
      <span>${esc(sl.start)} – ${esc(sl.end)}</span><span class="muted">${esc(sl.room || '')}</span></div>`).join('') +
      (!state.settings.termStart || !state.settings.termEnd ? `<p class="hint">Pon las fechas del cuatrimestre en Ajustes para que las clases salgan en Google Calendar.</p>` : ''));
  }

  // Nota
  let gradeHtml = `<p class="grade-msg ${g.status}">${esc(gradeSummaryText(g))}</p>`;
  if (g.parts.length) {
    const line = (p, cls = '') => `<div class="part ${cls}">
      <span>${esc(p.name)} <small>${fmt(cls ? p.localWeight : p.weight)} %${p.minGrade != null ? ` · mín. ${fmt(p.minGrade)}` : ''}</small></span>
      <b class="${p.grade != null && p.minGrade != null && p.grade < p.minGrade ? 'bad' : ''}">${p.grade != null ? fmt(p.grade) : '–'}${p.pending && p.grade != null ? '<small>*</small>' : ''}</b>
    </div>`;
    gradeHtml += `<div class="parts">${g.parts.map((p) => line(p) + p.subs.map((sb) => line(sb, 'sub')).join('') +
      (p.subs.length && Math.abs(p.subsSum - 100) > 0.01 ? `<p class="hint warn">Las subpartes de ${esc(p.name)} suman ${fmt(p.subsSum)} %.</p>` : '')).join('')}</div>`;
    if (g.gradedWeight) gradeHtml += `<p class="hint">Puntos conseguidos: <b>${fmt(g.points)}</b> de ${fmt(g.gradedWeight / 10)} evaluados.${g.leaves.some((l) => l.pending && l.grade != null) ? ' * Con notas pendientes.' : ''}</p>`;
    if (!g.weightOk) gradeHtml += `<p class="hint warn">La ponderación suma ${fmt(g.totalWeight)} % (debería ser 100 %).</p>`;
  } else {
    gradeHtml += `<button type="button" class="btn small" data-act="edit-subject" data-id="${s.id}">Añadir ponderación</button>`;
  }
  html += block('Nota', gradeHtml);

  html += block('Exámenes', (exams.map((e) => itemRow(e, 'exam')).join('') || '<p class="hint">Sin exámenes.</p>') +
    `<button type="button" class="btn small" data-act="subj-new-exam" data-id="${s.id}">${icon('plus')} Examen</button>`);
  html += block('Entregas', (delivs.map((d) => itemRow(d, 'deliv')).join('') || '<p class="hint">Sin entregas.</p>') +
    `<button type="button" class="btn small" data-act="subj-new-deliv" data-id="${s.id}">${icon('plus')} Entrega</button>`);

  html += `<button type="button" class="btn block" data-act="archive-subject" data-id="${s.id}">${icon('archive')} Archivar asignatura</button>`;
  return html;
}

acts['subj-new-exam'] = (el) => examForm(null, { subjectId: el.dataset.id });
acts['subj-new-deliv'] = (el) => deliveryForm(null, { subjectId: el.dataset.id });

acts['archive-subject'] = (el) => {
  const s = subjectById(el.dataset.id);
  const g = computeGrades(s, state.exams, state.deliveries);
  const suggested = g.status === 'aprobado' || g.status === 'suspenso' ? g.points : '';
  const sheet = openSheet(`<form class="archive-form">
    <div class="sheet-head"><button type="button" class="link" data-act="close-sheet">Cancelar</button>
    <h2>Archivar</h2><button type="submit" class="link strong">Archivar</button></div>
    <p>Se guardará solo el nombre, la nota final y el correo del profesor/a. Sus exámenes, entregas y clases se borrarán (también de Google Calendar).</p>
    <label class="field"><span>Nota final</span><input name="grade" inputmode="decimal" value="${esc(suggested === '' ? '' : String(suggested).replace('.', ','))}" placeholder="Ej. 7,5" autofocus></label>
  </form>`);
  sheet.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    const grade = parseGrade(e.target.grade.value);
    update((st) => {
      st.archived.push({ id: s.id, name: s.name, grade, email: s.email || '', term: s.term || '', archivedAt: Date.now() });
      st.subjects = st.subjects.filter((x) => x.id !== s.id);
      st.exams = st.exams.filter((x) => x.subjectId !== s.id);
      st.deliveries = st.deliveries.filter((x) => x.subjectId !== s.id);
      st.tasks.forEach((t) => { if (t.subjectId === s.id) t.subjectId = ''; });
    });
    closeSheet();
    view.subject = null;
    view.uniSeg = 'archivo';
    window.rerender();
    toast('Asignatura archivada');
  };
};

acts['arch-edit'] = (el) => {
  const a = state.archived.find((x) => x.id === el.dataset.id);
  const sheet = openSheet(`<form>
    <div class="sheet-head"><button type="button" class="link" data-act="close-sheet">Cancelar</button>
    <h2>${esc(a.name)}</h2><button type="submit" class="link strong">Guardar</button></div>
    <label class="field"><span>Nota final</span><input name="grade" inputmode="decimal" value="${esc(a.grade ?? '')}"></label>
    <label class="field"><span>Correo</span><input name="email" type="email" value="${esc(a.email || '')}"></label>
    <button type="button" class="btn danger block" data-del="1">Borrar del archivo</button>
  </form>`);
  const form = sheet.querySelector('form');
  form.onsubmit = (e) => {
    e.preventDefault();
    update((st) => { const x = st.archived.find((y) => y.id === a.id); x.grade = parseGrade(form.grade.value); x.email = form.email.value.trim(); }, { dataChanged: false });
    closeSheet();
  };
  form.querySelector('[data-del]').onclick = async () => {
    if (!await confirmBox(`¿Borrar "${a.name}" del archivo?`, { ok: 'Borrar', danger: true })) return;
    update((st) => { st.archived = st.archived.filter((y) => y.id !== a.id); }, { dataChanged: false });
    closeSheet();
  };
};

// ====================== TAREAS ======================

export function renderTareas() {
  const f = view.taskFilter;
  let tasks = state.tasks;
  if (f.startsWith('s:')) tasks = tasks.filter((t) => t.subjectId === f.slice(2));
  if (f.startsWith('p:')) tasks = tasks.filter((t) => String(t.priority) === f.slice(2));
  const g = groupTasks(tasks);
  const filters = [['', 'Todas'], ['p:1', 'Alta'], ...state.subjects.map((s) => [`s:${s.id}`, s.name])];
  let html = `<header class="top"><div class="top-row"><h1 class="h-left">Tareas</h1>
    <button type="button" class="icon-btn" data-act="new-task" aria-label="Nueva tarea">${icon('plus')}</button></div>
    <div class="chips scroll">${filters.map(([k, l]) => `<button type="button" class="chip ${f === k ? 'on' : ''}" data-act="task-filter" data-f="${esc(k)}">${esc(l)}</button>`).join('')}</div>
  </header>`;
  const sec = (title, list, opts) => (list.length ? block(title, list.map((t) => taskRow(t, opts)).join('')) : '');
  html += sec('Atrasadas', g.overdue);
  html += sec('Hoy', g.today, { showDate: false });
  html += sec('Próximos días', g.upcoming);
  html += sec('Sin fecha', g.nodate);
  if (!g.overdue.length && !g.today.length && !g.upcoming.length && !g.nodate.length) {
    html += `<div class="empty">${icon('check')}<p>Todo hecho.</p></div>`;
  }
  if (g.done.length) {
    html += `<button type="button" class="link center" data-act="toggle-done">${view.showDone ? 'Ocultar' : 'Ver'} completadas (${g.done.length})</button>`;
    if (view.showDone) {
      html += block('', g.done.slice(0, 50).map((t) => taskRow(t)).join('') +
        `<button type="button" class="btn small" data-act="clear-done">Borrar completadas</button>`);
    }
  }
  html += `<p class="hint center">Desliza a la derecha para completar y a la izquierda para borrar.</p>`;
  return html;
}

acts['task-filter'] = (el) => { view.taskFilter = el.dataset.f; window.rerender(); };
acts['toggle-done'] = () => { view.showDone = !view.showDone; window.rerender(); };
acts['clear-done'] = async () => {
  if (!await confirmBox('¿Borrar todas las tareas completadas?', { ok: 'Borrar', danger: true })) return;
  update((s) => { s.tasks = s.tasks.filter((t) => !t.done); });
};

// ====================== GIMNASIO ======================

export function renderGym() {
  const mk = view.gymMonth;
  const today = todayISO();
  const goal = gymGoal(state, mk);
  const done = attendedCount(state, mk);
  const manual = typeof state.gym.goals[mk] === 'number';
  const days = monthDays(mk);
  const lead = weekday(days[0]) - 1;

  let html = `<header class="top"><div class="top-row"><h1 class="h-left">Gimnasio</h1></div></header>`;

  // Hoy
  const plannedToday = isPlanned(state, today) && !state.gym.off[today];
  const attToday = state.gym.attended[today] !== undefined;
  html += block(plannedToday ? 'Hoy toca' : 'Hoy', `<div class="gym-today">
    <button type="button" class="big-btn ${attToday ? 'on' : ''}" data-act="gym-toggle" data-date="${today}">${icon('check')} ${attToday ? 'He ido' : plannedToday ? 'Marcar "He ido"' : 'He ido (día extra)'}</button>
    ${attToday ? tagChips(today) : ''}</div>`);

  // Mes
  html += `<section class="block">
    <div class="month-nav">
      <button type="button" class="icon-btn" data-act="gym-month" data-d="-1" aria-label="Mes anterior">${icon('left')}</button>
      <h3>${esc(monthName(mk))}</h3>
      <button type="button" class="icon-btn" data-act="gym-month" data-d="1" aria-label="Mes siguiente">${icon('right')}</button>
    </div>
    ${progress(done, goal)}
    <button type="button" class="link small" data-act="gym-goal" data-m="${mk}">Objetivo: ${goal} días ${manual ? '(manual)' : '(automático)'} · cambiar</button>
    <div class="cal">
      ${DIAS_CORTOS.map((d) => `<b>${d}</b>`).join('')}
      ${'<span></span>'.repeat(lead)}
      ${days.map((d) => {
        const att = state.gym.attended[d] !== undefined;
        const off = !!state.gym.off[d];
        const pl = isPlanned(state, d);
        const cls = att ? 'att' : off ? 'off' : pl ? (d < today ? 'miss' : 'plan') : '';
        return `<button type="button" class="cd ${cls} ${d === today ? 'today' : ''}" data-act="gym-day" data-date="${d}">${Number(d.slice(8))}</button>`;
      }).join('')}
    </div>
    <div class="legend"><span class="lg att"></span>Ido <span class="lg miss"></span>No ido <span class="lg plan"></span>Toca <span class="lg off"></span>Fuera</div>
  </section>`;

  // Plan
  html += block('Mis días', `<div class="chips days">${DIAS_CORTOS.map((d, i) =>
    `<button type="button" class="chip ${state.gym.days.includes(i + 1) ? 'on' : ''}" data-act="gym-day-plan" data-d="${i + 1}">${d}</button>`).join('')}</div>
    <div class="field inline"><span>Hora habitual (opcional · entrenos de 2 h)</span>${timeField('data-change="gym-time"', state.gym.time)}</div>`);

  // Historial
  const hist = historyMonths(state);
  if (hist.length) {
    html += block('Historial', hist.map((k) => {
      const gg = gymGoal(state, k);
      const dd = attendedCount(state, k);
      return `<div class="row compact hist"><span>${esc(monthName(k))}</span><b class="${dd >= gg && gg ? 'ok' : ''}">${dd}/${gg}${dd >= gg && gg ? ' ✓' : ''}</b></div>`;
    }).join(''));
  }
  return html;
}

acts['gym-month'] = (el) => { view.gymMonth = addMonths(view.gymMonth, Number(el.dataset.d)); window.rerender(); };
acts['gym-day-plan'] = (el) => {
  const d = Number(el.dataset.d);
  update((s) => {
    s.gym.days = s.gym.days.includes(d) ? s.gym.days.filter((x) => x !== d) : [...s.gym.days, d].sort();
    s.gym.planSince = todayISO();
  });
};
acts['gym-goal'] = (el) => {
  const mk = el.dataset.m;
  const auto = autoGoal(state, mk);
  const cur = state.gym.goals[mk];
  const sheet = openSheet(`<form>
    <div class="sheet-head"><button type="button" class="link" data-act="close-sheet">Cancelar</button>
    <h2>Objetivo de ${esc(monthName(mk))}</h2><button type="submit" class="link strong">Guardar</button></div>
    <p class="hint">Automático: ${auto} días (tus días de gimnasio del mes, sin contar los marcados como "fuera").</p>
    <label class="field"><span>Objetivo manual</span><input name="goal" type="number" inputmode="numeric" min="0" max="31" value="${typeof cur === 'number' ? cur : ''}" placeholder="Vacío = automático"></label>
  </form>`);
  sheet.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    const v = e.target.goal.value.trim();
    update((s) => { if (v === '') delete s.gym.goals[mk]; else s.gym.goals[mk] = Math.max(0, Math.min(31, Number(v))); });
    closeSheet();
  };
};
acts['gym-day'] = (el) => {
  const date = el.dataset.date;
  const att = state.gym.attended[date] !== undefined;
  const off = !!state.gym.off[date];
  const sheet = openSheet(`<div class="gym-day-sheet">
    <h2>${esc(formatLong(date))}</h2>
    <button type="button" class="big-btn ${att ? 'on' : ''}" data-act="gym-toggle" data-date="${date}">${icon('check')} ${att ? 'He ido' : 'Marcar "He ido"'}</button>
    ${att ? tagChips(date) : ''}
    <label class="toggle"><input type="checkbox" ${off ? 'checked' : ''} data-off="${date}"><span>Fuera (vacaciones, enfermo…): no cuenta para el objetivo</span></label>
    <button type="button" class="btn block" data-act="close-sheet">Hecho</button>
  </div>`);
  sheet.querySelector('[data-off]').onchange = (e) => {
    update((s) => { if (e.target.checked) s.gym.off[date] = true; else delete s.gym.off[date]; });
  };
  // Refresca la hoja al marcar
  sheet.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="gym-toggle"],[data-act="gym-tag"]')) setTimeout(() => { closeSheet(); acts['gym-day'](el); }, 0);
  });
};

// ====================== CORREO ======================

export function renderCorreo() {
  let html = `<header class="top"><div class="top-row"><h1 class="h-left">Correo de la uni</h1>
    ${isConnected() ? `<button type="button" class="icon-btn" data-act="sync-now" aria-label="Actualizar">${icon('sync', syncStatus.running ? 'spin' : '')}</button>` : ''}</div>${syncBanner()}</header>`;
  if (!isConfigured() || !isConnected()) {
    return html + `<div class="empty">${icon('mail')}<p>Conecta tu cuenta de Google en Ajustes para ver aquí los correos con la etiqueta "${esc(state.settings.gmailLabel)}".</p>
      <button type="button" class="btn primary" data-act="tab" data-tab="ajustes">Ir a Ajustes</button></div>`;
  }
  if (syncStatus.mailError) html += `<p class="hint warn pad">${esc(syncStatus.mailError)} Créala en Gmail con un filtro (mira la guía) o cambia el nombre en Ajustes.</p>`;
  const items = state.mail.items;
  if (!items.length) return html + `<div class="empty">${icon('mail')}<p>No hay correos con la etiqueta "${esc(state.settings.gmailLabel)}".</p></div>`;
  html += `<section class="block">${items.map((m) => {
    const subj = subjectForEmail(m.fromEmail);
    const d = new Date(m.date);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return `<div class="row mail ${state.mail.seen[m.id] ? '' : 'unseen'}" data-act="open-mail" data-id="${m.id}" ${subj ? `style="--c:${subj.color}"` : ''}>
      <span class="bar"></span>
      <div class="row-main">
        <div class="row-top"><b>${esc(m.fromName)}</b><small>${esc(formatRelativeDay(iso))}</small></div>
        <div class="row-title">${esc(m.subject)}</div>
        <div class="row-meta clamp">${esc(m.snippet)}</div>
      </div></div>`;
  }).join('')}</section>`;
  if (state.mail.fetchedAt) html += `<p class="hint center">Actualizado ${new Date(state.mail.fetchedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</p>`;
  return html;
}

acts['open-mail'] = async (el) => {
  const m = state.mail.items.find((x) => x.id === el.dataset.id);
  if (!m) return;
  update((s) => { s.mail.seen[m.id] = true; }, { dataChanged: false });
  const sheet = openSheet(`<div class="mail-view">
    <div class="sheet-head"><button type="button" class="link" data-act="close-sheet">Cerrar</button><h2>Correo</h2><span></span></div>
    <h3>${esc(m.subject)}</h3>
    <p class="row-meta">${esc(m.fromName)} &lt;${esc(m.fromEmail)}&gt; · ${new Date(m.date).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}</p>
    <div class="convert">
      <span>Convertir en:</span>
      <button type="button" class="btn small" data-act="mail-to" data-kind="task" data-id="${m.id}">${icon('check')} Tarea</button>
      <button type="button" class="btn small" data-act="mail-to" data-kind="delivery" data-id="${m.id}">${icon('doc')} Entrega</button>
      <button type="button" class="btn small" data-act="mail-to" data-kind="exam" data-id="${m.id}">${icon('exam')} Examen</button>
    </div>
    <a class="btn small" href="${esc(gmailLink(m))}" target="_blank" rel="noopener">${icon('mail')} Abrir en Gmail</a>
    <div class="mail-body"><p class="hint">Cargando…</p></div>
  </div>`, { wide: true });
  try {
    const body = await fetchBody(m.id);
    m.body = body;
    sheet.querySelector('.mail-body').textContent = body.slice(0, 20000);
  } catch (e) {
    sheet.querySelector('.mail-body').innerHTML = `<p class="hint">${esc(m.snippet)}</p><p class="hint warn">No se pudo cargar el correo completo (${esc(e.message)}).</p>`;
  }
};

acts['mail-to'] = (el) => {
  const m = state.mail.items.find((x) => x.id === el.dataset.id);
  const kind = el.dataset.kind;
  const text = `${m.subject}\n${m.body || m.snippet}`;
  const dates = detectDates(text, m.date);
  const subj = subjectForEmail(m.fromEmail);
  const first = dates[0] || {};
  const prefill = {
    subjectId: subj?.id || '',
    date: first.date || '',
    time: first.time || '',
    link: gmailLink(m),
    dates,
  };
  closeSheet();
  if (kind === 'task') taskForm(null, { ...prefill, title: m.subject });
  if (kind === 'delivery') deliveryForm(null, { ...prefill, name: m.subject.slice(0, 80), time: first.time || '23:59' });
  if (kind === 'exam') examForm(null, prefill);
};

// ====================== AJUSTES ======================

export function renderAjustes() {
  const s = state.settings;
  const connected = isConnected();
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  let html = `<header class="top"><div class="top-row">
    <button type="button" class="icon-btn" data-act="tab" data-tab="hoy" aria-label="Volver">${icon('left')}</button>
    <h1 class="h-left">Ajustes</h1></div>${syncBanner()}</header>`;

  if (!standalone) {
    html += `<div class="note">${icon('alert')} Para usarla como app: en Safari, toca Compartir → "Añadir a pantalla de inicio" y ábrela desde el icono.</div>`;
  }

  html += block('Cuenta de Google', `
    <label class="field"><span>Client ID de Google</span>
      <input data-change="client-id" value="${esc(s.googleClientId)}" placeholder="xxxx.apps.googleusercontent.com" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
    <p class="hint">Dirección de la app para Google (copiar tal cual): <code>${esc(redirectUri())}</code></p>
    ${connected ? `<p>Conectado como <b>${esc(s.googleEmail)}</b></p>
      <div class="row-btns"><button type="button" class="btn primary" data-act="sync-now">${icon('sync')} Sincronizar ahora</button>
      <button type="button" class="btn" data-act="google-out">Desconectar</button></div>
      <p class="hint">Última sincronización: ${state.lastSync ? new Date(state.lastSync).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca'}</p>
      <label class="toggle"><input type="checkbox" data-change="auto-sync" ${s.autoSync ? 'checked' : ''}><span>Sincronizar sola al abrir la app</span></label>`
    : `<button type="button" class="btn primary" data-act="google-in" ${s.googleClientId ? '' : 'disabled'}>Conectar con Google</button>`}
  `);

  html += block('Cuatrimestre actual', `
    <p class="hint">Las clases se repiten cada semana entre estas fechas en Google Calendar.</p>
    <div class="two">
      <label class="field"><span>Inicio</span><input type="date" value="${esc(s.termStart)}" data-change="term-start"></label>
      <label class="field"><span>Fin</span><input type="date" value="${esc(s.termEnd)}" data-change="term-end"></label>
    </div>`);

  html += block('Gmail', `<label class="field"><span>Etiqueta de los correos de la uni</span>
    <input value="${esc(s.gmailLabel)}" data-change="gmail-label"></label>`);

  if (connected && state.gcache.calendars.length) {
    const hidden = new Set(s.hiddenCalendars);
    html += block('Calendarios en "Hoy"', state.gcache.calendars.map((c) =>
      `<label class="toggle"><input type="checkbox" data-change="cal-show" data-id="${esc(c.id)}" ${hidden.has(c.id) ? '' : 'checked'}>
      <span><i class="dot" style="--c:${esc(c.color)}"></i> ${esc(c.name)}</span></label>`).join('') +
      `<p class="hint">La app crea y usa: ${Object.values(CAL_NAMES).map(esc).join(', ')}.</p>`);
  }

  html += block('Etiquetas del gimnasio', `<div class="chips">${state.gym.tags.map((t, i) =>
    `<span class="chip on">${esc(t)} <button type="button" class="x" data-act="tag-del" data-i="${i}" aria-label="Quitar">×</button></span>`).join('')}</div>
    <form class="inline-add" data-inline="tag"><input name="tag" placeholder="Nueva etiqueta"><button class="btn small" type="submit">Añadir</button></form>`);

  html += block('Copia de seguridad', `
    <p class="hint">Si estás conectado, se guarda sola en tu Google Drive (carpeta oculta de la app) cada vez que cambias algo. Si reinstalas la app, al conectar Google te ofrecerá recuperarla.
    ${state.lastBackup ? `Última: ${new Date(state.lastBackup).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}.` : ''}</p>
    <div class="row-btns wrap">
      <button type="button" class="btn small" data-act="export">${icon('download')} Exportar archivo</button>
      <label class="btn small">${icon('upload')} Importar archivo<input type="file" accept="application/json,.json" data-change="import" hidden></label>
      ${connected ? `<button type="button" class="btn small" data-act="drive-restore">${icon('sync')} Restaurar de Drive</button>` : ''}
    </div>`);

  html += `<p class="hint center">Organizador · versión ${window.APP_VERSION}</p>`;
  return html;
}

acts['google-in'] = () => {
  try { signIn({ returnTab: 'ajustes' }); } catch (e) { toast(e.message); }
};
acts['google-out'] = async () => {
  if (!await confirmBox('¿Desconectar Google? Tus datos se quedan en el móvil y los eventos ya creados siguen en Calendar.', { ok: 'Desconectar' })) return;
  disconnect();
};
acts['tag-del'] = (el) => update((s) => { s.gym.tags.splice(Number(el.dataset.i), 1); }, { dataChanged: false });
acts['export'] = () => {
  const blob = new Blob([JSON.stringify(backupPayload(), null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `organizador-copia-${todayISO()}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
};
acts['drive-restore'] = async () => {
  try {
    if (!hasValidToken()) { reconnect('ajustes'); return; }
    const b = await readDriveBackup();
    if (!b) { toast('No hay copia en Drive todavía.'); return; }
    const when = new Date(b.modifiedTime).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
    if (!await confirmBox(`¿Sustituir los datos del móvil por la copia de Drive del ${when}?`, { ok: 'Restaurar', danger: true })) return;
    keepGoogleSettings(b.data);
    replaceState(b.data);
    toast('Datos restaurados');
  } catch (e) { toast('Error: ' + e.message); }
};

function keepGoogleSettings(data) {
  data.settings = data.settings || {};
  data.settings.googleClientId = data.settings.googleClientId || state.settings.googleClientId;
  data.settings.googleEmail = state.settings.googleEmail;
}

// Campos que guardan al cambiar
document.addEventListener('change', async (e) => {
  const el = e.target;
  const k = el.dataset?.change;
  if (!k) return;
  const v = el.value?.trim?.() ?? '';
  const map = {
    'client-id': () => update((s) => { s.settings.googleClientId = v; }, { dataChanged: false }),
    'term-start': () => update((s) => { s.settings.termStart = v; }),
    'term-end': () => update((s) => { s.settings.termEnd = v; }),
    'gmail-label': () => update((s) => { s.settings.gmailLabel = v || 'Uni'; s.mail.items = []; s.mail.fetchedAt = 0; }, { dataChanged: false }),
    'auto-sync': () => update((s) => { s.settings.autoSync = el.checked; }, { dataChanged: false }),
    'gym-time': () => update((s) => { s.gym.time = v; }),
    'cal-show': () => update((s) => {
      const set = new Set(s.settings.hiddenCalendars);
      if (el.checked) set.delete(el.dataset.id); else set.add(el.dataset.id);
      s.settings.hiddenCalendars = [...set];
    }),
    import: async () => {
      const file = el.files?.[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!data || !Array.isArray(data.tasks)) throw new Error('Archivo no válido');
        if (!await confirmBox('¿Sustituir los datos del móvil por los del archivo?', { ok: 'Importar', danger: true })) return;
        keepGoogleSettings(data);
        replaceState(data);
        toast('Datos importados');
      } catch (err) { toast('No se pudo importar: ' + err.message); }
      el.value = '';
    },
  };
  await map[k]?.();
});

document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-inline="tag"]');
  if (!f) return;
  e.preventDefault();
  const t = f.tag.value.trim();
  if (t) update((s) => { if (!s.gym.tags.includes(t)) s.gym.tags.push(t); }, { dataChanged: false });
});
