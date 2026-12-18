// Utilidades de fechas. Todas las fechas se guardan como texto "AAAA-MM-DD"
// y las horas como "HH:MM", en hora local del móvil.

export const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
export const DIAS_CORTOS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const pad = (n) => String(n).padStart(2, '0');

export function toISO(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function todayISO() {
  return toISO(new Date());
}

export function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

export function diffDays(a, b) {
  // días de a hasta b
  return Math.round((parseISO(b) - parseISO(a)) / 86400000);
}

// 1 = lunes ... 7 = domingo
export function weekday(iso) {
  const w = parseISO(iso).getDay();
  return w === 0 ? 7 : w;
}

export function nowHM() {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function monthKey(iso) {
  return iso.slice(0, 7);
}

export function addMonths(key, n) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function daysInMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export function monthDays(key) {
  const n = daysInMonth(key);
  const out = [];
  for (let i = 1; i <= n; i++) out.push(`${key}-${pad(i)}`);
  return out;
}

export function monthName(key) {
  const [y, m] = key.split('-').map(Number);
  return `${cap(MESES[m - 1])} ${y}`;
}

export function cap(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

// "Jueves 18 de diciembre"
export function formatLong(iso) {
  const d = parseISO(iso);
  return `${cap(DIAS[weekday(iso) - 1])} ${d.getDate()} de ${MESES[d.getMonth()]}`;
}

// "15 ene"
export function formatShort(iso) {
  const d = parseISO(iso);
  return `${d.getDate()} ${MESES_CORTOS[d.getMonth()]}`;
}

// "hoy", "mañana", "ayer", "jueves", "15 ene"
export function formatRelativeDay(iso, ref = todayISO()) {
  const n = diffDays(ref, iso);
  if (n === 0) return 'hoy';
  if (n === 1) return 'mañana';
  if (n === -1) return 'ayer';
  if (n > 1 && n < 7) return DIAS[weekday(iso) - 1];
  const d = parseISO(iso);
  const sameYear = d.getFullYear() === parseISO(ref).getFullYear();
  return sameYear ? formatShort(iso) : `${formatShort(iso)} ${d.getFullYear()}`;
}

export function formatRelative(iso, time, ref) {
  const day = formatRelativeDay(iso, ref);
  return time ? `${day} ${time}` : day;
}

// Siguiente fecha (después de iso) cuyo día de la semana esté en days (1-7)
export function nextWeekdayAfter(iso, days) {
  for (let i = 1; i <= 7; i++) {
    const c = addDays(iso, i);
    if (days.includes(weekday(c))) return c;
  }
  return addDays(iso, 7);
}

// Primera fecha >= iso que cae en el día de la semana wd
export function firstWeekdayOnOrAfter(iso, wd) {
  for (let i = 0; i < 7; i++) {
    const c = addDays(iso, i);
    if (weekday(c) === wd) return c;
  }
  return iso;
}

export function addOneMonth(iso) {
  const d = parseISO(iso);
  const day = d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const max = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(day, max));
  return toISO(t);
}

export function addMinutesHM(hm, mins) {
  const [h, m] = hm.split(':').map(Number);
  let t = h * 60 + m + mins;
  t = Math.max(0, Math.min(t, 23 * 60 + 59));
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
}

export function timeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid'; }
  catch { return 'Europe/Madrid'; }
}

// "2026-01-15" + "09:00" -> "2026-01-15T09:00:00"
export function localDateTime(iso, hm) {
  return `${iso}T${hm}:00`;
}
