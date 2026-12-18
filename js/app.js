// Arranque de la app: carga datos, pinta pantallas y conecta eventos.

import { loadState, subscribe, state, update } from './store.js';
import { acts, closeAllSheets, toast } from './ui.js';
import './forms.js';
import { view, renderHoy, renderUni, renderTareas, renderGym, renderCorreo, renderAjustes, bindCommon } from './views.js';
import { handleRedirect, loadUserEmail } from './google.js';
import { syncStatus, onSyncStatus, runSync, dataChanged, autoSyncOnOpen } from './sync.js';
import { freezePastGoals } from './gym.js';
import { unseenCount } from './gmail.js';
import { todayISO } from './dates.js';

window.APP_VERSION = '1.1.0';

const TABS = [
  ['hoy', 'Hoy', 'sun'],
  ['uni', 'Uni', 'book'],
  ['tareas', 'Tareas', 'check'],
  ['gym', 'Gimnasio', 'gym'],
  ['correo', 'Correo', 'mail'],
];
const RENDER = { hoy: renderHoy, uni: renderUni, tareas: renderTareas, gym: renderGym, correo: renderCorreo, ajustes: renderAjustes };

const main = document.getElementById('view');
const tabbar = document.getElementById('tabbar');
const fab = document.getElementById('fab');

function render() {
  main.innerHTML = RENDER[view.tab]();
  bindCommon(main);
  const unseen = unseenCount();
  tabbar.innerHTML = TABS.map(([k, label, ic]) => `<button type="button" class="${view.tab === k ? 'on' : ''}" data-act="tab" data-tab="${k}">
    <svg class="ic"><use href="#i-${ic}"/></svg><span>${label}</span>${k === 'correo' && unseen ? `<i class="badge-dot">${unseen}</i>` : ''}</button>`).join('');
  fab.hidden = !['hoy', 'uni', 'tareas'].includes(view.tab);
}
window.rerender = render;

acts.tab = (el) => {
  const t = el.dataset.tab;
  if (view.tab === t) {
    if (t === 'hoy') view.day = todayISO();
    if (t === 'uni') view.subject = null;
  }
  view.tab = t;
  closeAllSheets();
  render();
  window.scrollTo(0, 0);
};

// Un solo "escuchador" de toques para toda la app
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  if (el.closest('.swipe')?.dataset.swiped) return;
  const fn = acts[el.dataset.act];
  if (fn) {
    e.preventDefault();
    Promise.resolve(fn(el, e)).catch((err) => { console.error(err); toast('Error: ' + err.message); });
  }
});

// Deslizar en "Hoy" para cambiar de día
let sx = 0; let sy = 0; let sOk = false;
main.addEventListener('touchstart', (e) => {
  sOk = view.tab === 'hoy' && !e.target.closest('.swipe, .chips, input, .status');
  sx = e.touches[0].clientX; sy = e.touches[0].clientY;
}, { passive: true });
main.addEventListener('touchend', (e) => {
  if (!sOk) return;
  const dx = e.changedTouches[0].clientX - sx;
  const dy = e.changedTouches[0].clientY - sy;
  if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 2) acts[dx < 0 ? 'day-next' : 'day-prev']();
});

async function boot() {
  await loadState();

  // Guarda el objetivo del gimnasio del mes pasado (historial estable)
  if (freezePastGoals(state)) update(() => {}, { dataChanged: false });

  subscribe((info) => {
    render();
    if (info.data) dataChanged();
  });
  onSyncStatus(() => render());

  const back = handleRedirect();
  if (back?.returnTab) view.tab = back.returnTab;
  render();

  if (back?.error) {
    syncStatus.needsAuth = true;
    if (!back.silent) toast(back.error === 'access_denied' ? 'No se dio permiso a Google.' : 'No se pudo conectar con Google.');
    render();
  } else if (back?.then) {
    try {
      await loadUserEmail();
      toast('Conectado con Google');
    } catch (e) { console.error(e); }
    runSync();
  } else {
    autoSyncOnOpen();
  }

  // Al volver a la app después de un rato, refresca
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (Date.now() - hiddenAt > 10 * 60 * 1000) {
      if (view.tab === 'hoy') view.day = todayISO();
      render();
      if (!syncStatus.running) autoSyncOnOpen();
    }
  });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW', e));
  }
}

boot();
