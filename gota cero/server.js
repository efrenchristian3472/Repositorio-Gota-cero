'use strict';
/* GOTA CERO · servidor (Node 18+ en línea con Turso; Node 22.13+ si se usa el archivo local).
   Base de datos:
     - EN LÍNEA: si existen TURSO_DATABASE_URL y TURSO_AUTH_TOKEN, todos los datos viven en Turso (SQLite en la nube).
     - LOCAL:    si no existen, usa el archivo data/gotacero.db (SQLite integrado de Node), como antes.
   Incluye: inicio de sesión con contraseñas cifradas (scrypt), roles con permisos validados en el servidor,
   API REST, bitácora de auditoría y respaldo. No hay módulos de pipas: el agua llega por toma de agua. */
process.env.TZ = process.env.TZ || 'America/Mexico_City'; // en la nube el reloj va en UTC; las fechas de la escuela van en hora de México
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000, PUB = path.join(__dirname, 'public');
const DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const REMOTO = process.env.TURSO_DATABASE_URL || '';

/* ---------- Capa de base de datos (misma interfaz asíncrona para Turso y para el archivo local) ---------- */
let client = null, lite = null;
if (REMOTO) {
  const { createClient } = require('@libsql/client');
  client = createClient({ url: REMOTO, authToken: process.env.TURSO_AUTH_TOKEN });
} else {
  const [NM, Nm] = process.versions.node.split('.').map(Number);
  if (NM < 22 || (NM === 22 && Nm < 13)) { console.error('Para usar el archivo local Gota Cero necesita Node 22.13 o superior (tienes ' + process.versions.node + '). Descárgalo en https://nodejs.org'); process.exit(1); }
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(DIR, { recursive: true });
  lite = new DatabaseSync(path.join(DIR, 'gotacero.db'));
}
const norm = rs => ({ rows: rs.rows.map(r => Object.fromEntries(rs.columns.map(c => [c, r[c]]))), id: rs.lastInsertRowid != null ? Number(rs.lastInsertRowid) : null, n: Number(rs.rowsAffected || 0) });
const remotoX = async (s, p) => norm(await client.execute({ sql: s, args: p }));
const localX = async (s, p) => {
  const st = lite.prepare(s);
  if (/^\s*(select|pragma|with)\b/i.test(s)) return { rows: st.all(...p).map(r => ({ ...r })), id: null, n: 0 };
  const r = st.run(...p); return { rows: [], id: Number(r.lastInsertRowid), n: Number(r.changes) };
};
const bind = x => ({ q: async (s, ...p) => (await x(s, p)).rows, one: async (s, ...p) => (await x(s, p)).rows[0], run: async (s, ...p) => x(s, p) });
const { q, one, run } = bind(REMOTO ? remotoX : localX);
/* Transacción: todo o nada. Se atiende de una en una para que dos peticiones no se mezclen. */
let cola = Promise.resolve();
const tx = fn => {
  const r = cola.then(async () => {
    if (client) {
      const t = await client.transaction('write');
      try { const v = await fn(bind(async (s, p) => norm(await t.execute({ sql: s, args: p })))); await t.commit(); return v; }
      catch (e) { try { await t.rollback(); } catch (x) { /* ya cerrada */ } throw e; }
      finally { t.close(); }
    }
    lite.exec('BEGIN');
    try { const v = await fn(bind(localX)); lite.exec('COMMIT'); return v; } catch (e) { lite.exec('ROLLBACK'); throw e; }
  });
  cola = r.catch(() => { }); return r;
};

const pad = n => String(n).padStart(2, '0');
const now = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const nz = v => (v === undefined || v === '' ? null : v);
const hash = (p, s = crypto.randomBytes(16).toString('hex')) => s + ':' + crypto.scryptSync(p, s, 32).toString('hex');
const check = (p, h) => { const [s, x] = h.split(':'); return crypto.timingSafeEqual(Buffer.from(hash(p, s).split(':')[1], 'hex'), Buffer.from(x, 'hex')); };
const audit = (u, a, d) => run('INSERT INTO bitacora(fecha,usuario,accion,detalle) VALUES(?,?,?,?)', now(), u ? u.nombre + ' (' + u.rol + ')' : '—', a, d || '');

