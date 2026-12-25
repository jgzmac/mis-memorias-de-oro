// © 2026 Jorge Gómez Zardaín. Todos los derechos reservados. Software propietario; ver LICENSE.
/**
 * auth.js - Cuentas de usuario: registro, entrada, salida y protección de rutas.
 * Sesiones con cookie HttpOnly; en la BD solo se guarda el hash del token.
 */

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');

const COOKIE_NAME = 'mmo_session';
const SESSION_DAYS = 30;
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

// Intentos fallidos en memoria: suficiente para un piloto de un solo servidor
const failedLogins = new Map();

// ===== Política de contraseñas "típica" =====
function validatePassword(password, email) {
  if (typeof password !== 'string' || password.length < 8) {
    return 'La contraseña debe tener al menos 8 caracteres';
  }
  if (password.length > 72) return 'La contraseña no puede superar los 72 caracteres';
  if (!/[a-z]/.test(password)) return 'La contraseña debe incluir una minúscula';
  if (!/[A-Z]/.test(password)) return 'La contraseña debe incluir una mayúscula';
  if (!/[0-9]/.test(password)) return 'La contraseña debe incluir un número';
  if (email && password.toLowerCase().includes(email.split('@')[0].toLowerCase()) && email.split('@')[0].length >= 4) {
    return 'La contraseña no puede contener tu correo';
  }
  return null;
}

function validEmail(email) {
  return typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// El identificador de acceso puede ser un correo o un alias. Se guarda en la columna `email`
// (única y ya indexada) para no migrar la tabla ni tocar las cuentas existentes; un alias nunca lleva "@".
const ALIAS_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;
function validIdentifier(id) { return validEmail(id) || ALIAS_RE.test(id); }
const IDENTIFIER_ERROR = 'Escribe un correo válido o un alias de 3 a 30 caracteres (letras, números, punto, guion o guion bajo)';

// ===== Sesiones =====
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(sha256(token), userId, expires.toISOString());
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie',
    `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${secure}`);
}

function readToken(req) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE_NAME) return v.join('=');
  }
  return null;
}

function publicUser(u) {
  return { id: u.id, email: u.email, name: u.name, alias: u.alias || null };
}

// ===== Middleware =====
function requireAuth(req, res, next) {
  const token = readToken(req);
  if (token) {
    const row = db.prepare(`
      SELECT u.id, u.email, u.name, u.alias, s.expires_at
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`).get(sha256(token));
    if (row && new Date(row.expires_at) > new Date()) {
      req.user = publicUser(row);
      return next();
    }
  }
  res.status(401).json({ success: false, error: 'Debes iniciar sesión' });
}

// ===== Rutas =====
async function register(req, res) {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const name = String(req.body.name || '').trim();
    const password = req.body.password;
    const birth = String(req.body.birth_date || '').trim().slice(0, 10);
    const place = String(req.body.birth_place || '').trim().slice(0, 120);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(birth) || isNaN(Date.parse(birth)) || birth < '1850-01-01') return res.status(400).json({ success: false, error: 'Indica tu fecha de nacimiento' });
    if (birth > new Date().toISOString().slice(0, 10)) return res.status(400).json({ success: false, error: 'La fecha de nacimiento no puede ser futura' });
    if (!name || name.length > 80) return res.status(400).json({ success: false, error: 'Indica tu nombre' });
    if (req.body.accept_terms !== true) return res.status(400).json({ success: false, error: 'Para crear la cuenta debes aceptar las condiciones de uso y la política de privacidad' });
    if (!validIdentifier(email)) return res.status(400).json({ success: false, error: IDENTIFIER_ERROR });
    const pwError = validatePassword(password, email);
    if (pwError) return res.status(400).json({ success: false, error: pwError });

    if (db.prepare('SELECT id FROM users WHERE email = ? OR alias = ?').get(email, email)) {
      return res.status(409).json({ success: false, error: email.includes('@') ? 'Ya existe una cuenta con ese correo' : 'Ese alias ya está en uso' });
    }

    const hash = await bcrypt.hash(password, 10);
    // Con alias como identificador, ese mismo alias es el público para compartir
    const result = db.prepare('INSERT INTO users (email, name, password_hash, birth_date, birth_place, terms_accepted_at, alias) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(email, name, hash, birth, place || null, new Date().toISOString(), email.includes('@') ? null : email);

    createSession(res, result.lastInsertRowid);
    res.status(201).json({ success: true, data: { id: result.lastInsertRowid, email, name } });
  } catch (err) {
    console.error('Error en register:', err.message);
    res.status(500).json({ success: false, error: 'No se pudo crear la cuenta' });
  }
}

