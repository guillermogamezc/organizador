// Gmail: solo lectura de los correos con la etiqueta elegida (por defecto "Uni").

import { state, update } from './store.js';
import { api } from './google.js';
import { MESES, MESES_CORTOS, toISO, todayISO } from './dates.js';

const BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class LabelMissingError extends Error {}

async function labelId() {
  const name = (state.settings.gmailLabel || 'Uni').trim().toLowerCase();
  const data = await api(`${BASE}/labels`);
  const lbl = (data.labels || []).find((l) => l.name.toLowerCase() === name);
  if (!lbl) throw new LabelMissingError(`No existe la etiqueta "${state.settings.gmailLabel}" en tu Gmail.`);
  return lbl.id;
}

function header(msg, name) {
  return (msg.payload?.headers || []).find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
}

function parseFrom(from) {
  const m = from.match(/^\s*"?([^"<]*)"?\s*<([^>]+)>/);
  if (m) return { name: m[1].trim() || m[2], email: m[2].trim().toLowerCase() };
  return { name: from, email: from.trim().toLowerCase() };
}

export async function fetchMail() {
  const id = await labelId();
  const list = await api(`${BASE}/messages?labelIds=${encodeURIComponent(id)}&maxResults=30`);
  const ids = (list.messages || []).map((m) => m.id);
  const known = new Map(state.mail.items.map((m) => [m.id, m]));
  const items = [];
  // Se piden los correos de 5 en 5
  for (let i = 0; i < ids.length; i += 5) {
    const chunk = await Promise.all(ids.slice(i, i + 5).map(async (mid) => {
      if (known.has(mid)) return known.get(mid);
      const msg = await api(`${BASE}/messages/${mid}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`);
      const from = parseFrom(header(msg, 'From'));
      return {
        id: msg.id,
        threadId: msg.threadId,
        subject: header(msg, 'Subject') || '(sin asunto)',
        fromName: from.name,
        fromEmail: from.email,
        date: Number(msg.internalDate) || Date.now(),
        snippet: decodeEntities(msg.snippet || ''),
      };
    }));
    items.push(...chunk);
  }
  update((s) => {
    const firstTime = !s.mail.fetchedAt;
    s.mail.items = items;
    s.mail.labelId = id;
    s.mail.fetchedAt = Date.now();
    // La primera vez no se marcan como nuevos los correos antiguos
    if (firstTime) for (const m of items) s.mail.seen[m.id] = true;
    // Limpia "vistos" que ya no están en la lista
    const keep = new Set(items.map((m) => m.id));
    for (const k of Object.keys(s.mail.seen)) if (!keep.has(k)) delete s.mail.seen[k];
    s.mail.hidden = s.mail.hidden || {};
    for (const k of Object.keys(s.mail.hidden)) if (!keep.has(k)) delete s.mail.hidden[k];
  }, { dataChanged: false });
}

export function unseenCount() {
  const hidden = state.mail.hidden || {};
  return state.mail.items.filter((m) => !state.mail.seen[m.id] && !hidden[m.id]).length;
}

export function gmailLink(m) {
  return `https://mail.google.com/mail/u/0/#all/${m.threadId || m.id}`;
}

function b64(data) {
  const s = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(s, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}

function decodeEntities(s) {
  const t = document.createElement('textarea');
  t.innerHTML = s;
  return t.value;
}

function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
  doc.querySelectorAll('p,div,li,tr').forEach((b) => b.append('\n'));
  return (doc.body?.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

export async function fetchBody(id) {
  const msg = await api(`${BASE}/messages/${id}?format=full`);
  let plain = '';
  let html = '';
  (function walk(part) {
    if (!part) return;
    if (part.mimeType === 'text/plain' && part.body?.data && !plain) plain = b64(part.body.data);
    else if (part.mimeType === 'text/html' && part.body?.data && !html) html = b64(part.body.data);
    (part.parts || []).forEach(walk);
  })(msg.payload);
  return (plain || (html ? htmlToText(html) : decodeEntities(msg.snippet || ''))).trim();
}

// ---------- Detección de fechas en el texto ----------

const MONTH_WORDS = {};
MESES.forEach((m, i) => { MONTH_WORDS[m] = i; });
MESES_CORTOS.forEach((m, i) => { MONTH_WORDS[m] = i; });
MONTH_WORDS.sept = 8;
MONTH_WORDS.setiembre = 8;

const monthAlt = Object.keys(MONTH_WORDS).sort((a, b) => b.length - a.length).join('|');
const RE_LONG = new RegExp(`\\b(\\d{1,2})\\s+de\\s+(${monthAlt})\\.?(?:\\s+(?:de|del)\\s+(\\d{4}))?`, 'gi');
const RE_SHORT = /\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/g;
const RE_TIME = /(?:a\s+las\s+|hasta\s+las\s+|antes\s+de\s+las\s+)?\b([01]?\d|2[0-3])(?:[:.h](\d{2})|\s*h\b)/i;

function fixYear(month, day, year, ref) {
  if (year) {
    year = Number(year);
    if (year < 100) year += 2000;
    return new Date(year, month, day);
  }
  // Sin año: la fecha más cercana que no sea muy pasada respecto al correo
  const r = new Date(ref);
  let d = new Date(r.getFullYear(), month, day);
  if (d < new Date(r.getFullYear(), r.getMonth(), r.getDate() - 14)) d = new Date(r.getFullYear() + 1, month, day);
  return d;
}

function findTime(text, from) {
  const near = text.slice(from, from + 45);
  const m = near.match(RE_TIME);
  if (!m) return '';
  return `${String(m[1]).padStart(2, '0')}:${m[2] || '00'}`;
}

export function detectDates(text, receivedAt = Date.now()) {
  const found = [];
  const add = (d, idx, len) => {
    if (isNaN(d)) return;
    const iso = toISO(d);
    const time = findTime(text, idx + len);
    if (!found.some((f) => f.date === iso)) found.push({ date: iso, time, idx });
  };
  for (const m of text.matchAll(RE_LONG)) {
    const day = Number(m[1]);
    const month = MONTH_WORDS[m[2].toLowerCase()];
    if (day >= 1 && day <= 31 && month != null) add(fixYear(month, day, m[3], receivedAt), m.index, m[0].length);
  }
  for (const m of text.matchAll(RE_SHORT)) {
    const day = Number(m[1]);
    const month = Number(m[2]) - 1;
    // Evita confundir horas (10.30) o versiones con fechas
    if (day < 1 || day > 31 || month < 0 || month > 11) continue;
    if (!m[3] && /[.:]/.test(m[0]) && Number(m[2]) > 12) continue;
    if (!m[3] && m[0].includes('.')) continue;
    add(fixYear(month, day, m[3], receivedAt), m.index, m[0].length);
  }
  const today = todayISO();
  return found
    .filter((f) => f.date >= today)
    .sort((a, b) => a.idx - b.idx)
    .slice(0, 5);
}

export function subjectForEmail(email) {
  if (!email) return null;
  const e = email.toLowerCase();
  return state.subjects.find((s) => (s.email || '').toLowerCase().trim() === e) || null;
}

// Quitar un correo de la lista de la app (en Gmail no se toca)
export function hideMail(id, hide = true) {
  update((s) => {
    s.mail.hidden = s.mail.hidden || {};
    if (hide) { s.mail.hidden[id] = true; s.mail.seen[id] = true; } else delete s.mail.hidden[id];
  }, { dataChanged: false });
}