/* ---------- Esquema (entidades del PDF: Usuario, Cisterna, Lectura, Consumo, Fuga, Mantenimiento, Meta) ---------- */
const ESQUEMA = `
CREATE TABLE IF NOT EXISTS usuarios(id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, correo TEXT UNIQUE NOT NULL, clave TEXT NOT NULL, rol TEXT NOT NULL, estado TEXT DEFAULT 'activo', demo INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sesiones(token TEXT PRIMARY KEY, usuario_id INTEGER, expira INTEGER);
CREATE TABLE IF NOT EXISTS cisternas(id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, ubicacion TEXT, capacidad REAL NOT NULL, estado TEXT DEFAULT 'activa', demo INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS lecturas(id INTEGER PRIMARY KEY, cisterna_id INTEGER NOT NULL, fecha TEXT NOT NULL, nivel REAL NOT NULL, usuario_id INTEGER, fuente TEXT DEFAULT 'manual', fuga_id INTEGER, litros_desc REAL, demo INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS consumos(id INTEGER PRIMARY KEY, fecha TEXT NOT NULL, cisterna_id INTEGER, lectura_inicial REAL, lectura_final REAL, litros_alumnos REAL, litros_docentes REAL, litros_personal REAL, litros REAL NOT NULL, periodo TEXT DEFAULT 'diario', observaciones TEXT, usuario_id INTEGER, fuente TEXT DEFAULT 'manual', demo INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS fugas(id INTEGER PRIMARY KEY, folio TEXT, ubicacion TEXT NOT NULL, tipo TEXT, descripcion TEXT NOT NULL, foto TEXT, fecha_reporte TEXT NOT NULL, usuario_id INTEGER, reporta TEXT, litros REAL DEFAULT 0, cisterna_id INTEGER, prioridad TEXT, estado TEXT DEFAULT 'pendiente', fecha_atencion TEXT, fecha_solucion TEXT, solucion TEXT, demo INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS mantenimiento(id INTEGER PRIMARY KEY, fuga_id INTEGER, fecha TEXT, actividad TEXT NOT NULL, responsable TEXT, observaciones TEXT, costo REAL);
CREATE TABLE IF NOT EXISTS metas(id INTEGER PRIMARY KEY, periodo TEXT NOT NULL, porcentaje_reduccion REAL NOT NULL, consumo_objetivo REAL);
CREATE TABLE IF NOT EXISTS ubicaciones(id INTEGER PRIMARY KEY, nombre TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS config(clave TEXT PRIMARY KEY, valor TEXT);
CREATE TABLE IF NOT EXISTS bitacora(id INTEGER PRIMARY KEY, fecha TEXT, usuario TEXT, accion TEXT, detalle TEXT);`;

const CFG0 = { alumnos: '1200', docentes: '0', personal: '0', alto: '60', bajo: '30', umbral_consumo: '30', lb_desde: '', lb_hasta: '' };
const cfg = async () => Object.fromEntries((await q('SELECT * FROM config')).map(r => [r.clave, r.valor]));
async function iniciarBD() {
  if (client) await client.executeMultiple(ESQUEMA); else lite.exec('PRAGMA foreign_keys=OFF;' + ESQUEMA);
  for (const k in CFG0) await run('INSERT OR IGNORE INTO config VALUES(?,?)', k, CFG0[k]);
  await run('DELETE FROM sesiones WHERE expira<?', Date.now());
  if (!(await one('SELECT 1 FROM usuarios'))) {
    await run('INSERT INTO usuarios(nombre,correo,clave,rol) VALUES(?,?,?,?)', 'Administrador', 'admin@gotacero.mx', hash(process.env.ADMIN_CLAVE || 'Admin1234'), 'admin');
    for (const n of ['Sanitarios', 'Bebederos', 'Jardines', 'Laboratorios', 'Cisternas y tinacos', 'Aulas']) await run('INSERT OR IGNORE INTO ubicaciones(nombre) VALUES(?)', n);
  }
}

/* ---------- Roles y permisos ---------- */
const CAP = {
  admin: 'ver consumo nivel fuga atender config metas usuarios bitacora respaldo reportes borrar',
  direccion: 'ver fuga metas reportes bitacora',
  administracion: 'ver consumo fuga config reportes borrar',
  mantenimiento: 'ver consumo nivel fuga atender reportes',
  informatica: 'ver config usuarios bitacora respaldo',
  docente: 'ver fuga',
  alumno: 'fuga' };
