// © 2026 Jorge Gómez Zardaín. Todos los derechos reservados. Software propietario; ver LICENSE.
/**
 * db.js - Inicialización de base de datos SQLite
 */

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const os = require('os');

// La BD vive en data/ (ignorada por git) para que sobreviva a reinicios.
// DB_PATH permite sobrescribirla (tests, despliegues) sin tocar el código.
const DEFAULT_DB_PATH = path.join(__dirname, '..', 'data', 'memorias.db');
const DB_PATH = process.env.DB_PATH || DEFAULT_DB_PATH;

function openDatabase(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  return new Database(dbPath);
}

let db;
let activePath = DB_PATH;
try {
  db = openDatabase(DB_PATH);
} catch (err) {
  // Último recurso (p. ej. sandbox sin permisos de escritura): usar tmp,
  // avisando claramente porque estos datos NO son persistentes.
  activePath = path.join(os.tmpdir(), 'memorias.db');
  console.warn(`⚠️  No se pudo abrir ${DB_PATH} (${err.message}). Usando ${activePath}: los datos se perderán al reiniciar.`);
  db = openDatabase(activePath);
}

// WAL mejora la concurrencia y reduce el riesgo de corrupción ante cierres bruscos,
// pero algunos sistemas de archivos (carpetas montadas en sandbox/red) no lo
// soportan: en ese caso seguimos con el modo de journal por defecto.
try {
  db.pragma('journal_mode = WAL');
} catch (err) {
  console.warn(`⚠️  WAL no disponible (${err.message}); usando journal por defecto.`);
}

console.log(`📁 Base de datos: ${activePath}`);

// Habilitar claves foráneas
db.pragma('foreign_keys = ON');

// Crear tablas
function initializeDatabase() {
  // Tabla de memorias
  db.exec(`
    CREATE TABLE IF NOT EXISTS memories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      date_happened DATE,
      category TEXT DEFAULT 'General',
      tags TEXT DEFAULT '[]',
      mood TEXT DEFAULT 'neutral',
      is_public BOOLEAN DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Tabla de fotos (para futuro)
  db.exec(`
    CREATE TABLE IF NOT EXISTS photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      memory_id INTEGER NOT NULL,
      file_path TEXT NOT NULL,
      description TEXT,
      uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (memory_id) REFERENCES memories(id) ON DELETE CASCADE
    )
  `);

  // Cuentas de usuario y sesiones
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // Cada recuerdo pertenece a un usuario (migración para bases ya existentes)
  const cols = db.prepare('PRAGMA table_info(memories)').all().map(c => c.name);
  if (!cols.includes('user_id')) {
    db.exec('ALTER TABLE memories ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE CASCADE');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_memories_user ON memories(user_id)');

  // Datos extraídos de audio/foto/vídeo: periodo, lugar y tipo de recuerdo
  for (const [col, type] of [['date_end', 'TEXT'], ['place', 'TEXT'], ['event_type', 'TEXT'], ['date_precision', 'TEXT']]) {
    if (!cols.includes(col)) db.exec(`ALTER TABLE memories ADD COLUMN ${col} ${type}`);
  }

  // Sensaciones opcionales (lo que sonaba, olía o sabía): un solo texto libre, también buscable
  if (!cols.includes('senses')) db.exec('ALTER TABLE memories ADD COLUMN senses TEXT');
  // Versión previa con tres columnas: se unen en el campo único y se conservan los datos
  const old = ['sense_music', 'sense_smell', 'sense_taste'].filter(c => cols.includes(c));
  if (old.length) {
    const rows = db.prepare(`SELECT id, ${old.join(', ')} FROM memories WHERE senses IS NULL`).all();
    const upd = db.prepare('UPDATE memories SET senses = ? WHERE id = ?');
    rows.forEach(r => { const t = old.map(c => r[c]).filter(Boolean).join(', '); if (t) upd.run(t, r.id); });
  }

  // Personas que participan en un recuerdo y relación con el usuario
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_people (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      memory_id INTEGER NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      relation TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (memory_id) REFERENCES memories(id) ON DELETE CASCADE
    )
  `);
  db.exec('CREATE INDEX IF NOT EXISTS idx_people_memory ON memory_people(memory_id)');

  // Material audiovisual. memory_id vacío = subido pero aún sin confirmar
  db.exec(`
    CREATE TABLE IF NOT EXISTS media (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      memory_id INTEGER,
      kind TEXT NOT NULL,
      mime TEXT NOT NULL,
      original_name TEXT,
      file_path TEXT NOT NULL,
      size INTEGER,
      duration_s REAL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (memory_id) REFERENCES memories(id) ON DELETE CASCADE
    )
  `);
  db.exec('CREATE INDEX IF NOT EXISTS idx_media_memory ON media(memory_id)');

  // Perfil: nacimiento (punto de partida de la línea de vida)
  const ucols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  for (const col of ['birth_date', 'birth_place', 'photo_path']) {
    if (!ucols.includes(col)) db.exec(`ALTER TABLE users ADD COLUMN ${col} TEXT`);
  }
  // Preferencia: ocultar la edad del usuario en toda la app
  if (!ucols.includes('hide_age')) db.exec('ALTER TABLE users ADD COLUMN hide_age INTEGER DEFAULT 0');
  // Constancia de la aceptación de condiciones y privacidad al registrarse
  if (!ucols.includes('terms_accepted_at')) db.exec('ALTER TABLE users ADD COLUMN terms_accepted_at TEXT');

  // Alias público: es el nombre con el que otras personas te encuentran para compartir recuerdos.
  // Las cuentas creadas con alias ya lo tienen (se guardaba en `email`); las de correo lo eligen en Perfil.
  if (!ucols.includes('alias')) db.exec('ALTER TABLE users ADD COLUMN alias TEXT');
  db.exec("UPDATE users SET alias = email WHERE alias IS NULL AND instr(email, '@') = 0");
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_alias ON users(alias) WHERE alias IS NOT NULL');

  // Los archivos que aporta otra persona a un recuerdo compartido cuelgan de su aportación (contrib_id);
  // los del propio dueño no tienen contrib_id.
  const mcols = db.prepare('PRAGMA table_info(media)').all().map(c => c.name);
  if (!mcols.includes('contrib_id')) db.exec('ALTER TABLE media ADD COLUMN contrib_id INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS idx_media_contrib ON media(contrib_id)');

  // Etapas de la vida: escolar, profesional o residencia (varias del mismo tipo, con huecos si hace falta)
  db.exec(`
    CREATE TABLE IF NOT EXISTS life_stages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      place TEXT NOT NULL DEFAULT '',
      start_date TEXT NOT NULL,
      end_date TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);
  db.exec('CREATE INDEX IF NOT EXISTS idx_stages_user ON life_stages(user_id)');

  console.log('✅ Base de datos SQLite inicializada');
}

initializeDatabase();

module.exports = db;
