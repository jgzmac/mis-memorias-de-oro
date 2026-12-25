// © 2026 Jorge Gómez Zardaín. Todos los derechos reservados. Software propietario; ver LICENSE.
/**
 * api/attach.js - Varios archivos por recuerdo: subir un archivo sin analizarlo y quitar adjuntos.
 * El análisis con IA solo se hace para el archivo con el que nace el recuerdo; el resto se adjuntan tal cual.
 */
const fs = require('fs');
const multer = require('multer');
const db = require('../db');
const { AUDIO_TYPES, absPath, registerMedia } = require('./media');
const { IMAGE_TYPES, VIDEO_TYPES } = require('./visual');

const MAX_FILE = 300 * 1024 * 1024;
const MAX_PER_MEMORY = 30;

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE, files: 1, fields: 5 } }).single('file');

function receive(req, res, next) {
  upload(req, res, (err) => {
    if (!err) return next();
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'El archivo es demasiado grande (máximo 300 MB)' : 'No se pudo recibir el archivo';
    res.status(400).json({ success: false, error: msg });
  });
}

// POST /api/media/upload  (file, [memory_id], [kind], [duration])
// Con memory_id (un recuerdo propio) se adjunta al momento; sin él queda pendiente de confirmar.
function uploadMedia(req, res) {
  const f = req.file;
  if (!f) return res.status(400).json({ success: false, error: 'Falta el archivo' });
  const mime = String(f.mimetype || '').split(';')[0].toLowerCase();
  let kind = null, ext = null;
  if (IMAGE_TYPES[mime]) { kind = 'image'; ext = IMAGE_TYPES[mime]; }
  else if (mime === 'video/webm') { kind = req.body.kind === 'audio' ? 'audio' : 'video'; ext = '.webm'; }
  else if (VIDEO_TYPES[mime]) { kind = 'video'; ext = VIDEO_TYPES[mime]; }
  else if (AUDIO_TYPES[mime]) { kind = 'audio'; ext = AUDIO_TYPES[mime]; }
  if (!kind) return res.status(400).json({ success: false, error: 'Formato no admitido. Prueba con una foto JPG/PNG, un vídeo MP4/MOV o un audio MP3/M4A/WAV.' });

  let memoryId = null;
  if (req.body.memory_id) {
    const m = db.prepare('SELECT id FROM memories WHERE id = ? AND user_id = ?').get(Number(req.body.memory_id), req.user.id);
    if (!m) return res.status(404).json({ success: false, error: 'Memoria no encontrada' });
    const n = db.prepare('SELECT COUNT(*) AS c FROM media WHERE memory_id = ? AND contrib_id IS NULL').get(m.id).c;
    if (n >= MAX_PER_MEMORY) return res.status(400).json({ success: false, error: `Un recuerdo admite hasta ${MAX_PER_MEMORY} archivos` });
    memoryId = m.id;
  }
  const duration = parseFloat(req.body.duration) || null;
  const id = registerMedia({ userId: req.user.id, kind, mime, originalName: f.originalname, buffer: f.buffer, ext, durationS: kind === 'image' ? null : duration });
  if (memoryId) db.prepare('UPDATE media SET memory_id = ? WHERE id = ?').run(memoryId, id);
  res.status(201).json({ success: true, data: { id, kind, mime, original_name: String(f.originalname || '').slice(0, 200), duration_s: duration, url: `/api/media/${id}`, memory_id: memoryId } });
}

// DELETE /api/memories/:id/media/:mid  (el dueño quita un archivo de su recuerdo)
function removeMedia(req, res) {
  const m = db.prepare('SELECT m.* FROM media m JOIN memories r ON r.id = m.memory_id WHERE m.id = ? AND m.memory_id = ? AND r.user_id = ? AND m.user_id = ? AND m.contrib_id IS NULL')
    .get(req.params.mid, req.params.id, req.user.id, req.user.id);
  if (!m) return res.status(404).json({ success: false, error: 'Archivo no encontrado' });
  db.prepare('DELETE FROM media WHERE id = ?').run(m.id);
  try { fs.unlinkSync(absPath(m.file_path)); } catch (e) { /* ya no existía */ }
  res.json({ success: true });
}

module.exports = { receive, uploadMedia, removeMedia };