const can = (u, c) => CAP[u.rol].split(' ').includes(c);
const need = (u, c) => { if (!can(u, c)) throw E(403, 'No tienes permiso para esta acción'); };
const E = (s, m) => Object.assign(new Error(m), { s });
const J = (res, s, o, h) => { res.writeHead(s, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, h)); res.end(JSON.stringify(o)); };
const body = req => new Promise((ok, no) => { let b = '', n = 0;
  req.on('data', c => { n += c.length; if (n > 4e6) { no(E(413, 'Archivo demasiado grande')); req.destroy(); } else b += c; });
  req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { no(E(400, 'JSON no válido')); } }); });

/* ---------- Sesión ---------- */
const fails = {};
async function login(res, b) {
  const k = String(b.correo || '').toLowerCase().trim(), f = fails[k] || { n: 0, t: 0 };
  if (f.n >= 5 && Date.now() - f.t < 6e5) throw E(429, 'Demasiados intentos. Espera 10 minutos.');
  const u = await one('SELECT * FROM usuarios WHERE correo=?', k);
  if (!u || !check(String(b.clave || ''), u.clave)) { fails[k] = { n: f.n + 1, t: Date.now() }; await audit(null, 'Intento de acceso fallido', k); throw E(401, 'Correo o contraseña incorrectos'); }
  if (u.estado === 'pendiente') throw E(403, 'Tu solicitud está pendiente de autorización por un administrador.');
  if (u.estado === 'rechazado') throw E(403, 'Tu solicitud de acceso no fue autorizada. Contacta al administrador.');
  if (u.estado !== 'activo') throw E(403, 'Tu cuenta está desactivada. Contacta al administrador.');
  delete fails[k];
  const t = crypto.randomBytes(32).toString('hex'); await run('INSERT INTO sesiones VALUES(?,?,?)', t, u.id, Date.now() + 432e5);
  await audit(u, 'Inicio de sesión'); J(res, 200, { token: t });
}
async function auth(req) {
  const t = (req.headers.authorization || '').slice(7);
  const u = await one("SELECT u.id,u.nombre,u.correo,u.rol FROM sesiones s JOIN usuarios u ON u.id=s.usuario_id WHERE s.token=? AND s.expira>? AND u.estado='activo'", t, Date.now());
  if (!u) throw E(401, 'Sesión no válida'); return u;
}

/* ---------- Tablas con alta/baja genéricas ---------- */
const T = {
  consumos: { c: ['fecha', 'cisterna_id', 'lectura_inicial', 'lectura_final', 'litros_alumnos', 'litros_docentes', 'litros_personal', 'litros', 'observaciones'], add: 'consumo', del: 'borrar', uid: 1 },
  lecturas: { c: ['cisterna_id', 'fecha', 'nivel'], add: 'nivel', del: 'borrar', uid: 1 },
  mantenimiento: { c: ['fuga_id', 'fecha', 'actividad', 'responsable', 'observaciones', 'costo'], add: 'atender', del: 'atender' },
  metas: { c: ['periodo', 'porcentaje_reduccion', 'consumo_objetivo'], add: 'metas', del: 'metas' },
  cisternas: { c: ['nombre', 'ubicacion', 'capacidad', 'estado'], add: 'config', del: 'config' },
  ubicaciones: { c: ['nombre'], add: 'config', del: 'config' } };
