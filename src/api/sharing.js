// © 2026 Jorge Gómez Zardaín. Todos los derechos reservados. Software propietario; ver LICENSE.
/**
 * api/sharing.js - Compartir recuerdos con personas del círculo y recibir sus aportaciones.
 *
 * Una persona puede ver un recuerdo ajeno solo si se cumplen las tres cosas a la vez:
 *   1. el dueño lo ha marcado para ella (memory_shares),
 *   2. el dueño la tiene en su círculo conectada a su cuenta (circle_links), y
 *   3. ella ha aceptado participar en los recuerdos de ese dueño (circle_links.status = 'active').
 * Si cualquiera deja de cumplirse, el acceso se corta en el acto. El recuerdo sigue siendo del dueño:
 * los demás solo pueden añadir aportaciones (texto y/o fotos, vídeos y audios) que él también puede quitar.
 */
const fs = require('fs');
const db = require('../db');
require('./circle'); // crea las tablas de conexiones y de recuerdos compartidos
const { absPath } = require('./media');

const clean = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const fail = (res, error, status = 400) => res.status(status).json({ success: false, error });

db.exec(`
  CREATE TABLE IF NOT EXISTS memory_contribs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    memory_id INTEGER NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    text TEXT NOT NULL DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_contribs_memory ON memory_contribs(memory_id)');

const MAX_CONTRIBS_PER_USER = 50;

// ¿Puede esta persona ver este recuerdo? (dueño, o compartido con ella y con la conexión activa)
function canViewMemory(userId, memoryId) {
  const m = db.prepare('SELECT user_id FROM memories WHERE id = ?').get(memoryId);
  if (!m) return false;
  if (m.user_id === userId) return true;
  return !!db.prepare(`
    SELECT 1 FROM memory_shares s
    JOIN circle_links l ON l.owner_id = ? AND l.member_id = s.member_id AND l.status = 'active'
    WHERE s.memory_id = ? AND s.member_id = ?`).get(m.user_id, memoryId, userId);
}

const mediaRow = (x) => ({ id: x.id, kind: x.kind, mime: x.mime, original_name: x.original_name, duration_s: x.duration_s, url: `/api/media/${x.id}` });

// Aportaciones de un recuerdo, tal como las ve `viewerId`
function contribsOf(memoryId, viewerId, ownerId) {
  const rows = db.prepare(`
    SELECT c.id, c.user_id, c.text, c.created_at, u.name AS author_name, u.alias AS author_alias
    FROM memory_contribs c JOIN users u ON u.id = c.user_id
    WHERE c.memory_id = ? ORDER BY c.id`).all(memoryId);
  const media = db.prepare('SELECT id, kind, mime, original_name, duration_s, contrib_id FROM media WHERE memory_id = ? AND contrib_id IS NOT NULL ORDER BY id').all(memoryId);
  return rows.map(c => ({
    id: c.id, text: c.text, created_at: c.created_at,
    author_name: c.author_name, author_alias: c.author_alias,
    mine: c.user_id === viewerId,
    can_delete: c.user_id === viewerId || ownerId === viewerId,
    media: media.filter(x => x.contrib_id === c.id).map(mediaRow)
  }));
}

// Con quién comparte el dueño este recuerdo (ids de su círculo, solo conexiones activas)
function sharedCircleIds(memoryId, ownerId) {
  return db.prepare(`
    SELECT p.id FROM memory_shares s
    JOIN circle_links l ON l.owner_id = ? AND l.member_id = s.member_id AND l.status = 'active'
    JOIN circle_people p ON p.id = l.circle_person_id
    WHERE s.memory_id = ?`).all(ownerId, memoryId).map(r => r.id);
}

// PUT /api/memories/:id/shares  { circle_ids: [...] }
// Solo cuenta lo marcado entre las conexiones activas; las no activas no se tocan.
function setShares(req, res) {
  const mem = db.prepare('SELECT id FROM memories WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!mem) return fail(res, 'Memoria no encontrada', 404);
  const want = new Set((Array.isArray((req.body || {}).circle_ids) ? req.body.circle_ids : []).map(Number));
  const active = db.prepare(`
    SELECT l.member_id, p.id AS circle_id FROM circle_links l
    JOIN circle_people p ON p.id = l.circle_person_id
    WHERE l.owner_id = ? AND l.status = 'active'`).all(req.user.id);
  db.transaction(() => {
    const add = db.prepare('INSERT OR IGNORE INTO memory_shares (memory_id, member_id) VALUES (?, ?)');
    const del = db.prepare('DELETE FROM memory_shares WHERE memory_id = ? AND member_id = ?');
    active.forEach(a => (want.has(a.circle_id) ? add : del).run(mem.id, a.member_id));
  })();
  res.json({ success: true, data: { circle_ids: sharedCircleIds(mem.id, req.user.id) } });
}

// GET /api/shared  -> recuerdos que otras personas han compartido conmigo
function listShared(req, res) {
  const rows = db.prepare(`
    SELECT m.id, m.user_id, m.title, m.content, m.date_happened, m.date_end, m.date_precision, m.place,
           m.event_type, m.category, m.tags, m.mood, m.senses, u.name AS owner_name, u.alias AS owner_alias
    FROM memory_shares s
    JOIN memories m ON m.id = s.memory_id
    JOIN circle_links l ON l.owner_id = m.user_id AND l.member_id = s.member_id AND l.status = 'active'
    JOIN users u ON u.id = m.user_id
    WHERE s.member_id = ? ORDER BY m.date_happened DESC, m.id DESC`).all(req.user.id);
  const data = rows.map(m => {
    let tags = [];
    try { tags = JSON.parse(m.tags || '[]'); } catch (e) { /* etiquetas dañadas: se ignoran */ }
    return {
      ...m, tags, shared: true,
      people: db.prepare('SELECT name, relation FROM memory_people WHERE memory_id = ? ORDER BY id').all(m.id),
      media: db.prepare('SELECT id, kind, mime, original_name, duration_s FROM media WHERE memory_id = ? AND contrib_id IS NULL ORDER BY id').all(m.id).map(mediaRow),
      contribs: contribsOf(m.id, req.user.id, m.user_id)
    };
  });
  res.json({ success: true, data });
}

// POST /api/memories/:id/contribs  { text, media_ids }
function addContrib(req, res) {
  const memoryId = Number(req.params.id);
  if (!canViewMemory(req.user.id, memoryId)) return fail(res, 'Memoria no encontrada', 404);
  const text = clean((req.body || {}).text, 2000);
  const mediaIds = (Array.isArray(req.body.media_ids) ? req.body.media_ids : []).map(Number).filter(Number.isInteger).slice(0, 10);
  if (!text && !mediaIds.length) return fail(res, 'Escribe algo o añade una foto, un vídeo o un audio');
  const mine = db.prepare('SELECT COUNT(*) AS c FROM memory_contribs WHERE memory_id = ? AND user_id = ?').get(memoryId, req.user.id).c;
  if (mine >= MAX_CONTRIBS_PER_USER) return fail(res, 'Has alcanzado el máximo de aportaciones en este recuerdo');

  const id = db.transaction(() => {
    const r = db.prepare('INSERT INTO memory_contribs (memory_id, user_id, text) VALUES (?, ?, ?)').run(memoryId, req.user.id, text);
    const link = db.prepare('UPDATE media SET memory_id = ?, contrib_id = ? WHERE id = ? AND user_id = ? AND memory_id IS NULL');
    mediaIds.forEach(mid => link.run(memoryId, r.lastInsertRowid, mid, req.user.id));
    return r.lastInsertRowid;
  })();
  const owner = db.prepare('SELECT user_id FROM memories WHERE id = ?').get(memoryId).user_id;
  res.status(201).json({ success: true, data: contribsOf(memoryId, req.user.id, owner).find(c => c.id === id) });
}

// DELETE /api/contribs/:id  (su autor, o el dueño del recuerdo)
function removeContrib(req, res) {
  const c = db.prepare('SELECT c.id, c.user_id, c.memory_id, m.user_id AS owner_id FROM memory_contribs c JOIN memories m ON m.id = c.memory_id WHERE c.id = ?').get(req.params.id);
  if (!c || (c.user_id !== req.user.id && c.owner_id !== req.user.id)) return fail(res, 'Aportación no encontrada', 404);
  // Si quien pide borrar es otra persona sin acceso ya, tampoco debe poder (solo el autor o el dueño llegan aquí)
  const files = db.prepare('SELECT file_path FROM media WHERE contrib_id = ?').all(c.id);
  db.transaction(() => {
    db.prepare('DELETE FROM media WHERE contrib_id = ?').run(c.id);
    db.prepare('DELETE FROM memory_contribs WHERE id = ?').run(c.id);
  })();
  files.forEach(f => { try { fs.unlinkSync(absPath(f.file_path)); } catch (e) { /* ya no existía */ } });
  res.json({ success: true });
}

module.exports = { canViewMemory, contribsOf, sharedCircleIds, setShares, listShared, addContrib, removeContrib };