async function login(req, res) {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const key = `${req.ip}|${email}`;

    const rec = failedLogins.get(key);
    if (rec && rec.count >= MAX_FAILED_LOGINS && Date.now() < rec.until) {
      return res.status(429).json({ success: false, error: `Demasiados intentos. Espera ${LOCK_MINUTES} minutos` });
    }

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    // Se compara siempre contra un hash para no revelar si el correo existe
    const hash = user ? user.password_hash : '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidi';
    const ok = await bcrypt.compare(password, hash);

    if (!user || !ok) {
      const count = (rec && Date.now() < (rec.until || 0) ? rec.count : 0) + 1;
      failedLogins.set(key, { count, until: Date.now() + LOCK_MINUTES * 60000 });
      return res.status(401).json({ success: false, error: 'Correo o contraseña incorrectos' });
    }

    failedLogins.delete(key);
    createSession(res, user.id);
    res.json({ success: true, data: publicUser(user) });
  } catch (err) {
    console.error('Error en login:', err.message);
    res.status(500).json({ success: false, error: 'No se pudo iniciar sesión' });
  }
}

function logout(req, res) {
  const token = readToken(req);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
  res.json({ success: true });
}

function me(req, res) {
  res.json({ success: true, data: req.user });
}

// Cambiar nombre
function updateName(req, res) {
  const name = String((req.body || {}).name || '').trim();
  if (!name || name.length > 80) return res.status(400).json({ success: false, error: 'Indica tu nombre (máximo 80 caracteres)' });
  db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, req.user.id);
  res.json({ success: true, data: { ...req.user, name } });
}

// Alias público para compartir recuerdos. Solo lo eligen las cuentas con correo
// (las que entran con alias ya lo tienen y no cambia, porque es su identificador de acceso).
function updateAlias(req, res) {
  const alias = String((req.body || {}).alias || '').trim().toLowerCase().replace(/^@/, '');
  if (!req.user.email.includes('@')) return res.status(400).json({ success: false, error: 'Tu alias es el que usas para entrar y no se puede cambiar' });
  if (!ALIAS_RE.test(alias)) return res.status(400).json({ success: false, error: 'El alias debe tener de 3 a 30 caracteres (letras, números, punto, guion o guion bajo)' });
  if (db.prepare('SELECT id FROM users WHERE (alias = ? OR email = ?) AND id != ?').get(alias, alias, req.user.id)) {
    return res.status(409).json({ success: false, error: 'Ese alias ya está en uso' });
  }
  db.prepare('UPDATE users SET alias = ? WHERE id = ?').run(alias, req.user.id);
  res.json({ success: true, data: { ...req.user, alias } });
}

// Cambiar contraseña: exige la actual; cierra las demás sesiones abiertas (otros dispositivos)
async function changePassword(req, res) {
  try {
    const { current, next } = req.body || {};
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!(await bcrypt.compare(String(current || ''), user.password_hash))) {
      return res.status(400).json({ success: false, error: 'La contraseña actual no es correcta' });
    }
    const pwError = validatePassword(next, user.email);
    if (pwError) return res.status(400).json({ success: false, error: pwError });
    if (next === current) return res.status(400).json({ success: false, error: 'La nueva contraseña debe ser distinta de la actual' });

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await bcrypt.hash(next, 10), user.id);
    const keep = readToken(req);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(user.id, sha256(keep || ''));
    res.json({ success: true });
  } catch (err) {
    console.error('Error en changePassword:', err.message);
    res.status(500).json({ success: false, error: 'No se pudo cambiar la contraseña' });
  }
}

// ===== Recuperar contraseña =====
// Dos pasos: (1) identificador + fecha de nacimiento -> se plantea un recuerdo al azar;
// (2) fecha exacta de ese recuerdo + otro dato (lugar o persona) + contraseña nueva.
// Los retos y los fallos viven en memoria: suficiente para un piloto de un solo servidor.
const RECOVER_MIN = 10;
const recoverChallenges = new Map();
const recoverFails = new Map();

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
// Coincide si es igual o uno contiene al otro ("Sevilla" vs "Sevilla, España"), con un mínimo de 3 letras
function looseMatch(answer, expected) {
  const a = fold(answer), e = fold(expected);
  if (a.length < 3 || !e) return false;
  return a === e || e.includes(a) || a.includes(e);
}