const NUM = new Set(['cisterna_id', 'lectura_inicial', 'lectura_final', 'litros_alumnos', 'litros_docentes', 'litros_personal', 'litros', 'nivel', 'costo', 'porcentaje_reduccion', 'consumo_objetivo', 'capacidad', 'fuga_id']);
async function valida(t, o) {
  if (t === 'consumos') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(o.fecha || '')) throw E(400, 'La fecha es obligatoria');
    if (o.lectura_inicial != null && o.lectura_final != null) { if (o.lectura_final < o.lectura_inicial) throw E(400, 'La lectura final no puede ser menor que la inicial'); o.litros = o.lectura_final - o.lectura_inicial; }
    const p = (o.litros_alumnos || 0) + (o.litros_docentes || 0) + (o.litros_personal || 0); if (o.litros == null) o.litros = p;
    if (!(o.litros > 0)) throw E(400, 'El consumo debe ser mayor a 0'); if (p > o.litros + 1) throw E(400, 'El reparto por grupo supera el consumo total');
  } else if (t === 'lecturas') { if (!o.fecha || o.nivel == null || o.nivel > 100 || !(await one('SELECT 1 FROM cisternas WHERE id=?', o.cisterna_id))) throw E(400, 'Cisterna, fecha y nivel (0 a 100) son obligatorios'); }
  else if (t === 'mantenimiento') { if (!o.actividad) throw E(400, 'Describe la actividad'); o.fecha = o.fecha || now().slice(0, 10); }
  else if (t === 'metas') { if (!o.periodo || o.porcentaje_reduccion == null || o.porcentaje_reduccion > 100) throw E(400, 'Periodo y porcentaje (0 a 100) son obligatorios'); }
  else if (t === 'cisternas') { if (!o.nombre || !(o.capacidad > 0)) throw E(400, 'Nombre y capacidad son obligatorios'); o.estado = o.estado || 'activa'; }
  else if (t === 'ubicaciones' && !o.nombre) throw E(400, 'El nombre es obligatorio');
}
async function leer(t, b) {
  const o = {}; for (const c of T[t].c) { let v = nz(b[c]); if (v !== null && NUM.has(c)) { v = Number(v); if (!isFinite(v) || v < 0) throw E(400, 'Número no válido: ' + c); } o[c] = v; }
  await valida(t, o); return o;
}
async function crear(u, t, b) {
  need(u, T[t].add); const o = await leer(t, b); if (T[t].uid) o.usuario_id = u.id;
  const ks = Object.keys(o); let r;
  try { r = await run(`INSERT INTO ${t}(${ks}) VALUES(${ks.map(() => '?')})`, ...ks.map(k => o[k])); } catch (e) { console.error('No se pudo guardar en ' + t + ':', e.message); throw E(400, 'No se pudo guardar (¿nombre repetido?)'); }
  await audit(u, 'Registro en ' + t, JSON.stringify(o)); return r.id;
}
async function borrar(u, t, id) {
  need(u, T[t].del); const r = await one(`SELECT * FROM ${t} WHERE id=?`, id); if (!r) throw E(404, 'No existe');
  await tx(async d => {
    if (t === 'cisternas') { await d.run('DELETE FROM lecturas WHERE cisterna_id=?', id); await d.run('UPDATE consumos SET cisterna_id=NULL WHERE cisterna_id=?', id); await d.run('UPDATE fugas SET cisterna_id=NULL WHERE cisterna_id=?', id); }
    await d.run(`DELETE FROM ${t} WHERE id=?`, id);
  });
  await audit(u, 'Eliminación en ' + t, JSON.stringify(r));
}

/* ---------- Fugas: el reporte descuenta el nivel de la cisterna afectada ---------- */
async function fuga(u, b) {
  need(u, 'fuga');
  const ub = String(b.ubicacion || '').trim(), de = String(b.descripcion || '').trim(); if (!ub || !de) throw E(400, 'La ubicación y la descripción son obligatorias');
  const pr = ['baja', 'media', 'alta'].includes(b.prioridad) ? b.prioridad : 'media', lt = Number(b.litros) || 0, cid = can(u, 'nivel') && b.cisterna_id ? Number(b.cisterna_id) : null; // solo quien registra niveles descuenta cisternas
  if (lt < 0) throw E(400, 'Litros no válidos');
  let ult = null, cis = null;
  if (cid) { cis = await one('SELECT * FROM cisternas WHERE id=?', cid); if (!cis) throw E(400, 'Cisterna no válida');
    if (!(lt > 0)) throw E(400, 'Escribe el agua perdida estimada para descontarla de la cisterna, o elige "Ninguna"');
    ult = await one('SELECT * FROM lecturas WHERE cisterna_id=? ORDER BY fecha DESC,id DESC LIMIT 1', cid); if (!ult) throw E(400, 'Esa cisterna no tiene lecturas. Registra primero su nivel.'); }
  const foto = typeof b.foto === 'string' && b.foto.startsWith('data:image/') ? b.foto : null;
  const out = await tx(async d => {
    const id = (await d.run('INSERT INTO fugas(ubicacion,tipo,descripcion,foto,fecha_reporte,usuario_id,reporta,litros,cisterna_id,prioridad) VALUES(?,?,?,?,?,?,?,?,?,?)', ub, nz(b.tipo), de, foto, now(), u.id, u.nombre, lt, cid, pr)).id;
    const folio = 'F-' + String(id).padStart(4, '0'); await d.run('UPDATE fugas SET folio=? WHERE id=?', folio, id);
    if (cid) await d.run('INSERT INTO lecturas(cisterna_id,fecha,nivel,usuario_id,fuente,fuga_id,litros_desc) VALUES(?,?,?,?,?,?,?)', cid, ult.fecha > now() ? ult.fecha : now(), Math.max(0, Math.round((ult.nivel - lt / cis.capacidad * 100) * 10) / 10), u.id, 'fuga', id, lt);
    return { id, folio, estado: 'pendiente' };
  });
  await audit(u, 'Reporte de fuga', out.folio + ' · ' + ub); return out;
}
async function atender(u, id, b) {
  need(u, 'atender'); const f = await one('SELECT * FROM fugas WHERE id=?', id); if (!f) throw E(404, 'No existe');
  const e = b.estado, sol = String(b.solucion || '').trim(); if (!['pendiente', 'atencion', 'solucionada'].includes(e)) throw E(400, 'Estado no válido');
  if (e === 'solucionada' && !sol) throw E(400, 'Describe la solución aplicada');
  await run('UPDATE fugas SET estado=?,solucion=?,fecha_atencion=?,fecha_solucion=? WHERE id=?', e, nz(sol), e === 'pendiente' ? null : (f.fecha_atencion || now()), e === 'solucionada' ? (f.fecha_solucion || now()) : null, id);
  await audit(u, 'Cambio de estado de fuga', f.folio + ': ' + f.estado + ' → ' + e + (sol ? ' · ' + sol : ''));
}

