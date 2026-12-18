// Organizador · widget para Scriptable (iPhone)
// Lee los calendarios "Organizador · ..." que la app crea en tu Google Calendar.
// Tamaño pequeño: resumen del día. Tamaño mediano: siguiente clase + lo próximo + gimnasio.

const CAL = {
  uni: 'Organizador · Uni',
  tasks: 'Organizador · Tareas',
  gym: 'Organizador · Gym',
};

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const DIAS_MIN = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const C = {
  bg: Color.dynamic(new Color('#ffffff'), new Color('#1c1c1e')),
  text: Color.dynamic(new Color('#1d1d1b'), new Color('#f2f2f2')),
  muted: Color.dynamic(new Color('#84827c'), new Color('#9a988f')),
  accent: Color.dynamic(new Color('#2f6fde'), new Color('#6c9ff2')),
  ok: Color.dynamic(new Color('#2f9e5b'), new Color('#4cc27a')),
  line: Color.dynamic(new Color('#e6e4de'), new Color('#3a3a3c')),
};

const now = new Date();
const startToday = new Date(now); startToday.setHours(0, 0, 0, 0);
const endToday = new Date(startToday); endToday.setDate(endToday.getDate() + 1);

const allCals = await Calendar.forEvents();
const byName = (n) => allCals.find((c) => c.title === n);
const uni = byName(CAL.uni);
const tasksCal = byName(CAL.tasks);
const gymCal = byName(CAL.gym) || byName('Organizador · Gimnasio');
const isIn = (ev, cal) => cal && ev.calendar.identifier === cal.identifier;

const todayEvents = await CalendarEvent.between(startToday, endToday, allCals);

const clases = todayEvents.filter((e) => isIn(e, uni) && e.title.startsWith('Clase ·'));
const tareas = todayEvents.filter((e) => isIn(e, tasksCal));
const isGymDone = (t) => /^✓ (Gym|Gimnasio)/.test(t);
const gymPlan = todayEvents.some((e) => isIn(e, gymCal) && (e.title === 'Gym' || e.title === 'Gimnasio'));
const gymDone = todayEvents.some((e) => isIn(e, gymCal) && isGymDone(e.title));

// Progreso del gimnasio en el mes
async function gymMonth() {
  if (!gymCal) return null;
  const m0 = new Date(now.getFullYear(), now.getMonth(), 1);
  const m1 = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const evs = await CalendarEvent.between(m0, m1, [gymCal]);
  const done = evs.filter((e) => isGymDone(e.title)).length;
  const goalEv = evs.find((e) => /Objetivo (gym|gimnasio)/i.test(e.title));
  const goal = goalEv ? Number((goalEv.title.match(/(\d+)\s*$/) || [])[1]) || 0 : 0;
  return { done, goal };
}