function recoverLocked(key) {
  const rec = recoverFails.get(key);
  return !!rec && rec.count >= MAX_FAILED_LOGINS && Date.now() < rec.until;
}
function recoverFail(key) {
  const rec = recoverFails.get(key);
  const count = (rec && Date.now() < rec.until ? rec.count : 0) + 1;
  recoverFails.set(key, { count, until: Date.now() + LOCK_MINUTES * 60000 });
}
const LOCKED_MSG = `Demasiados intentos. Espera ${LOCK_MINUTES} minutos`;
const MISMATCH_MSG = 'Los datos no coinciden';

function recoverStart(req, res) {
  try {
    const id = String((req.body || {}).email || '').trim().toLowerCase();
    const birth = String((req.body || {}).birth_date || '').trim().slice(0, 10);
    const key = `${req.ip}|${id}`;
    if (recoverLocked(key)) return res.status(429).json({ success: false, error: LOCKED_MSG });

    const user = db.prepare('SELECT id, birth_date FROM users WHERE email = ?').get(id);
    if (!user || !user.birth_date || user.birth_date !== birth) {
      recoverFail(key);
      return res.status(400).json({ success: false, error: MISMATCH_MSG });
    }

    // Recuerdos con día exacto y otro dato comprobable (lugar o alguna persona)
    const rows = db.prepare(`SELECT id, title, date_happened, place FROM memories
      WHERE user_id = ? AND date_precision = 'day' AND date_happened IS NOT NULL AND date_happened != ''`).all(user.id);
    const candidates = rows.map(m => {
      if (m.place && fold(m.place).length >= 3) return { m, ask: 'place', expected: m.place };
      const p = db.prepare("SELECT name FROM memory_people WHERE memory_id = ? AND length(trim(name)) >= 3 ORDER BY id LIMIT 1").get(m.id);
      return p ? { m, ask: 'person', expected: p.name } : null;
    }).filter(Boolean);
    if (!candidates.length) {
      return res.status(400).json({ success: false, error: 'No hay recuerdos con fecha exacta y lugar o persona con los que comprobar tu identidad. Pide ayuda a quien administra la app.' });
    }

    const pick = candidates[crypto.randomInt(candidates.length)];
    const token = crypto.randomBytes(24).toString('hex');
    recoverChallenges.set(token, { userId: user.id, key, date: pick.m.date_happened, ask: pick.ask, expected: pick.expected, until: Date.now() + RECOVER_MIN * 60000 });
    res.json({ success: true, data: { token, title: pick.m.title, ask: pick.ask } });
  } catch (err) {
    console.error('Error en recoverStart:', err.message);
    res.status(500).json({ success: false, error: 'No se pudo iniciar la recuperación' });
  }
}

async function recoverFinish(req, res) {
  try {
    const { token, date, extra, password } = req.body || {};
    const ch = recoverChallenges.get(String(token || ''));
    if (!ch || Date.now() > ch.until) {
      recoverChallenges.delete(String(token || ''));
      return res.status(400).json({ success: false, error: 'La comprobación ha caducado. Vuelve a empezar' });
    }
    if (recoverLocked(ch.key)) return res.status(429).json({ success: false, error: LOCKED_MSG });

    // Un solo intento por reto: si falla, hay que empezar de nuevo (y sale otro recuerdo)
    recoverChallenges.delete(token);
    if (String(date || '').trim() !== ch.date || !looseMatch(extra, ch.expected)) {
      recoverFail(ch.key);
      return res.status(400).json({ success: false, error: MISMATCH_MSG + '. Vuelve a empezar' });
    }
    const user = db.prepare('SELECT id, email FROM users WHERE id = ?').get(ch.userId);
    const pwError = validatePassword(password, user.email);
    if (pwError) {
      // La identidad ya está demostrada: se conserva el reto para que corrija solo la contraseña
      recoverChallenges.set(token, { ...ch, until: Date.now() + RECOVER_MIN * 60000 });
      return res.status(400).json({ success: false, error: pwError, keep: true });
    }

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await bcrypt.hash(password, 10), user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    recoverChallenges.delete(token);
    recoverFails.delete(ch.key);
    for (const k of failedLogins.keys()) if (k.endsWith('|' + user.email)) failedLogins.delete(k);
    res.json({ success: true });
  } catch (err) {
    console.error('Error en recoverFinish:', err.message);
    res.status(500).json({ success: false, error: 'No se pudo restablecer la contraseña' });
  }
}

// Limpieza de sesiones caducadas al arrancar
db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());

module.exports = { requireAuth, register, login, logout, me, validatePassword, updateName, updateAlias, changePassword, recoverStart, recoverFinish };