/* ---------- Datos, usuarios, respaldo y ejemplo ---------- */
async function datos(u) {
  const all = t => q(`SELECT * FROM ${t}`), FS = 'id,folio,ubicacion,tipo,descripcion,(foto IS NOT NULL) AS tiene_foto,fecha_reporte,usuario_id,reporta,litros,cisterna_id,prioridad,estado,fecha_atencion,fecha_solucion,solucion';
  const d = { usuario: { id: u.id, nombre: u.nombre, rol: u.rol, caps: CAP[u.rol].split(' ') } };
  if (can(u, 'ver')) {
    [d.cfg, d.ubicaciones, d.cisternas, d.lecturas, d.consumos, d.fugas, d.mantenimiento, d.metas] =
      await Promise.all([cfg(), all('ubicaciones'), all('cisternas'), all('lecturas'), all('consumos'), q(`SELECT ${FS} FROM fugas`), all('mantenimiento'), all('metas')]);
  } else {
    [d.cfg, d.ubicaciones, d.cisternas, d.fugas] =
      await Promise.all([cfg(), all('ubicaciones'), q("SELECT id,nombre FROM cisternas WHERE estado='activa'"), q(`SELECT ${FS} FROM fugas WHERE usuario_id=?`, u.id)]);
  }
  return d;
}
async function usuarios(u, m, id, b) {
  need(u, 'usuarios');
  if (m === 'GET') return q('SELECT id,nombre,correo,rol,estado,demo FROM usuarios ORDER BY id');
  if (m === 'POST') {
    const n = String(b.nombre || '').trim(), c = String(b.correo || '').toLowerCase().trim();
    if (!n || !/^\S+@\S+\.\S+$/.test(c) || !CAP[b.rol] || String(b.clave || '').length < 8) throw E(400, 'Nombre, correo válido, rol y contraseña de al menos 8 caracteres son obligatorios');
    try { await run('INSERT INTO usuarios(nombre,correo,clave,rol) VALUES(?,?,?,?)', n, c, hash(b.clave), b.rol); } catch (e) { throw E(400, 'Ese correo ya está registrado'); }
    await audit(u, 'Alta de usuario', c + ' · ' + b.rol); return { ok: 1 };
  }
  const x = await one('SELECT * FROM usuarios WHERE id=?', id); if (!x) throw E(404, 'No existe');
  let correoNuevo = null;
  if (b.correo !== undefined) {
    correoNuevo = String(b.correo || '').toLowerCase().trim();
    if (!/^\S+@\S+\.\S+$/.test(correoNuevo)) throw E(400, 'Escribe un correo electrónico válido');
    const repetido = await one('SELECT id FROM usuarios WHERE lower(correo)=lower(?) AND id<>?', correoNuevo, id);
    if (repetido) throw E(400, 'Ese correo ya está registrado por otro usuario');
    await run('UPDATE usuarios SET correo=? WHERE id=?', correoNuevo, id);
  }
  if (b.rol && CAP[b.rol]) await run('UPDATE usuarios SET rol=? WHERE id=?', b.rol, id);
  if (b.estado && x.id !== u.id && ['activo', 'inactivo', 'pendiente', 'rechazado'].includes(b.estado)) {
    if (['activo', 'rechazado'].includes(b.estado) && u.rol !== 'admin') throw E(403, 'Solo un administrador puede autorizar o rechazar solicitudes.');
    await run('UPDATE usuarios SET estado=? WHERE id=?', b.estado, id);
    if (b.estado !== 'activo') await run('DELETE FROM sesiones WHERE usuario_id=?', id);
    if (b.estado === 'activo' || b.estado === 'rechazado') await audit(u, b.estado === 'activo' ? 'Solicitud autorizada' : 'Solicitud rechazada', x.correo);
  }
  if (b.clave) { if (String(b.clave).length < 8) throw E(400, 'La contraseña debe tener al menos 8 caracteres'); await run('UPDATE usuarios SET clave=? WHERE id=?', hash(b.clave), id); await run('DELETE FROM sesiones WHERE usuario_id=?', id); }
  await audit(u, 'Modificación de usuario', x.correo + ' ' + JSON.stringify({ correo: correoNuevo || undefined, rol: b.rol, estado: b.estado, clave: b.clave ? 'restablecida' : undefined })); return { ok: 1 };
}
/* Inserta varias filas en una sola instrucción (menos viajes a la base en línea) */
const multi = (d, tabla, cols, filas) => d.run(`INSERT INTO ${tabla}(${cols}) VALUES ${filas.map(() => '(' + cols.split(',').map(() => '?') + ')').join(',')}`, ...filas.flat());
async function seedDemo(u) {
  if (await one('SELECT 1 FROM cisternas WHERE demo=1')) throw E(400, 'Los datos de ejemplo ya están cargados');
  let s = 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, t = new Date(); t.setHours(12, 0, 0, 0);
  const dd = i => { const d = new Date(t); d.setDate(d.getDate() - i); return d; }, ds = i => { const d = dd(i); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const usuariosDemo = ['direccion', 'administracion', 'mantenimiento', 'informatica', 'docente', 'alumno'].map(rol => ['Ejemplo ' + rol, rol + '@demo.mx', hash('Demo1234'), rol]);
  await tx(async d => {
    const c = [];
    for (const x of [['Cisterna 1 (ejemplo)', 'Patio', 20000], ['Cisterna 2 (ejemplo)', 'Edificio B', 10000]]) c.push((await d.run('INSERT INTO cisternas(nombre,ubicacion,capacidad,demo) VALUES(?,?,?,1)', ...x)).id);
    const cons = [];
    for (let i = 70; i >= 0; i--) { const k = dd(i).getDay() % 6 === 0 ? 0.08 : 1, a = Math.round((18000 + r() * 6000) * k), dc = Math.round((1800 + r() * 600) * k), p = Math.round((700 + r() * 300) * k); cons.push([ds(i), a, dc, p, a + dc + p, u.id, 1]); }
    await multi(d, 'consumos', 'fecha,litros_alumnos,litros_docentes,litros_personal,litros,usuario_id,demo', cons);
    const lec = [];
    c.forEach((id, j) => { let p = 70 - j * 25; for (let i = 20; i >= 0; i--) { p = Math.min(95, Math.max(12, p + (r() - 0.55) * 14)); lec.push([id, ds(i) + 'T00:30', Math.round(p), u.id, 1]); } });
    await multi(d, 'lecturas', 'cisterna_id,fecha,nivel,usuario_id,demo', lec);
    const fug = [['Sanitarios', 'Llave', 'Llave goteando en lavabo', 2, 'media', 'pendiente', 150], ['Bebederos', 'Bebedero', 'Fuga en la conexión', 1, 'alta', 'atencion', 400], ['Jardines', 'Tubería', 'Manguera dañada', 6, 'baja', 'solucionada', 80], ['Aulas', 'Sanitario', 'Sanitario con fuga continua', 0, 'alta', 'pendiente', 600]].map(f => {
      const fe = ds(f[3]) + 'T10:30', sol = f[5] === 'solucionada';
      return [f[0], f[1], f[2], fe, u.id, 'Ejemplo', f[6], f[4], f[5], f[5] === 'pendiente' ? null : fe, sol ? ds(f[3] - 1 > 0 ? f[3] - 1 : 0) + 'T12:00' : null, sol ? 'Reparada (ejemplo)' : null, 1]; });
    await multi(d, 'fugas', 'ubicacion,tipo,descripcion,fecha_reporte,usuario_id,reporta,litros,prioridad,estado,fecha_atencion,fecha_solucion,solucion,demo', fug);
    await d.run("UPDATE fugas SET folio='F-' || substr('0000' || id, -4) WHERE demo=1 AND folio IS NULL");
    for (const x of usuariosDemo) await d.run('INSERT OR IGNORE INTO usuarios(nombre,correo,clave,rol,demo) VALUES(?,?,?,?,1)', ...x);
  });
  await audit(u, 'Carga de datos de ejemplo');
}
async function borrarDemo(u) {
  await tx(async d => {
    await d.run('DELETE FROM mantenimiento WHERE fuga_id IN (SELECT id FROM fugas WHERE demo=1)');
    await d.run('DELETE FROM lecturas WHERE demo=1 OR cisterna_id IN (SELECT id FROM cisternas WHERE demo=1)');
    for (const t of ['consumos', 'fugas', 'cisternas']) await d.run(`DELETE FROM ${t} WHERE demo=1`);
    await d.run('DELETE FROM sesiones WHERE usuario_id IN (SELECT id FROM usuarios WHERE demo=1)'); await d.run('DELETE FROM usuarios WHERE demo=1');
  });
  await audit(u, 'Eliminación de datos de ejemplo');
}

/* ---------- Registro público: siempre crea cuentas de alumno pendientes ---------- */
async function registro(b) {
  const nombre = String(b.nombre || '').trim();
  const correo = String(b.correo || '').toLowerCase().trim();
  const clave = String(b.clave || '');
  if (nombre.length < 2 || nombre.length > 100) throw E(400, 'Escribe tu nombre completo.');
  if (correo.length > 180 || !/^\S+@\S+\.\S+$/.test(correo)) throw E(400, 'Escribe un correo electrónico válido.');
  if (clave.length < 8 || clave.length > 200) throw E(400, 'La contraseña debe tener al menos 8 caracteres.');
  const existe = await one('SELECT id FROM usuarios WHERE lower(correo)=lower(?)', correo);
  if (existe) throw E(409, 'Ese correo ya está registrado.');
  try {
    await run('INSERT INTO usuarios(nombre,correo,clave,rol,estado) VALUES(?,?,?,?,?)', nombre, correo, hash(clave), 'alumno', 'pendiente');
  } catch (e) { throw E(409, 'No se pudo registrar. Comprueba que el correo no esté utilizado.'); }
  await audit(null, 'Solicitud de registro', correo + ' · pendiente de autorización');
  return { ok: 1 };
}

/* ---------- Rutas ---------- */
async function api(req, res, seg) {
  const [r, id] = seg, m = req.method, b = ['POST', 'PUT', 'PATCH'].includes(m) ? await body(req) : {};
  if (r === 'login' && m === 'POST') return await login(res, b);
  if (r === 'registro' && m === 'POST') return J(res, 201, await registro(b));
  const u = await auth(req);
  if (r === 'logout') { await run('DELETE FROM sesiones WHERE token=?', (req.headers.authorization || '').slice(7)); await audit(u, 'Cierre de sesión'); return J(res, 200, { ok: 1 }); }
  if (r === 'datos') return J(res, 200, await datos(u));
  if (r === 'foto') { const f = await one('SELECT foto,usuario_id FROM fugas WHERE id=?', id); if (!f || !f.foto || (!can(u, 'ver') && f.usuario_id !== u.id)) throw E(404, 'Sin fotografía'); return J(res, 200, { foto: f.foto }); }
  if (r === 'fugas') { if (m === 'POST') return J(res, 201, await fuga(u, b)); if (m === 'PATCH') { await atender(u, id, b); return J(res, 200, { ok: 1 }); } }
  if (r === 'config' && m === 'PUT') { need(u, 'config');
    for (const k in CFG0) if (b[k] !== undefined) { const v = String(b[k]); if (k.startsWith('lb_') ? !/^(\d{4}-\d{2}-\d{2})?$/.test(v) : !(Number(v) >= 0)) throw E(400, 'Valor no válido: ' + k); await run('UPDATE config SET valor=? WHERE clave=?', v, k); }
    const c = await cfg();
    if (Number(c.bajo) >= Number(c.alto)) { await run('UPDATE config SET valor=? WHERE clave=?', '30', 'bajo'); await run('UPDATE config SET valor=? WHERE clave=?', '60', 'alto'); throw E(400, 'El nivel bajo debe ser menor que el alto'); }
    await audit(u, 'Cambio de configuración', JSON.stringify(b)); return J(res, 200, { ok: 1 }); }
  if (r === 'usuarios') return J(res, 200, await usuarios(u, m, id, b));
  if (r === 'password' && m === 'POST') { const x = await one('SELECT * FROM usuarios WHERE id=?', u.id); if (!check(String(b.actual || ''), x.clave)) throw E(400, 'La contraseña actual no es correcta'); if (String(b.nueva || '').length < 8) throw E(400, 'La nueva contraseña debe tener al menos 8 caracteres'); await run('UPDATE usuarios SET clave=? WHERE id=?', hash(b.nueva), u.id); await audit(u, 'Cambio de contraseña'); return J(res, 200, { ok: 1 }); }
  if (r === 'bitacora') { need(u, 'bitacora'); return J(res, 200, await q('SELECT * FROM bitacora ORDER BY id DESC LIMIT 300')); }
  if (r === 'respaldo') { need(u, 'respaldo'); await audit(u, 'Descarga de respaldo'); const o = {}, ts = ['cisternas', 'lecturas', 'consumos', 'fugas', 'mantenimiento', 'metas', 'ubicaciones', 'config', 'bitacora'];
    (await Promise.all(ts.map(t => q(`SELECT * FROM ${t}`)))).forEach((rows, i) => o[ts[i]] = rows); o.usuarios = await q('SELECT id,nombre,correo,rol,estado FROM usuarios');
    return J(res, 200, o, { 'Content-Disposition': 'attachment; filename="gotacero_respaldo.json"' }); }
  if (r === 'demo') { need(u, 'usuarios'); if (m === 'POST') await seedDemo(u); else await borrarDemo(u); return J(res, 200, { ok: 1 }); }
  if (T[r]) {
    if (m === 'POST') return J(res, 201, { id: await crear(u, r, b) });
    if (m === 'DELETE') { await borrar(u, r, id); return J(res, 200, { ok: 1 }); }
    if (m === 'PUT' && r === 'cisternas') { need(u, 'config'); const o = await leer(r, b); await run('UPDATE cisternas SET nombre=?,ubicacion=?,capacidad=?,estado=? WHERE id=?', o.nombre, o.ubicacion, o.capacidad, o.estado, id); await audit(u, 'Edición de cisterna', JSON.stringify(o)); return J(res, 200, { ok: 1 }); }
  }
  throw E(404, 'Ruta no encontrada');
}
/* ---------- Respaldo automático (solo modo local): una copia de la base por día en data/respaldos (se conservan 14).
   En línea, Turso ya guarda copias y permite restaurar a un punto anterior; además queda el respaldo JSON en Más › Ajustes. ---------- */
const RES = path.join(DIR, 'respaldos');
async function respaldoAuto() {
  if (!lite) return;
  try { fs.mkdirSync(RES, { recursive: true }); const f = path.join(RES, 'gotacero_' + now().slice(0, 10) + '.db');
    if (!fs.existsSync(f)) { lite.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`); await audit(null, 'Respaldo automático', path.basename(f)); }
    fs.readdirSync(RES).filter(x => x.endsWith('.db')).sort().slice(0, -14).forEach(x => fs.unlinkSync(path.join(RES, x)));
  } catch (e) { console.error('Respaldo automático falló:', e.message); }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const servidor = http.createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/healthz') { res.writeHead(200); return res.end('ok'); }
    if (p.startsWith('/api/')) return await api(req, res, p.slice(5).split('/'));
    const f = path.join(PUB, p === '/' ? 'index.html' : p);
    if (!f.startsWith(PUB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' }); fs.createReadStream(f).pipe(res);
  } catch (e) { if (!e.s) console.error(e); if (!res.headersSent) J(res, e.s || 500, { error: e.s ? e.message : 'Error interno del servidor' }); }
});
iniciarBD().then(async () => {
  await respaldoAuto(); if (lite) setInterval(respaldoAuto, 36e5).unref();
  servidor.listen(PORT, () => console.log(`Gota Cero en http://localhost:${PORT}  · base de datos: ${REMOTO ? 'Turso (en línea)' : 'archivo local'}  (usuario inicial: admin@gotacero.mx / ${process.env.ADMIN_CLAVE ? 'la clave de ADMIN_CLAVE' : 'Admin1234 — cámbiala en Mi cuenta'})`));
}).catch(e => { console.error('No se pudo iniciar la base de datos:', e.message); process.exit(1); });
