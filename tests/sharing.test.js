// Prueba de extremo a extremo de v3.0.0: varios adjuntos, alias, invitaciones y recuerdos compartidos.
// Arranca el servidor con una base de datos temporal (no toca data/). Uso: node tests/sharing.test.js
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mct-'));
const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}`;
const srv = spawn('node', [path.join(__dirname, '..', 'src', 'server.js')], {
  env: { ...process.env, PORT, DB_PATH: path.join(tmp, 't.db'), UPLOAD_DIR: path.join(tmp, 'up') }, stdio: 'ignore'
});

class Client {
  constructor() { this.cookie = ''; }
  async req(method, url, body, form) {
    const headers = this.cookie ? { cookie: this.cookie } : {};
    let payload;
    if (form) payload = form; else if (body) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(BASE + url, { method, headers, body: payload });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  }
  get(u) { return this.req('GET', u); } post(u, b) { return this.req('POST', u, b); }
  put(u, b) { return this.req('PUT', u, b); } del(u) { return this.req('DELETE', u); }
  async upload(name, mime, bytes, extra = {}) {
    const f = new FormData(); f.append('file', new Blob([bytes], { type: mime }), name);
    Object.entries(extra).forEach(([k, v]) => f.append(k, String(v)));
    return this.req('POST', '/api/media/upload', null, f);
  }
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const WAV = Buffer.concat([Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x40\x1f\x00\x00\x80\x3e\x00\x00\x02\x00\x10\x00data\x00\x00\x00\x00', 'latin1')]);
let n = 0; const ok = (m) => console.log(`  ✓ ${++n}. ${m}`);

async function register(c, id, name) {
  const r = await c.post('/api/auth/register', { email: id, name, password: 'Clave1234x', birth_date: '1960-05-05', accept_terms: true });
  assert(r.body.success, `registro ${id}: ${JSON.stringify(r.body)}`);
}

async function main() {
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/api/health'); break; } catch (e) { await new Promise(r => setTimeout(r, 200)); } }
  const A = new Client(), B = new Client(), C = new Client(), E = new Client();
  await register(A, 'ana.gz', 'Ana'); await register(B, 'beto.gz', 'Beto'); await register(C, 'carla.gz', 'Carla');
  await register(E, 'eva@example.com', 'Eva');

  // ---- 1. Varios adjuntos ----
  const mem = (await A.post('/api/memories', { title: 'Verano', content: 'Playa con la familia', date_happened: '2000-08-01' })).body.data;
  const u1 = await A.upload('a.png', 'image/png', PNG, { memory_id: mem.id });
  const u2 = await A.upload('b.png', 'image/png', PNG, { memory_id: mem.id });
  const u3 = await A.upload('c.wav', 'audio/wav', WAV, { memory_id: mem.id });
  assert(u1.body.success && u2.body.success && u3.body.success, JSON.stringify(u3.body));
  let got = (await A.get('/api/memories/' + mem.id)).body.data;
  assert.strictEqual(got.media.length, 3); ok('un recuerdo admite 3 adjuntos (2 fotos + audio)');
  assert.strictEqual((await A.upload('x.exe', 'application/x-msdownload', Buffer.from('MZ'))).status, 400); ok('formato no admitido se rechaza');
  const pend = (await A.upload('p.png', 'image/png', PNG)).body.data;
  const mem2 = (await A.post('/api/memories', { title: 'Dos fotos', content: 'x', media_ids: [pend.id, u1.body.data.id] })).body.data;
  assert.strictEqual(mem2.media.length, 1); ok('al crear, solo se vinculan archivos propios sin asignar (el ya asignado no se roba)');
  assert.strictEqual((await B.get(u1.body.data.url)).status, 404); ok('otra persona no puede abrir un adjunto no compartido');
  assert.strictEqual((await A.del(`/api/memories/${mem.id}/media/${u2.body.data.id}`)).status, 200);
  got = (await A.get('/api/memories/' + mem.id)).body.data;
  assert.strictEqual(got.media.length, 2); ok('se puede quitar un adjunto');

  // ---- 2. Alias y conexiones ----
  assert.strictEqual((await E.put('/api/auth/alias', { alias: 'ab' })).status, 400);
  assert((await E.put('/api/auth/alias', { alias: 'Eva.Mola' })).body.success); ok('cuenta de correo puede elegir alias');
  assert.strictEqual((await A.put('/api/auth/alias', { alias: 'otro.alias' })).status, 400); ok('cuenta de alias no lo cambia');
  assert.strictEqual((await B.put('/api/auth/alias', { alias: 'x.y.z' })).status, 400);
  assert.strictEqual((await A.post('/api/circle', { name: 'Fantasma', alias: 'no.existe' })).status, 400); ok('alias inexistente se rechaza');
  assert.strictEqual((await A.get('/api/circle')).body.data.length, 0); ok('...y no deja a la persona a medias');
  assert.strictEqual((await A.post('/api/circle', { name: 'Yo', alias: 'ana.gz' })).status, 400); ok('no puedes invitarte a ti mismo');
  const pb = (await A.post('/api/circle', { name: 'Beto', relation: 'Hermano', alias: 'beto.gz' })).body.data;
  const pc = (await A.post('/api/circle', { name: 'Carla', relation: 'Amiga', alias: '@Carla.GZ' })).body.data;
  const pe = (await A.post('/api/circle', { name: 'Eva', alias: 'eva.mola' })).body.data;
  let list = (await A.get('/api/circle')).body.data;
  assert(list.every(p => p.link_status === 'pending')); ok('las invitaciones quedan pendientes');
  const invB = (await B.get('/api/circle/invitations')).body.data;
  assert.strictEqual(invB.length, 1); assert.strictEqual(invB[0].owner_alias, 'ana.gz'); assert.strictEqual(invB[0].relation, 'Hermano'); ok('Beto ve la invitación de Ana');

  // ---- 3. Compartir exige conexión activa ----
  await A.put(`/api/memories/${mem.id}/shares`, { circle_ids: [pb.id, pc.id] });
  assert.strictEqual((await B.get('/api/shared')).body.data.length, 0); ok('pendiente: no comparte aunque se marque');
  assert((await B.put(`/api/circle/invitations/${invB[0].id}`, { action: 'accept' })).body.success);
  assert.strictEqual((await B.put('/api/circle/invitations/9999', { action: 'accept' })).status, 404);
  await A.put(`/api/memories/${mem.id}/shares`, { circle_ids: [pb.id, pc.id] });
  let shared = (await B.get('/api/shared')).body.data;
  assert.strictEqual(shared.length, 1); assert.strictEqual(shared[0].owner_alias, 'ana.gz'); assert.strictEqual(shared[0].media.length, 2); ok('Beto acepta y ve el recuerdo con sus 2 adjuntos');
  assert.strictEqual((await B.get(shared[0].media[0].url)).status, 200); ok('Beto puede abrir los archivos compartidos');
  assert.strictEqual((await C.get('/api/shared')).body.data.length, 0); ok('Carla no aceptó: no ve nada');
  assert.strictEqual((await C.get(shared[0].media[0].url)).status, 404); ok('...ni sus archivos');
  assert.deepStrictEqual((await A.get('/api/memories/' + mem.id)).body.data.shared_circle_ids, [pb.id]); ok('el dueño ve a quién comparte (solo conexiones activas)');

  // ---- 4. Aportaciones ----
  const bu = (await B.upload('foto-beto.png', 'image/png', PNG)).body.data;
  const ct = await B.post(`/api/memories/${mem.id}/contribs`, { text: 'Yo estaba allí', media_ids: [bu.id] });
  assert(ct.body.success && ct.body.data.media.length === 1); ok('Beto aporta comentario y foto');
  assert.strictEqual((await C.post(`/api/memories/${mem.id}/contribs`, { text: 'cuela' })).status, 404); ok('quien no tiene acceso no puede aportar');
  assert.strictEqual((await B.post(`/api/memories/${mem.id}/contribs`, {})).status, 400);
  const own = (await A.get('/api/memories/' + mem.id)).body.data;
  assert.strictEqual(own.contribs.length, 1); assert.strictEqual(own.media.length, 2); ok('Ana ve la aportación y sus adjuntos siguen separados');
  assert.strictEqual((await A.get(ct.body.data.media[0].url)).status, 200); ok('Ana puede abrir el archivo aportado');
  const pub = (await A.post('/api/share', { text: 'resumen', memoryIds: [mem.id] })).body.data;
  const html = (await new Client().get(`/c/${pub.token}`)).body.toString();
  assert(!html.includes(`/media/${ct.body.data.media[0].id}"`)); ok('lo aportado por otros no sale en el enlace público');
  assert.strictEqual((await B.del(`/api/contribs/${ct.body.data.id}`)).status, 200);
  const ct2 = (await B.post(`/api/memories/${mem.id}/contribs`, { text: 'otra' })).body.data;
  assert.strictEqual((await A.del(`/api/contribs/${ct2.id}`)).status, 200); ok('autor y dueño pueden borrar aportaciones');
  const ct3 = (await B.post(`/api/memories/${mem.id}/contribs`, { text: 'ultima' })).body.data;

  // ---- 5. Retirada de permisos ----
  await B.put(`/api/circle/invitations/${invB[0].id}`, { action: 'decline' });
  assert.strictEqual((await B.get('/api/shared')).body.data.length, 0);
  assert.strictEqual((await B.get(shared[0].media[0].url)).status, 404); ok('si Beto se retira, deja de ver el recuerdo y sus archivos');
  await B.put(`/api/circle/invitations/${invB[0].id}`, { action: 'accept' });
  assert.strictEqual((await B.get('/api/shared')).body.data.length, 1); ok('al volver a participar, recupera lo compartido');
  await A.del(`/api/circle/${pb.id}`);
  assert.strictEqual((await B.get('/api/shared')).body.data.length, 0); ok('si Ana lo quita del círculo, deja de verlo');
  const pb2 = (await A.post('/api/circle', { name: 'Beto', alias: 'beto.gz' })).body.data;
  const inv2 = (await B.get('/api/circle/invitations')).body.data[0];
  await B.put(`/api/circle/invitations/${inv2.id}`, { action: 'accept' });
  assert.strictEqual((await B.get('/api/shared')).body.data.length, 0); ok('al reinvitarlo no reaparecen recuerdos viejos: hay que compartir de nuevo');

  // ---- 6. Borrado ----
  await A.put(`/api/memories/${mem.id}/shares`, { circle_ids: [pb2.id] });
  assert.strictEqual((await B.get('/api/shared')).body.data.length, 1);
  await A.del('/api/memories/' + mem.id);
  assert.strictEqual((await B.get('/api/shared')).body.data.length, 0);
  const left = fs.existsSync(path.join(tmp, 'up')) ? fs.readdirSync(path.join(tmp, 'up')).flatMap(d => fs.readdirSync(path.join(tmp, 'up', d))) : [];
  assert.strictEqual(left.length, 1); // solo queda el archivo del recuerdo 'Dos fotos'
  ok('al borrar el recuerdo desaparece de los compartidos');
  console.log(`\n${n} comprobaciones correctas`);
}

main().then(() => { srv.kill(); process.exit(0); }).catch(e => { console.error('\n✗ FALLO:', e.message); srv.kill(); process.exit(1); });
