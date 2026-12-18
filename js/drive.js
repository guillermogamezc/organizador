// Copia de seguridad en una carpeta oculta de tu Google Drive (solo la ve esta app).

import { api } from './google.js';
import { state, update } from './store.js';

const FILE_NAME = 'organizador-copia.json';

async function findFile() {
  const q = encodeURIComponent(`name='${FILE_NAME}'`);
  const data = await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)`);
  return data.files?.[0] || null;
}

export function backupPayload() {
  const copy = JSON.parse(JSON.stringify(state));
  // Datos que se pueden volver a descargar: no hace falta guardarlos
  copy.gcache = { events: [], fetchedAt: 0, calendars: copy.gcache.calendars || [] };
  copy.mail = { items: [], seen: {}, fetchedAt: 0, labelId: '' };
  copy.savedAt = new Date().toISOString();
  return copy;
}

export async function backupToDrive() {
  const body = JSON.stringify(backupPayload());
  const existing = await findFile();
  if (existing) {
    await api(`https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=media`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body,
    });
  } else {
    const boundary = 'org' + Math.random().toString(36).slice(2);
    const meta = JSON.stringify({ name: FILE_NAME, parents: ['appDataFolder'] });
    const multipart =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
      `--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
    await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart,
    });
  }
  update((s) => { s.lastBackup = Date.now(); }, { dataChanged: false });
}

export async function readDriveBackup() {
  const f = await findFile();
  if (!f) return null;
  const data = await api(`https://www.googleapis.com/drive/v3/files/${f.id}?alt=media`);
  return { data, modifiedTime: f.modifiedTime };
}