function hm(d) {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function relDay(d) {
  const a = new Date(d); a.setHours(0, 0, 0, 0);
  const n = Math.round((a - startToday) / 86400000);
  if (n <= 0) return 'hoy';
  if (n === 1) return 'mañana';
  if (n < 7) return DIAS_MIN[a.getDay()];
  return `${a.getDate()} ${MESES[a.getMonth()]}`;
}

function plural(n, s, p) { return `${n} ${n === 1 ? s : p}`; }

function addLine(stack, symbol, text, color = C.text, size = 13) {
  const row = stack.addStack();
  row.centerAlignContent();
  const img = row.addImage(SFSymbol.named(symbol).image);
  img.imageSize = new Size(size, size);
  img.tintColor = color;
  row.addSpacer(5);
  const t = row.addText(text);
  t.font = Font.mediumSystemFont(size);
  t.textColor = color;
  t.lineLimit = 1;
  return row;
}

const w = new ListWidget();
w.backgroundColor = C.bg;
w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
const family = config.widgetFamily || 'medium';

if (!uni && !tasksCal && !gymCal) {
  const t = w.addText('No encuentro los calendarios "Organizador". Revisa la guía (paso del widget).');
  t.font = Font.systemFont(12);
  t.textColor = C.muted;
} else if (family === 'small') {
  // ----- Pequeño: la cabecera -----
  const day = w.addText(DIAS[now.getDay()]);
  day.font = Font.semiboldSystemFont(13);
  day.textColor = C.accent;
  const num = w.addText(String(now.getDate()));
  num.font = Font.boldSystemFont(34);
  num.textColor = C.text;
  w.addSpacer(6);
  addLine(w, 'book', plural(clases.length, 'clase', 'clases'));
  w.addSpacer(3);
  addLine(w, 'checkmark.circle', plural(tareas.length, 'tarea', 'tareas'));
  w.addSpacer(3);
  if (gymPlan || gymDone) addLine(w, 'dumbbell', gymDone ? 'gym ✓' : 'gym', gymDone ? C.ok : C.text);
  else addLine(w, 'moon.zzz', 'descanso', C.muted);
} else {
  // ----- Mediano: dos columnas -----
  const row = w.addStack();
  row.layoutHorizontally();

  // Izquierda: "Ahora"
  const left = row.addStack();
  left.layoutVertically();
  const lt = left.addText('AHORA');
  lt.font = Font.semiboldSystemFont(11);
  lt.textColor = C.muted;
  left.addSpacer(4);
  const nextEv = todayEvents
    .filter((e) => !e.isAllDay && e.endDate > now && !isIn(e, tasksCal) && !isIn(e, gymCal) && !e.title.startsWith('Entrega'))
    .sort((a, b) => a.startDate - b.startDate)[0];
  if (nextEv) {
    const time = left.addText(nextEv.startDate <= now ? `Hasta ${hm(nextEv.endDate)}` : hm(nextEv.startDate));
    time.font = Font.boldSystemFont(20);
    time.textColor = C.text;
    const titleRow = left.addStack();
    titleRow.centerAlignContent();
    const bar = titleRow.addStack();
    bar.size = new Size(4, 14);
    bar.cornerRadius = 2;
    bar.backgroundColor = nextEv.calendar.color;
    titleRow.addSpacer(5);
    const tt = titleRow.addText(nextEv.title.replace(/^Clase · /, ''));
    tt.font = Font.semiboldSystemFont(14);
    tt.textColor = C.text;
    tt.lineLimit = 2;
    if (nextEv.location) {
      const loc = left.addText(nextEv.location);
      loc.font = Font.systemFont(12);
      loc.textColor = C.muted;
      loc.lineLimit = 1;
    }
  } else {
    const t = left.addText(clases.length ? 'Sin más clases hoy' : 'Sin clases');
    t.font = Font.semiboldSystemFont(15);
    t.textColor = C.muted;
  }
  left.addSpacer();

  row.addSpacer(10);
  const sep = row.addStack();
  sep.size = new Size(1, 110);
  sep.backgroundColor = C.line;
  row.addSpacer(10);

  // Derecha: "Lo próximo" + gimnasio
  const right = row.addStack();
  right.layoutVertically();
  const rt = right.addText('LO PRÓXIMO');
  rt.font = Font.semiboldSystemFont(11);
  rt.textColor = C.muted;
  right.addSpacer(4);
  let nextItem = null;
  if (uni) {
    const in30 = new Date(startToday); in30.setDate(in30.getDate() + 30);
    const evs = await CalendarEvent.between(startToday, in30, [uni]);
    nextItem = evs
      .filter((e) => (e.title.startsWith('Examen ·') || (e.title.startsWith('Entrega ·'))) && e.endDate >= now)
      .sort((a, b) => a.startDate - b.startDate)[0];
  }
  if (nextItem) {
    const it = right.addText(nextItem.title);
    it.font = Font.semiboldSystemFont(14);
    it.textColor = C.text;
    it.lineLimit = 2;
    const when = right.addText(relDay(nextItem.startDate) + (nextItem.isAllDay ? '' : ' ' + hm(nextItem.startDate)));
    when.font = Font.systemFont(12);
    when.textColor = C.accent;
  } else {
    const t = right.addText('Nada en 30 días');
    t.font = Font.systemFont(13);
    t.textColor = C.muted;
  }
  right.addSpacer();
  const g = await gymMonth();
  if (g && g.goal) {
    addLine(right, 'dumbbell', `${g.done}/${g.goal} este mes`, g.done >= g.goal ? C.ok : C.muted, 12);
  }
}

if (config.runsInWidget) {
  Script.setWidget(w);
} else {
  await w.presentMedium();
}
Script.complete();
