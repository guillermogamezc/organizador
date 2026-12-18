// Lógica de tareas: completar (con repetición), ordenar y agrupar.

import { state, update } from './store.js';
import { todayISO, addDays, nextWeekdayAfter, addOneMonth } from './dates.js';
import { toast } from './ui.js';

export function nextDate(t) {
  const base = t.date || todayISO();
  const r = t.repeat || { type: 'none' };
  let next = base;
  const step = () => {
    if (r.type === 'daily') next = addDays(next, 1);
    else if (r.type === 'weekly') next = r.days?.length ? nextWeekdayAfter(next, r.days) : addDays(next, 7);
    else if (r.type === 'monthly') next = addOneMonth(next);
  };
  step();
  // Si estaba muy atrasada, salta hasta hoy o después
  const today = todayISO();
  let guard = 0;
  while (next < today && guard++ < 400) step();
  return next;
}

export function toggleTask(id) {
  const t = state.tasks.find((x) => x.id === id);
  if (!t) return;
  const before = JSON.parse(JSON.stringify(t));
  const repeats = t.repeat && t.repeat.type !== 'none';
  update(() => {
    if (t.done) { t.done = false; t.doneAt = null; return; }
    if (repeats) {
      t.date = nextDate(t);
      (t.subtasks || []).forEach((s) => { s.done = false; });
    } else {
      t.done = true;
      t.doneAt = Date.now();
    }
  });
  if (!before.done) {
    toast(repeats ? 'Hecha · siguiente programada' : 'Tarea hecha', {
      undo: () => update(() => Object.assign(t, before)),
    });
  }
}

export function deleteTask(id) {
  const idx = state.tasks.findIndex((x) => x.id === id);
  if (idx < 0) return;
  const removed = state.tasks[idx];
  update((s) => { s.tasks.splice(idx, 1); });
  toast('Tarea borrada', { undo: () => update((s) => { s.tasks.splice(idx, 0, removed); }) });
}

export function toggleSubtask(taskId, subId) {
  update((s) => {
    const st = s.tasks.find((x) => x.id === taskId)?.subtasks?.find((x) => x.id === subId);
    if (st) st.done = !st.done;
  }, { dataChanged: false });
}

export function sortTasks(list) {
  return list.slice().sort((a, b) =>
    (a.date || '9999').localeCompare(b.date || '9999') ||
    (a.priority || 2) - (b.priority || 2) ||
    (a.time || '99').localeCompare(b.time || '99') ||
    a.title.localeCompare(b.title, 'es'));
}

export function groupTasks(tasks, ref = todayISO()) {
  const pending = tasks.filter((t) => !t.done);
  return {
    overdue: sortTasks(pending.filter((t) => t.date && t.date < ref)),
    today: sortTasks(pending.filter((t) => t.date === ref)),
    upcoming: sortTasks(pending.filter((t) => t.date && t.date > ref)),
    nodate: sortTasks(pending.filter((t) => !t.date)),
    done: tasks.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)),
  };
}
