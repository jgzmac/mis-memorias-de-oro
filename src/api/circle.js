// © 2026 Jorge Gómez Zardaín. Todos los derechos reservados. Software propietario; ver LICENSE.
/**
 * api/circle.js - "Círculo de personas": familia y amistades del usuario.
 * Nombre, parentesco y fecha de nacimiento son opcionales (basta con uno de los dos primeros).
 *
 * Conexión entre cuentas: si al añadir una persona se indica su alias, se le envía una invitación
 * ("pending"). Solo cuando ella la acepta ("active") se pueden compartir recuerdos con ella.
 * Ella puede retirarse en cualquier momento ("declined") y quien invita puede quitarla del círculo:
 * en ambos casos deja de ver lo compartido al instante.
 */
const db = require('../db');

db.exec(`
  CREATE TABLE IF NOT EXISTS circle_people (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT '',
    relation TEXT NOT NULL DEFAULT '',
    birth_date TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_circle_user ON circle_people(user_id)');

// owner_id invita (dueño de los recuerdos); member_id decide si quiere participar en ellos
db.exec(`
  CREATE TABLE IF NOT EXISTS circle_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    circle_person_id INTEGER REFERENCES circle_people(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    responded_at DATETIME,
    UNIQUE (owner_id, member_id)
  )
`);
// Si desaparece la conexión, desaparece también lo que se había compartido por ella
db.exec(`
  CREATE TABLE IF NOT EXISTS memory_shares (
    memory_id INTEGER NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (memory_id, member_id)
  )
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_shares_member ON memory_shares(member_id)');
db.exec(`
  CREATE TRIGGER IF NOT EXISTS trg_link_removed AFTER DELETE ON circle_links
  BEGIN
    DELETE FROM memory_shares WHERE member_id = OLD.member_id
      AND memory_id IN (SELECT id FROM memories WHERE user_id = OLD.owner_id);
  END
`);

const ALIAS_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;
// Freno a quien prueba alias al azar para descubrir cuentas: 20 fallos por hora y usuario
const missTries = new Map();
function tooManyMisses(userId) {
  const r = missTries.get(userId);
  return !!r && Date.now() < r.until && r.count >= 20;
}
function addMiss(userId) {
  const r = missTries.get(userId);
  const live = r && Date.now() < r.until;
  missTries.set(userId, { count: (live ? r.count : 0) + 1, until: live ? r.until : Date.now() + 3600 * 1000 });
}

const clean = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const fail = (res, error, status = 400) => res.status(status).json({ success: false, error });
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

function isRealDate(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return y >= 1850 && dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function read(b) {
  const name = clean(b.name, 80), relation = clean(b.relation, 60), birth = clean(b.birth_date, 10);
  const alias = clean(b.alias, 31).toLowerCase().replace(/^@/, '');
  if (alias && !ALIAS_RE.test(alias)) return { error: 'El alias no es válido (3 a 30 caracteres: letras, números, punto, guion o guion bajo)' };
  if (!name && !relation) return { error: 'Escribe al menos un nombre o un parentesco' };
  if (birth && !isRealDate(birth)) return { error: 'La fecha de nacimiento no es válida' };
  if (birth && birth > new Date().toISOString().slice(0, 10)) return { error: 'La fecha de nacimiento no puede ser futura' };
  return { value: { name, relation, birth_date: birth || null }, alias: b.alias === undefined ? undefined : alias };
}

function list(req, res) {
  res.json({ success: true, data: db.prepare(`
    SELECT p.id, p.name, p.relation, p.birth_date, l.status AS link_status, u.alias AS alias
    FROM circle_people p
    LEFT JOIN circle_links l ON l.circle_person_id = p.id AND l.owner_id = p.user_id
    LEFT JOIN users u ON u.id = l.member_id
    WHERE p.user_id = ? ORDER BY p.name COLLATE NOCASE, p.id`).all(req.user.id) });
}

// Conecta (o desconecta) una persona del círculo con la cuenta de ese alias. Devuelve un mensaje de error o null.
function applyAlias(userId, personId, alias) {
  const cur = db.prepare('SELECT l.id, u.alias FROM circle_links l JOIN users u ON u.id = l.member_id WHERE l.circle_person_id = ? AND l.owner_id = ?').get(personId, userId);
  if (cur && cur.alias === alias) return null;
  if (!alias) { if (cur) db.prepare('DELETE FROM circle_links WHERE id = ?').run(cur.id); return null; }
  if (tooManyMisses(userId)) return 'Demasiados alias que no existen. Inténtalo más tarde';
  const target = db.prepare('SELECT id FROM users WHERE alias = ?').get(alias);
  if (!target) { addMiss(userId); return 'No encuentro a nadie con ese alias. Pídele que lo mire en su Perfil'; }
  if (target.id === userId) return 'Ese alias es el tuyo';
  const dup = db.prepare('SELECT circle_person_id FROM circle_links WHERE owner_id = ? AND member_id = ? AND circle_person_id != ?').get(userId, target.id, personId);
  if (dup) return 'Ese alias ya está conectado a otra persona de tu círculo';
  if (cur) db.prepare('DELETE FROM circle_links WHERE id = ?').run(cur.id);
  db.prepare('INSERT OR IGNORE INTO circle_links (owner_id, member_id, circle_person_id) VALUES (?, ?, ?)').run(userId, target.id, personId);
  return null;
}

function create(req, res) {
  const { error, value, alias } = read(req.body || {});
  if (error) return fail(res, error);
  if (db.prepare('SELECT COUNT(*) AS c FROM circle_people WHERE user_id = ?').get(req.user.id).c >= 500) return fail(res, 'Has alcanzado el máximo de personas');
  // Evita duplicados por nombre (al aceptar propuestas desde un recuerdo)
  if (value.name) {
    const dup = db.prepare('SELECT id, name FROM circle_people WHERE user_id = ?').all(req.user.id).find(p => norm(p.name) === norm(value.name));
    if (dup) return fail(res, `${value.name} ya está en tu círculo`, 409);
  }
  // Se valida el alias antes de crear nada, para no dejar a medias a una persona sin conexión
  if (alias) {
    const t = db.prepare('SELECT id FROM users WHERE alias = ?').get(alias);
    if (!t) { addMiss(req.user.id); return fail(res, 'No encuentro a nadie con ese alias. Pídele que lo mire en su Perfil'); }
    if (t.id === req.user.id) return fail(res, 'Ese alias es el tuyo');
    if (db.prepare('SELECT 1 FROM circle_links WHERE owner_id = ? AND member_id = ?').get(req.user.id, t.id)) return fail(res, 'Ese alias ya está conectado a otra persona de tu círculo', 409);
    if (tooManyMisses(req.user.id)) return fail(res, 'Demasiados alias que no existen. Inténtalo más tarde');
  }
  const r = db.prepare('INSERT INTO circle_people (user_id, name, relation, birth_date) VALUES (?, ?, ?, ?)').run(req.user.id, value.name, value.relation, value.birth_date);
  if (alias) applyAlias(req.user.id, r.lastInsertRowid, alias);
  res.status(201).json({ success: true, data: { id: r.lastInsertRowid, ...value } });
}

function update(req, res) {
  const cur = db.prepare('SELECT id FROM circle_people WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!cur) return fail(res, 'Persona no encontrada', 404);
  const { error, value, alias } = read(req.body || {});
  if (error) return fail(res, error);
  if (alias !== undefined) { const e = applyAlias(req.user.id, cur.id, alias); if (e) return fail(res, e); }
  db.prepare('UPDATE circle_people SET name = ?, relation = ?, birth_date = ? WHERE id = ? AND user_id = ?').run(value.name, value.relation, value.birth_date, cur.id, req.user.id);
  res.json({ success: true, data: { id: cur.id, ...value } });
}

function remove(req, res) {
  db.prepare('DELETE FROM circle_links WHERE circle_person_id = ? AND owner_id = ?').run(req.params.id, req.user.id);
  const r = db.prepare('DELETE FROM circle_people WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  if (!r.changes) return fail(res, 'Persona no encontrada', 404);
  res.json({ success: true });
}

// ===== Invitaciones recibidas: "alguien me ha añadido a su círculo" =====
function incoming(req, res) {
  res.json({ success: true, data: db.prepare(`
    SELECT l.id, l.status, l.created_at, u.name AS owner_name, u.alias AS owner_alias, p.relation AS relation
    FROM circle_links l JOIN users u ON u.id = l.owner_id
    LEFT JOIN circle_people p ON p.id = l.circle_person_id
    WHERE l.member_id = ? ORDER BY l.id DESC`).all(req.user.id) });
}

// PUT /api/circle/invitations/:id  { action: 'accept' | 'decline' }
// "decline" también sirve para retirarse después de haber aceptado; "accept" para volver a participar.
function respond(req, res) {
  const action = (req.body || {}).action;
  if (action !== 'accept' && action !== 'decline') return fail(res, 'Acción no válida');
  const l = db.prepare('SELECT id FROM circle_links WHERE id = ? AND member_id = ?').get(req.params.id, req.user.id);
  if (!l) return fail(res, 'Invitación no encontrada', 404);
  db.prepare("UPDATE circle_links SET status = ?, responded_at = CURRENT_TIMESTAMP WHERE id = ?").run(action === 'accept' ? 'active' : 'declined', l.id);
  res.json({ success: true });
}

module.exports = { list, create, update, remove, incoming, respond };
