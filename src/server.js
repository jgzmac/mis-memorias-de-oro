// © 2026 Jorge Gómez Zardaín. Todos los derechos reservados. Software propietario; ver LICENSE.
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');

const {
  createMemory,
  listMemories,
  getMemory,
  updateMemory,
  deleteMemory,
  getStats
} = require('./api/handlers');
const { requireAuth, register, login, logout, me, updateName, updateAlias, changePassword, recoverStart, recoverFinish } = require('./auth');
const { serveMedia, discardMedia } = require('./api/media');
const { receive, analyzeAudio, getJob } = require('./api/audio');
const { putPhoto, getPhoto, deletePhoto, getProfile, updateProfile, listStages, createStage, updateStage, deleteStage, getHistory } = require('./api/life');
const visual = require('./api/visual');
const circle = require('./api/circle');
const summaryApi = require('./api/summary');
const share = require('./api/share');
const sharing = require('./api/sharing');
const attach = require('./api/attach');
const vision = require('./providers/vision');
const provider = require('./providers');

const app = express();
const PORT = process.env.PORT || 3001;

// ===== MIDDLEWARE =====
app.use(cors({ origin: false }));
app.use(bodyParser.json({ limit: '700kb' }));
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '../public')));

// ===== HEALTH CHECK =====
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    server: '✅ Running',
    database: '✅ SQLite Local',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'development'
  });
});

// La versión se lee de package.json para que la app nunca muestre una distinta a la real
app.get('/api/version', (req, res) => res.json({ version: require('../package.json').version }));

// ===== CUENTAS DE USUARIO =====
app.post('/api/auth/register', register);
app.post('/api/auth/login', login);
app.post('/api/auth/logout', logout);
app.post('/api/auth/recover/start', recoverStart);
app.post('/api/auth/recover/finish', recoverFinish);
app.get('/api/auth/me', requireAuth, me);
app.put('/api/auth/name', requireAuth, updateName);
app.put('/api/auth/alias', requireAuth, updateAlias);
app.put('/api/auth/password', requireAuth, changePassword);

// ===== API ROUTES - MEMORIAS =====

// POST - Crear memoria
app.post('/api/memories', requireAuth, createMemory);

// GET - Listar memorias (con filtros)
app.get('/api/memories', requireAuth, listMemories);

// GET - Estadísticas
app.get('/api/stats', requireAuth, getStats);

// GET - Detalle de una memoria
app.get('/api/memories/:id', requireAuth, getMemory);

// PUT - Actualizar memoria
app.put('/api/memories/:id', requireAuth, updateMemory);

// DELETE - Eliminar memoria
app.delete('/api/memories/:id', requireAuth, deleteMemory);

// ===== ARCHIVOS Y ANÁLISIS DE AUDIO =====
app.post('/api/audio/analyze', requireAuth, receive, analyzeAudio);
app.get('/api/audio/jobs/:id', requireAuth, getJob);
app.post('/api/visual/analyze', requireAuth, visual.receive, visual.analyze);
app.get('/api/media/:id', requireAuth, serveMedia);
app.delete('/api/media/:id', requireAuth, discardMedia);
// Varios archivos por recuerdo: subir sin analizar y quitar
app.post('/api/media/upload', requireAuth, attach.receive, attach.uploadMedia);
app.delete('/api/memories/:id/media/:mid', requireAuth, attach.removeMedia);

app.get('/api/places', (req, res) => res.json(require('./data/places.json')));

// ===== LÍNEA DE VIDA =====
app.get('/api/profile', requireAuth, getProfile);
app.put('/api/profile', requireAuth, updateProfile);
app.put('/api/profile/photo', requireAuth, putPhoto);
app.get('/api/profile/photo', requireAuth, getPhoto);
app.delete('/api/profile/photo', requireAuth, deletePhoto);
app.get('/api/stages', requireAuth, listStages);
app.post('/api/stages', requireAuth, createStage);
app.put('/api/stages/:id', requireAuth, updateStage);
app.delete('/api/stages/:id', requireAuth, deleteStage);
app.get('/api/history', requireAuth, getHistory);

// ===== CÍRCULO DE PERSONAS =====
app.get('/api/circle', requireAuth, circle.list);
app.post('/api/circle', requireAuth, circle.create);
app.put('/api/circle/:id', requireAuth, circle.update);
app.delete('/api/circle/:id', requireAuth, circle.remove);
// Invitaciones recibidas: "me han añadido al círculo, ¿quiero participar en sus recuerdos?"
app.get('/api/circle/invitations', requireAuth, circle.incoming);
app.put('/api/circle/invitations/:id', requireAuth, circle.respond);

// ===== RECUERDOS COMPARTIDOS CON EL CÍRCULO =====
app.put('/api/memories/:id/shares', requireAuth, sharing.setShares);
app.get('/api/shared', requireAuth, sharing.listShared);
app.post('/api/memories/:id/contribs', requireAuth, sharing.addContrib);
app.delete('/api/contribs/:id', requireAuth, sharing.removeContrib);

// ===== RESUMEN DE VIDA =====
app.get('/api/summary/styles', requireAuth, (req, res) => res.json({ success: true, data: summaryApi.styles() }));
app.post('/api/summary', requireAuth, summaryApi.summary);

// ===== COMPARTIR (enlace secreto) =====
app.post('/api/share', requireAuth, share.create);
app.get('/api/share', requireAuth, share.list);
app.delete('/api/share/:token', requireAuth, share.remove);
app.get('/c/:token', share.page);
app.get('/c/:token/media/:id', share.media);

// ===== FALLBACK PARA SPA =====
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// ===== INICIAR SERVIDOR =====
app.listen(PORT, () => {
  console.log(`🚀 Servidor ejecutándose en http://localhost:${PORT}`);
  console.log(`💾 Base de datos: SQLite Local`);
  // Descargar/cargar el motor de voz en segundo plano para que el primer audio no espere
  provider.warmUp();
  vision.warmUp();
});
