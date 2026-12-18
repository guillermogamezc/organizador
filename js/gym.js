// Lógica del gimnasio: días planificados, objetivo mensual y progreso.

import { monthDays, weekday, monthKey, todayISO, addMonths } from './dates.js';

export function isPlanned(s, iso) {
  return s.gym.days.includes(weekday(iso));
}

// Objetivo automático: días planificados del mes que no estén marcados como "fuera"
export function autoGoal(s, key) {
  return monthDays(key).filter((d) => isPlanned(s, d) && !s.gym.off[d]).length;
}

export function gymGoal(s, key) {
  const manual = s.gym.goals[key];
  return typeof manual === 'number' ? manual : autoGoal(s, key);
}

export function attendedCount(s, key) {
  return Object.keys(s.gym.attended).filter((d) => monthKey(d) === key).length;
}

// Al empezar un mes nuevo, guarda el objetivo del mes anterior para que el
// historial no cambie si luego modificas tus días de gimnasio.
export function freezePastGoals(s) {
  const current = monthKey(todayISO());
  const prev = addMonths(current, -1);
  const planBefore = s.gym.days.length && s.gym.planSince && s.gym.planSince < `${current}-01`;
  if (typeof s.gym.goals[prev] !== 'number' && (planBefore || attendedCount(s, prev))) {
    s.gym.goals[prev] = autoGoal(s, prev);
    return true;
  }
  return false;
}

export function historyMonths(s) {
  const current = monthKey(todayISO());
  const keys = new Set([
    ...Object.keys(s.gym.attended).map(monthKey),
    ...Object.keys(s.gym.goals),
  ]);
  return [...keys].filter((k) => k < current).sort().reverse();
}
