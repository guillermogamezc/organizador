// Piezas de interfaz reutilizables: escapar texto, hojas inferiores, avisos y confirmaciones.

export const acts = {}; // acciones por nombre: acts[nombre](elemento, evento)

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function icon(name, cls = '') {
  return `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

// ---------- Hoja inferior (formularios y detalles) ----------

let sheetStack = [];

export function openSheet(html, { onClose, wide = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet-bg" data-act="close-sheet"></div>
    <div class="sheet ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
      <div class="sheet-grab"></div>${html}</div>`;
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  sheetStack.push({ wrap, onClose });
  const first = wrap.querySelector('[autofocus]');
  if (first) setTimeout(() => first.focus(), 250);
  return wrap.querySelector('.sheet');
}

export function closeSheet() {
  const top = sheetStack.pop();
  if (!top) return;
  top.wrap.classList.remove('open');
  setTimeout(() => top.wrap.remove(), 220);
  top.onClose?.();
}

export function closeAllSheets() {
  while (sheetStack.length) closeSheet();
}

export function topSheet() {
  return sheetStack.length ? sheetStack[sheetStack.length - 1].wrap.querySelector('.sheet') : null;
}

acts['close-sheet'] = () => closeSheet();

// ---------- Avisos pequeños abajo (con "Deshacer") ----------

let toastTimer = null;
export function toast(msg, { undo } = {}) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Deshacer</button>' : ''}`;
  if (undo) el.querySelector('button').onclick = () => { undo(); el.classList.remove('show'); };
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), undo ? 5000 : 2500);
}

// ---------- Confirmación ----------

export function confirmBox(text, { ok = 'Aceptar', danger = false } = {}) {
  return new Promise((resolve) => {
    const sheet = openSheet(`<div class="confirm">
      <p>${esc(text)}</p>
      <div class="row-btns">
        <button type="button" class="btn" data-c="0">Cancelar</button>
        <button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-c="1">${esc(ok)}</button>
      </div></div>`, { onClose: () => resolve(false) });
    sheet.querySelectorAll('[data-c]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const v = b.dataset.c === '1';
        resolve(v);
        closeSheet();
      };
    });
  });
}

// Lee un formulario a un objeto
export function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value.trim();
  }
  return out;
}

export function parseGrade(v) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  return isNaN(n) ? null : Math.max(0, Math.min(10, n));
}

// ---------- Deslizar filas (tareas) ----------
// Deslizar a la derecha = completar, a la izquierda = borrar
export function enableSwipe(root, { right, left }) {
  root.querySelectorAll('.swipe').forEach((row) => {
    let x0 = 0; let y0 = 0; let dx = 0; let active = false; let locked = null;
    const inner = row.querySelector('.swipe-inner');
    row.addEventListener('touchstart', (e) => {
      const t = e.touches[0];
      x0 = t.clientX; y0 = t.clientY; dx = 0; active = true; locked = null;
      inner.style.transition = 'none';
    }, { passive: true });
    row.addEventListener('touchmove', (e) => {
      if (!active) return;
      const t = e.touches[0];
      const ddx = t.clientX - x0; const ddy = t.clientY - y0;
      if (locked == null && (Math.abs(ddx) > 8 || Math.abs(ddy) > 8)) locked = Math.abs(ddx) > Math.abs(ddy) ? 'x' : 'y';
      if (locked !== 'x') return;
      dx = ddx;
      inner.style.transform = `translateX(${dx}px)`;
      row.classList.toggle('sw-right', dx > 0);
      row.classList.toggle('sw-left', dx < 0);
    }, { passive: true });
    row.addEventListener('touchend', () => {
      if (!active) return;
      active = false;
      inner.style.transition = '';
      inner.style.transform = '';
      const id = row.dataset.id;
      if (locked === 'x' && dx > 90) right?.(id);
      else if (locked === 'x' && dx < -90) left?.(id);
      if (locked === 'x' && Math.abs(dx) > 10) row.dataset.swiped = '1';
      setTimeout(() => { delete row.dataset.swiped; row.classList.remove('sw-right', 'sw-left'); }, 300);
    });
  });
}

// ---------- Hora en dos casillas (hh : mm) ----------
// attr: 'name="time"' o 'data-f="start"' o 'data-change="gym-time"' para el campo oculto que guarda "HH:MM"
export function timeField(attr, value = '', { label = 'Hora' } = {}) {
  const [h, m] = value ? value.split(':') : ['', ''];
  return `<span class="hm" role="group" aria-label="${esc(label)}">
    <input class="hh" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" placeholder="hh" value="${esc(h)}" aria-label="Horas">
    <b>:</b>
    <input class="mm" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" placeholder="mm" value="${esc(m)}" aria-label="Minutos">
    <input type="hidden" ${attr} value="${esc(value)}">
  </span>`;
}

function syncHM(box, { fire = false } = {}) {
  const hh = box.querySelector('.hh');
  const mm = box.querySelector('.mm');
  const hidden = box.querySelector('input[type=hidden]');
  let h = hh.value.replace(/\D/g, '');
  let m = mm.value.replace(/\D/g, '');
  let v = '';
  let bad = false;
  if (h !== '' || m !== '') {
    if (h === '') h = '0';
    if (m === '') m = '0';
    const hn = Number(h); const mn = Number(m);
    bad = hn > 23 || mn > 59;
    if (!bad) v = `${String(hn).padStart(2, '0')}:${String(mn).padStart(2, '0')}`;
  }
  box.classList.toggle('bad', bad);
  const changed = hidden.value !== v;
  if (!bad) hidden.value = v;
  if (fire && changed && !bad) hidden.dispatchEvent(new Event('change', { bubbles: true }));
}

document.addEventListener('input', (e) => {
  const box = e.target.closest('.hm');
  if (!box) return;
  e.target.value = e.target.value.replace(/\D/g, '').slice(0, 2);
  if (e.target.classList.contains('hh') && e.target.value.length === 2) box.querySelector('.mm').focus();
  syncHM(box);
});
document.addEventListener('focusout', (e) => {
  const box = e.target.closest?.('.hm');
  if (!box) return;
  const t = e.target;
  if ((t.classList.contains('hh') || t.classList.contains('mm')) && t.value.length === 1) t.value = t.value.padStart(2, '0');
  if (t.classList.contains('mm') && t.value === '' && box.querySelector('.hh').value !== '') t.value = '00';
  syncHM(box, { fire: true });
});
// Al tocar una casilla de hora, se selecciona lo que hay para escribir encima
document.addEventListener('focusin', (e) => {
  if (e.target.matches?.('.hm .hh, .hm .mm')) setTimeout(() => e.target.select(), 0);
});
