// Formularios: asignatura, examen, entrega y tarea.

import { state, update, uid, subjectById, PALETTE, GCOLORS, colorIdOf } from './store.js';
import { leavesOf } from './grades.js';
import { hideMail } from './gmail.js';
import { acts, esc, openSheet, closeSheet, toast, confirmBox, formData, parseGrade, topSheet, icon, timeField } from './ui.js';
import { DIAS, DIAS_CORTOS, todayISO, formatShort } from './dates.js';

const activeSubjects = () => state.subjects.slice().sort((a, b) => a.name.localeCompare(b.name, 'es'));

function subjectOptions(selected, { allowNone = false } = {}) {
  const opts = activeSubjects().map((s) =>
    `<option value="${s.id}" ${s.id === selected ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  return (allowNone ? `<option value="">Ninguna</option>` : '') + opts;
}

function componentOptions(subjectId, selected) {
  const s = subjectById(subjectId);
  const leaves = s ? leavesOf(s) : [];
  if (!leaves.length) return '<option value="">Sin ponderación</option>';
  const pct = (n) => Math.round(n * 100) / 100;
  return '<option value="">Sin asignar</option>' + leaves.map((l) =>
    `<option value="${l.id}" ${l.id === selected ? 'selected' : ''}>${esc(l.fullName)} (${pct(l.weight)} % del total)</option>`).join('');
}

function header(title, { del = '' } = {}) {
  return `<div class="sheet-head">
    <button type="button" class="link" data-act="close-sheet">Cancelar</button>
    <h2>${esc(title)}</h2>
    <button type="submit" class="link strong">Guardar</button>
  </div>${del ? `<input type="hidden" name="__del" value="${del}">` : ''}`;
}

function needSubjects() {
  if (state.subjects.length) return false;
  toast('Primero crea una asignatura (pestaña Uni).');
  return true;
}

// Cuando cambia la asignatura en un formulario, actualiza las partes de la ponderación
document.addEventListener('change', (e) => {
  const sel = e.target.closest('select[name="subjectId"]');
  if (!sel) return;
  const comp = sel.form?.querySelector('select[name="componentId"]');
  if (comp) comp.innerHTML = componentOptions(sel.value, '');
});

// ================= Asignatura =================

function scheduleRow(slot = {}) {
  return `<div class="dyn-row slot" data-row="slot">
    <input type="hidden" data-f="id" value="${esc(slot.id || uid())}">
    <input type="hidden" data-f="exceptions" value="${esc(JSON.stringify(slot.exceptions || {}))}">
    <select data-f="day" aria-label="Día">${DIAS.slice(0, 6).map((d, i) =>
      `<option value="${i + 1}" ${Number(slot.day) === i + 1 ? 'selected' : ''}>${d.slice(0, 3)}</option>`).join('')}</select>
    ${timeField('data-f="start"', slot.start || '09:00', { label: 'Inicio' })}
    ${timeField('data-f="end"', slot.end || '11:00', { label: 'Fin' })}
    <input type="text" data-f="room" value="${esc(slot.room || '')}" placeholder="Aula" aria-label="Aula">
    <button type="button" class="icon-btn" data-act="row-del" aria-label="Quitar">${icon('x')}</button>
  </div>`;
}

function subRow(sb = {}) {
  return `<div class="dyn-row comp-row sub" data-row="subcomp">
    <input type="hidden" data-f="id" value="${esc(sb.id || uid())}">
    <input type="text" data-f="name" value="${esc(sb.name || '')}" placeholder="Subparte (ej. Portafolios)" aria-label="Subparte">
    <input type="text" inputmode="decimal" data-f="weight" value="${esc(sb.weight ?? '')}" placeholder="%" aria-label="Peso dentro de la parte">
    <input type="text" inputmode="decimal" data-f="minGrade" value="${esc(sb.minGrade ?? '')}" placeholder="mín" aria-label="Nota mínima">
    <button type="button" class="icon-btn" data-act="row-del" aria-label="Quitar">${icon('x')}</button>
  </div>`;
}

function componentRow(c = {}) {
  return `<div class="comp-block" data-row="comp">
    <div class="dyn-row comp-row">
      <input type="hidden" data-f="id" value="${esc(c.id || uid())}">
      <input type="text" data-f="name" value="${esc(c.name || '')}" placeholder="Parte (ej. Teoría)" aria-label="Parte">
      <input type="text" inputmode="decimal" data-f="weight" value="${esc(c.weight ?? '')}" placeholder="%" aria-label="Peso %">
      <input type="text" inputmode="decimal" data-f="minGrade" value="${esc(c.minGrade ?? '')}" placeholder="mín" aria-label="Nota mínima">
      <button type="button" class="icon-btn" data-act="comp-del" aria-label="Quitar">${icon('x')}</button>
    </div>
    <div class="subs">${(c.subs || []).map(subRow).join('')}</div>
    <div class="row-between sub-foot"><button type="button" class="link small" data-act="add-subcomp">+ Subparte</button><span class="sub-sum"></span></div>
  </div>`;
}

acts['comp-del'] = (el) => { const f = el.closest('form'); el.closest('.comp-block').remove(); updateWeightSum(f); };
acts['add-subcomp'] = (el) => {
  const block = el.closest('.comp-block');
  block.querySelector('.subs').insertAdjacentHTML('beforeend', subRow());
  block.querySelector('.subs').lastElementChild.querySelector('[data-f="name"]').focus();
  updateWeightSum(el.closest('form'));
};

acts['row-del'] = (el) => el.closest('.dyn-row').remove();
acts['add-slot'] = (el) => el.closest('fieldset').querySelector('.dyn-list').insertAdjacentHTML('beforeend', scheduleRow());
acts['add-comp'] = (el) => {
  el.closest('fieldset').querySelector('.dyn-list').insertAdjacentHTML('beforeend', componentRow());
  updateWeightSum(el.closest('form'));
};

function updateWeightSum(form) {
  const out = form.querySelector('.weight-sum');
  if (!out) return;
  const n = (i) => Number(String(i.value).replace(',', '.')) || 0;
  const sum = [...form.querySelectorAll('[data-row="comp"] > .comp-row [data-f="weight"]')].reduce((s, i) => s + n(i), 0);
  out.textContent = `Total: ${sum} %`;
  out.classList.toggle('warn', Math.abs(sum - 100) > 0.01 && sum > 0);
  form.querySelectorAll('.comp-block').forEach((b) => {
    const subs = [...b.querySelectorAll('[data-row="subcomp"] [data-f="weight"]')];
    const el = b.querySelector('.sub-sum');
    if (!subs.length) { el.textContent = ''; return; }
    const ss = subs.reduce((s, i) => s + n(i), 0);
    el.textContent = `Subpartes: ${ss} %`;
    el.classList.toggle('warn', Math.abs(ss - 100) > 0.01);
  });
}
document.addEventListener('input', (e) => {
  if (e.target.matches('[data-row="comp"] [data-f="weight"]')) updateWeightSum(e.target.closest('form'));
});

function readRows(form, kind) {
  return [...form.querySelectorAll(`[data-row="${kind}"]`)].map((row) => {
    const o = {};
    row.querySelectorAll('[data-f]').forEach((i) => { o[i.dataset.f] = i.value.trim(); });
    return o;
  });
}

export function subjectForm(id) {
  const s = id ? subjectById(id) : null;
  const usedColors = new Set(state.subjects.map((x) => x.color));
  const color = s?.color || PALETTE.find((c) => !usedColors.has(c)) || PALETTE[0];
  const sheet = openSheet(`<form data-form="subject" data-id="${esc(id || '')}">
    ${header(s ? 'Editar asignatura' : 'Nueva asignatura')}
    <label class="field"><span>Nombre</span><input name="name" required value="${esc(s?.name || '')}" ${s ? '' : 'autofocus'}></label>
    <div class="field"><span>Color</span><div class="swatches">${PALETTE.map((c) =>
      `<label class="sw" style="--c:${c}" title="${GCOLORS[colorIdOf(c)].name}"><input type="radio" name="color" value="${c}" ${c === color ? 'checked' : ''}><i></i></label>`).join('')}</div>
      <p class="hint">Son los colores de Google Calendar. Flamingo se reserva para los exámenes.</p></div>
    <label class="field"><span>Profesor/a</span><input name="professor" value="${esc(s?.professor || '')}"></label>
    <label class="field"><span>Correo del profesor/a</span><input name="email" type="email" inputmode="email" autocapitalize="off" value="${esc(s?.email || '')}"></label>
    <label class="field"><span>Cuatrimestre</span><input name="term" placeholder="Ej. 2º curso · C2" value="${esc(s?.term || '')}"></label>
    <fieldset><legend>Horario de clases</legend>
      <div class="dyn-list">${(s?.schedule || []).map(scheduleRow).join('')}</div>
      <button type="button" class="btn small" data-act="add-slot">${icon('plus')} Añadir clase</button>
    </fieldset>
    <fieldset><legend>Ponderación</legend>
      <p class="hint">Partes de la nota con su % sobre el total. Cada parte puede tener subpartes con su % dentro de la parte (deben sumar 100). "mín" es la nota mínima para hacer media (opcional).</p>
      <div class="dyn-list">${(s?.components || []).map(componentRow).join('')}</div>
      <div class="row-between"><button type="button" class="btn small" data-act="add-comp">${icon('plus')} Añadir parte</button>
      <span class="weight-sum"></span></div>
    </fieldset>
    ${s ? `<button type="button" class="btn danger block" data-act="subject-delete" data-id="${s.id}">Borrar asignatura</button>` : ''}
  </form>`);
  updateWeightSum(sheet.querySelector('form'));
}

export function saveSubject(form) {
  const d = formData(form);
  if (!d.name) { toast('Pon un nombre.'); return; }
  const id = form.dataset.id;
  const schedule = readRows(form, 'slot').map((r) => {
    let exceptions = {};
    try { exceptions = JSON.parse(r.exceptions || '{}'); } catch { /* nada */ }
    return { ...r, day: Number(r.day), exceptions };
  });
  const readOne = (row) => {
    const o = {};
    row.querySelectorAll(':scope > [data-f]').forEach((i) => { o[i.dataset.f] = i.value.trim(); });
    return {
      id: o.id,
      name: o.name || 'Parte',
      weight: Number(String(o.weight).replace(',', '.')) || 0,
      minGrade: o.minGrade === '' ? null : parseGrade(o.minGrade),
    };
  };
  const components = [...form.querySelectorAll('[data-row="comp"]')].map((block) => ({
    ...readOne(block.querySelector('.comp-row')),
    subs: [...block.querySelectorAll('[data-row="subcomp"]')].map(readOne).filter((x) => x.name !== 'Parte' || x.weight),
  })).filter((c) => c.name !== 'Parte' || c.weight || c.subs.length);
  update((s) => {
    const data = { name: d.name, color: d.color, professor: d.professor, email: d.email.toLowerCase(), term: d.term, schedule, components };
    if (id) Object.assign(s.subjects.find((x) => x.id === id), data);
    else s.subjects.push({ id: uid(), ...data });
    // Si se quitó una parte, los exámenes/entregas que la usaban quedan sin asignar
    const valid = new Set(components.flatMap((c) => (c.subs.length ? c.subs.map((x) => x.id) : [c.id])));
    const sid = id;
    if (sid) for (const it of [...s.exams, ...s.deliveries]) {
      if (it.subjectId === sid && it.componentId && !valid.has(it.componentId)) it.componentId = '';
    }
  });
  closeSheet();
  toast(id ? 'Asignatura guardada' : 'Asignatura creada');
}

acts['subject-delete'] = async (el) => {
  const id = el.dataset.id;
  const s = subjectById(id);
  if (!await confirmBox(`¿Borrar "${s.name}" con sus exámenes y entregas? Las tareas se quedan sin asignatura.`, { ok: 'Borrar', danger: true })) return;
  update((st) => {
    st.subjects = st.subjects.filter((x) => x.id !== id);
    st.exams = st.exams.filter((x) => x.subjectId !== id);
    st.deliveries = st.deliveries.filter((x) => x.subjectId !== id);
    st.tasks.forEach((t) => { if (t.subjectId === id) t.subjectId = ''; });
  });
  closeSheet();
  window.dispatchEvent(new CustomEvent('subject-deleted', { detail: id }));
  toast('Asignatura borrada');
};

// ================= Examen =================

function dateChips(dates) {
  if (!dates?.length) return '';
  return `<div class="field"><span>Fechas encontradas en el correo</span><div class="chips">${dates.map((f) =>
    `<button type="button" class="chip" data-act="apply-date" data-date="${f.date}" data-time="${f.time}">${formatShort(f.date)}${f.time ? ' ' + f.time : ''}</button>`).join('')}</div></div>`;
}

acts['apply-date'] = (el) => {
  const form = el.closest('form');
  form.querySelector('[name="date"]').value = el.dataset.date;
  const tf = form.querySelector('[name="time"]');
  if (el.dataset.time && tf) {
    tf.value = el.dataset.time;
    const box = tf.closest('.hm');
    if (box) { const [h, m] = el.dataset.time.split(':'); box.querySelector('.hh').value = h; box.querySelector('.mm').value = m; }
  }
  form.querySelectorAll('.chip.on').forEach((c) => c.classList.remove('on'));
  el.classList.add('on');
};

export function examForm(id, prefill = {}) {
  if (needSubjects()) return;
  const e = id ? state.exams.find((x) => x.id === id) : { ...prefill };
  const sid = e.subjectId || state.subjects[0].id;
  openSheet(`<form data-form="exam" data-id="${esc(id || '')}">
    ${header(id ? 'Examen' : 'Nuevo examen')}
    <label class="field"><span>Asignatura</span><select name="subjectId">${subjectOptions(sid)}</select></label>
    ${dateChips(prefill.dates)}
    <div class="two">
      <label class="field"><span>Fecha</span><input type="date" name="date" required value="${esc(e.date || '')}"></label>
      <div class="field"><span>Hora</span>${timeField('name="time"', e.time || '')}</div>
    </div>
    <label class="field"><span>Parte de la nota</span><select name="componentId">${componentOptions(sid, e.componentId)}</select></label>
    <label class="field"><span>Qué entra (opcional)</span><textarea name="description" rows="2">${esc(e.description || '')}</textarea></label>
    <label class="field"><span>Nota</span><input name="grade" inputmode="decimal" placeholder="Cuando la sepas" value="${esc(e.grade ?? '')}"></label>
    ${prefill.link || e.link ? `<input type="hidden" name="link" value="${esc(prefill.link || e.link)}">` : ''}
    ${prefill.mailId ? `<input type="hidden" name="__mail" value="${esc(prefill.mailId)}">` : ''}
    ${id ? `<button type="button" class="btn danger block" data-act="item-delete" data-kind="exams" data-id="${id}">Borrar examen</button>` : ''}
  </form>`);
}

export function saveExam(form) {
  const d = formData(form);
  if (!d.date) { toast('Pon la fecha.'); return; }
  const id = form.dataset.id;
  const data = { subjectId: d.subjectId, date: d.date, time: d.time, componentId: d.componentId,
    description: d.description, grade: parseGrade(d.grade) };
  if (d.link) data.link = d.link;
  update((s) => {
    if (id) Object.assign(s.exams.find((x) => x.id === id), data);
    else s.exams.push({ id: uid(), ...data });
  });
  closeSheet();
  toast('Examen guardado');
}

// ================= Entrega =================

const STATUS = [['pending', 'Pendiente'], ['progress', 'En proceso'], ['done', 'Entregada']];

export function statusButtons(d) {
  return `<div class="status" role="group">${STATUS.map(([k, label]) =>
    `<button type="button" class="st st-${k} ${d.status === k ? 'on' : ''}" data-act="deliv-status" data-id="${d.id}" data-st="${k}">${label}</button>`).join('')}</div>`;
}

acts['deliv-status'] = (el) => {
  const { id, st } = el.dataset;
  update((s) => { const d = s.deliveries.find((x) => x.id === id); if (d) d.status = st; });
  if (st === 'done') toast('¡Entregada!');
};

export function deliveryForm(id, prefill = {}) {
  if (needSubjects()) return;
  const d = id ? state.deliveries.find((x) => x.id === id) : { status: 'pending', time: '23:59', ...prefill };
  const sid = d.subjectId || state.subjects[0].id;
  openSheet(`<form data-form="delivery" data-id="${esc(id || '')}">
    ${header(id ? 'Entrega' : 'Nueva entrega')}
    <label class="field"><span>Asignatura</span><select name="subjectId">${subjectOptions(sid)}</select></label>
    <label class="field"><span>Nombre</span><input name="name" placeholder="Ej. Práctica 2" value="${esc(d.name || '')}" ${id ? '' : 'autofocus'}></label>
    ${dateChips(prefill.dates)}
    <div class="two">
      <label class="field"><span>Fecha límite</span><input type="date" name="date" required value="${esc(d.date || '')}"></label>
      <div class="field"><span>Hora límite</span>${timeField('name="time"', d.time || '23:59')}</div>
    </div>
    <div class="field"><span>Estado</span><div class="seg">${STATUS.map(([k, label]) =>
      `<label><input type="radio" name="status" value="${k}" ${d.status === k ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div></div>
    <label class="field"><span>Parte de la nota</span><select name="componentId">${componentOptions(sid, d.componentId)}</select></label>
    <div class="two">
      <label class="field"><span>Nota</span><input name="grade" inputmode="decimal" placeholder="Cuando la sepas" value="${esc(d.grade ?? '')}"></label>
      <label class="field"><span>Grupo (opcional)</span><input name="group" placeholder="Con quién" value="${esc(d.group || '')}"></label>
    </div>
    ${d.link ? `<input type="hidden" name="link" value="${esc(d.link)}"><a class="btn small" href="${esc(d.link)}" target="_blank" rel="noopener">${icon('mail')} Abrir correo</a>` : ''}
    ${prefill.mailId ? `<input type="hidden" name="__mail" value="${esc(prefill.mailId)}">` : ''}
    ${id ? `<button type="button" class="btn danger block" data-act="item-delete" data-kind="deliveries" data-id="${id}">Borrar entrega</button>` : ''}
  </form>`);
}

export function saveDelivery(form) {
  const d = formData(form);
  if (!d.date) { toast('Pon la fecha límite.'); return; }
  const id = form.dataset.id;
  const data = { subjectId: d.subjectId, name: d.name, date: d.date, time: d.time || '23:59', status: d.status || 'pending',
    componentId: d.componentId, grade: parseGrade(d.grade), group: d.group };
  if (d.link) data.link = d.link;
  update((s) => {
    if (id) Object.assign(s.deliveries.find((x) => x.id === id), data);
    else s.deliveries.push({ id: uid(), ...data });
  });
  closeSheet();
  toast('Entrega guardada');
}

acts['item-delete'] = async (el) => {
  const { kind, id } = el.dataset;
  const label = { exams: 'este examen', deliveries: 'esta entrega', tasks: 'esta tarea' }[kind];
  if (!await confirmBox(`¿Borrar ${label}?`, { ok: 'Borrar', danger: true })) return;
  update((s) => { s[kind] = s[kind].filter((x) => x.id !== id); });
  closeSheet();
  toast('Borrado');
};

// ================= Tarea =================

const PRIOS = [[1, 'Alta'], [2, 'Normal'], [3, 'Baja']];

function subtaskRow(st = {}) {
  return `<div class="dyn-row" data-row="sub">
    <input type="hidden" data-f="id" value="${esc(st.id || uid())}">
    <input type="checkbox" data-f="done" ${st.done ? 'checked' : ''} aria-label="Hecha">
    <input type="text" data-f="text" value="${esc(st.text || '')}" placeholder="Paso" class="grow">
    <button type="button" class="icon-btn" data-act="row-del" aria-label="Quitar">${icon('x')}</button>
  </div>`;
}
acts['add-sub'] = (el) => {
  const list = el.closest('fieldset').querySelector('.dyn-list');
  list.insertAdjacentHTML('beforeend', subtaskRow());
  list.lastElementChild.querySelector('[data-f="text"]').focus();
};

document.addEventListener('change', (e) => {
  if (e.target.name !== 'repeat') return;
  const box = e.target.form.querySelector('.repeat-days');
  if (box) box.hidden = e.target.value !== 'weekly';
});

export function taskForm(id, prefill = {}) {
  const t = id ? state.tasks.find((x) => x.id === id) : { priority: 2, repeat: { type: 'none', days: [] }, subtasks: [], ...prefill };
  const rep = t.repeat || { type: 'none', days: [] };
  openSheet(`<form data-form="task" data-id="${esc(id || '')}">
    ${header(id ? 'Tarea' : 'Nueva tarea')}
    <label class="field"><span>Título</span><input name="title" required value="${esc(t.title || '')}" ${id ? '' : 'autofocus'} enterkeyhint="done"></label>
    ${dateChips(prefill.dates)}
    <div class="two">
      <label class="field"><span>Fecha</span><input type="date" name="date" value="${esc(t.date || '')}"></label>
      <div class="field"><span>Hora (con aviso)</span>${timeField('name="time"', t.time || '')}</div>
    </div>
    <div class="field"><span>Prioridad</span><div class="seg">${PRIOS.map(([k, label]) =>
      `<label><input type="radio" name="priority" value="${k}" ${Number(t.priority) === k ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div></div>
    <label class="field"><span>Asignatura</span><select name="subjectId">${subjectOptions(t.subjectId, { allowNone: true })}</select></label>
    <label class="field"><span>Repetir</span><select name="repeat">
      ${[['none', 'No se repite'], ['daily', 'Cada día'], ['weekly', 'Cada semana'], ['monthly', 'Cada mes']].map(([k, l]) =>
        `<option value="${k}" ${rep.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <div class="repeat-days chips" ${rep.type === 'weekly' ? '' : 'hidden'}>${DIAS_CORTOS.map((d, i) =>
      `<label class="chip-check"><input type="checkbox" name="rd${i + 1}" ${(rep.days || []).includes(i + 1) ? 'checked' : ''}><span>${d}</span></label>`).join('')}</div>
    <fieldset><legend>Pasos</legend>
      <div class="dyn-list">${(t.subtasks || []).map(subtaskRow).join('')}</div>
      <button type="button" class="btn small" data-act="add-sub">${icon('plus')} Añadir paso</button>
    </fieldset>
    <label class="field"><span>Notas</span><textarea name="notes" rows="2">${esc(t.notes || '')}</textarea></label>
    ${t.link ? `<input type="hidden" name="link" value="${esc(t.link)}"><a class="btn small" href="${esc(t.link)}" target="_blank" rel="noopener">${icon('mail')} Abrir correo</a>` : ''}
    ${prefill.mailId ? `<input type="hidden" name="__mail" value="${esc(prefill.mailId)}">` : ''}
    ${id ? `<button type="button" class="btn danger block" data-act="item-delete" data-kind="tasks" data-id="${id}">Borrar tarea</button>` : ''}
  </form>`);
}

export function saveTask(form) {
  const d = formData(form);
  if (!d.title) { toast('Pon un título.'); return; }
  const id = form.dataset.id;
  const days = [1, 2, 3, 4, 5, 6, 7].filter((i) => d['rd' + i]);
  const subtasks = readRows(form, 'sub').filter((r) => r.text).map((r) => ({ id: r.id, text: r.text, done: false }));
  // las casillas de pasos se leen aparte (readRows lee value)
  form.querySelectorAll('[data-row="sub"]').forEach((row) => {
    const st = subtasks.find((x) => x.id === row.querySelector('[data-f="id"]').value);
    if (st) st.done = row.querySelector('[data-f="done"]').checked;
  });
  const repeat = { type: d.repeat, days: d.repeat === 'weekly' ? (days.length ? days : []) : [] };
  let date = d.date;
  if (repeat.type !== 'none' && !date) date = todayISO();
  const data = { title: d.title, date, time: d.time, priority: Number(d.priority) || 2, subjectId: d.subjectId,
    repeat, subtasks, notes: d.notes };
  if (d.link) data.link = d.link;
  update((s) => {
    if (id) Object.assign(s.tasks.find((x) => x.id === id), data);
    else s.tasks.push({ id: uid(), done: false, created: Date.now(), ...data });
  });
  closeSheet();
  toast('Tarea guardada');
}

// ================= Botón "+" =================

export function quickAdd() {
  openSheet(`<div class="quick">
    <h2>Añadir</h2>
    <button type="button" class="quick-btn" data-act="new-task">${icon('check')} Tarea</button>
    <button type="button" class="quick-btn" data-act="new-delivery">${icon('doc')} Entrega</button>
    <button type="button" class="quick-btn" data-act="new-exam">${icon('exam')} Examen</button>
  </div>`);
}
acts['quick-add'] = () => quickAdd();
acts['new-task'] = () => { closeSheet(); taskForm(); };
acts['new-delivery'] = () => { closeSheet(); deliveryForm(); };
acts['new-exam'] = () => { closeSheet(); examForm(); };
acts['new-subject'] = () => subjectForm();
acts['edit-subject'] = (el) => subjectForm(el.dataset.id);
acts['edit-exam'] = (el) => examForm(el.dataset.id);
acts['edit-delivery'] = (el) => deliveryForm(el.dataset.id);
acts['edit-task'] = (el) => taskForm(el.dataset.id);

// Guardado de cualquier formulario
document.addEventListener('submit', (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  if (form.querySelector('.hm.bad')) { toast('Revisa la hora: horas 0-23 y minutos 0-59.'); return; }
  const mailId = form.querySelector('[name="__mail"]')?.value;
  ({ subject: saveSubject, exam: saveExam, delivery: saveDelivery, task: saveTask })[form.dataset.form]?.(form);
  // Si se creó a partir de un correo y se guardó bien, el correo se quita de la lista
  if (mailId && !form.closest('.sheet-wrap.open')) hideMail(mailId, true);
});

export { topSheet };
