'use strict';
/* GOTA CERO · interfaz web. Todos los datos viven en el servidor (SQLite) y se piden a la API /api.
   Los permisos reales se validan en el servidor; aquí solo se muestran las opciones que corresponden al rol.
   No hay módulos de pipas: el abastecimiento es por toma de agua. */
let TOKEN = sessionStorage.getItem('gc') || '', D = null;
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const fmt = n => Math.round(n || 0).toLocaleString('es-MX');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const today = () => { const t = new Date(); t.setHours(12, 0, 0, 0); return t; };
const fd = s => s ? s.slice(0, 10).split('-').reverse().join('/') : '—';
const fh = s => s ? fd(s) + ' ' + s.slice(11, 16) : '—';
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ROL = { admin: 'Administrador', direccion: 'Dirección', administracion: 'Administración', mantenimiento: 'Mantenimiento', informatica: 'Informática', docente: 'Docente', alumno: 'Alumno' };
const TIPOS = ['Llave o grifo', 'Sanitario', 'Tubería', 'Bebedero', 'Tinaco o cisterna', 'Otro'];
const EST = { pendiente: 'Pendiente', atencion: 'En atención', solucionada: 'Solucionada' };
const can = c => D.usuario.caps.includes(c);

/* ---------- API y sesión ---------- */
async function api(m, u, b) {
  const r = await fetch('/api/' + u, { method: m, headers: Object.assign({ 'Content-Type': 'application/json' }, TOKEN ? { Authorization: 'Bearer ' + TOKEN } : {}), body: b ? JSON.stringify(b) : undefined });
  let j = {}; try { j = await r.json(); } catch (e) { /* respuesta vacía */ }
  if (r.status === 401 && TOKEN) { salir(true); throw new Error('Tu sesión terminó. Inicia sesión de nuevo.'); }
  if (!r.ok) throw new Error(j.error || 'Error del servidor'); return j;
}
const go = async (fn, msg) => { try { await fn(); await cargar(); if (msg) toast(msg); } catch (e) { alert(e.message); } };
function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, 3500); }
function salir(forzado) { if (!forzado && TOKEN) fetch('/api/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN } }); TOKEN = ''; D = null; sessionStorage.removeItem('gc'); close(); ['app', 'dock'].forEach(i => $('#' + i).hidden = true); $('#login').hidden = false; }
$('#lf').onsubmit = async e => {
  e.preventDefault(); $('#lerr').textContent = '';
  try { const f = new FormData(e.target), r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ correo: f.get('correo'), clave: f.get('clave') }) }), j = await r.json();
    if (!r.ok) throw new Error(j.error); TOKEN = j.token; sessionStorage.setItem('gc', TOKEN); e.target.reset(); await cargar(); } catch (x) { $('#lerr').textContent = x.message; }
};
const mostrarAcceso = registro => {
  $('#lf').hidden = registro; $('#rf').hidden = !registro; $('#rmsg').hidden = true;
  $('#lerr').textContent = ''; $('#rerr').textContent = '';
};
$('#show-register').onclick = () => mostrarAcceso(true);
$('#show-login').onclick = () => mostrarAcceso(false);
$('#rf').onsubmit = async e => {
  e.preventDefault(); $('#rerr').textContent = '';
  const f = new FormData(e.target), clave = String(f.get('clave') || ''), confirmar = String(f.get('confirmar') || '');
  if (clave !== confirmar) { $('#rerr').textContent = 'Las contraseñas no coinciden.'; return; }
  try {
    const r = await fetch('/api/registro', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: f.get('nombre'), correo: f.get('correo'), clave }) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || 'No se pudo enviar la solicitud.');
    e.target.reset(); mostrarAcceso(false); $('#rmsg').textContent = 'Tu solicitud fue enviada. Un administrador debe autorizar tu cuenta antes de que puedas iniciar sesión.'; $('#rmsg').hidden = false;
  } catch (x) { $('#rerr').textContent = x.message; }
};
async function cargar() {
  D = await api('GET', 'datos');
  ['cisternas', 'lecturas', 'consumos', 'fugas', 'mantenimiento', 'metas', 'ubicaciones'].forEach(k => D[k] = D[k] || []);
  ['alumnos', 'docentes', 'personal', 'alto', 'bajo', 'umbral_consumo'].forEach(k => D.cfg[k] = +D.cfg[k]);
  if (!UI.ini) { UI.ini = 1; UI.f = can('ver') ? 'todo' : 'fuga'; } render();
}

/* ---------- Cálculos ---------- */
const G = { total: c => c.litros || 0, alumnos: c => c.litros_alumnos || 0, docentes: c => c.litros_docentes || 0, personal: c => c.litros_personal || 0 };
function range(p, off) {
  const t = today(); let s, e;
  if (p === 'dia') { s = e = addDays(t, -off); }
  else if (p === 'semana') { s = addDays(t, -((t.getDay() + 6) % 7) - 7 * off); e = addDays(s, 6); }
  else if (p === 'mes') { s = new Date(t.getFullYear(), t.getMonth() - off, 1, 12); e = new Date(t.getFullYear(), t.getMonth() - off + 1, 0, 12); }
  else { s = new Date(t.getFullYear() - off, 0, 1, 12); e = new Date(t.getFullYear() - off, 11, 31, 12); }
  return { s: iso(s), e: iso(e) };
}
const enr = (L, r) => L.filter(c => c.fecha >= r.s && c.fecha <= r.e);
const sum = (g, p, off) => enr(D.consumos, range(p, off)).reduce((a, c) => a + G[g](c), 0);
const dias = (p, off) => new Set(enr(D.consumos, range(p, off)).map(c => c.fecha)).size;
const prom = (d, h) => { const L = D.consumos.filter(c => c.fecha >= d && c.fecha <= h), n = new Set(L.map(c => c.fecha)).size; return n ? L.reduce((a, c) => a + c.litros, 0) / n : null; };
const PN = { dia: 'Día', semana: 'Semana', mes: 'Mes', anio: 'Año' };
const CUR = { dia: 'Hoy', semana: 'Esta semana', mes: 'Este mes', anio: 'Este año' };
const PREV = { dia: 'Ayer', semana: 'Semana anterior', mes: 'Mes anterior', anio: 'Año anterior' };
const cmp = (a, b) => b > 0 ? (a >= b ? '▲ ' : '▼ ') + Math.abs(Math.round((a - b) / b * 100)) + '%' : 'sin datos previos';
const cls = (a, b) => b > 0 ? (a >= b ? 'up' : 'down') : '';
const nivel = p => p >= D.cfg.alto ? ['Alto', 'ok'] : p >= D.cfg.bajo ? ['Medio', 'mid'] : ['Bajo', 'bad'];
const badge = p => { if (p == null) return '<span class="bd">sin datos</span>'; const n = nivel(p); return `<span class="bd ${n[1]}">${n[0]} ${Math.round(p)}%</span>`; };
const CIS = () => D.cisternas.filter(c => c.estado !== 'inactiva');
const lastLect = id => D.lecturas.filter(l => l.cisterna_id === id).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id)[0];
const avgPct = (id, n) => { const m = iso(addDays(today(), -n)), a = D.lecturas.filter(l => l.cisterna_id === id && l.fecha.slice(0, 10) > m); return a.length ? a.reduce((x, l) => x + l.nivel, 0) / a.length : null; };
const cisName = id => (D.cisternas.find(c => c.id === id) || { nombre: '(eliminada)' }).nombre;
const cuenta = e => D.fugas.filter(f => f.estado === e).length;
const GR = [['alumnos', 'Alumnos'], ['docentes', 'Docentes'], ['personal', 'Personal escolar']];
const personas = p => { const d = dias(p, 0); return GR.map(g => { const n = D.cfg[g[0]] || 0, l = sum(g[0], p, 0), lp = sum(g[0], p + '', 1); return { nom: g[1], n, l, lp, pp: n && l ? l / n : null, dia: d && l ? l / d : null }; }); };
const agua = () => { let c = 0, l = 0; CIS().forEach(x => { const r = lastLect(x.id); if (r) { c += x.capacidad; l += x.capacidad * r.nivel / 100; } }); return c ? l / c * 100 : null; };
const horas = f => (new Date(f.fecha_solucion) - new Date(f.fecha_reporte)) / 36e5;
const tAt = L => { const r = L.filter(f => f.fecha_solucion); return r.length ? r.reduce((a, f) => a + horas(f), 0) / r.length : null; };
const hTxt = h => h == null ? '—' : h < 48 ? h.toFixed(1) + ' h' : (h / 24).toFixed(1) + ' días';
const lbase = () => D.cfg.lb_desde && D.cfg.lb_hasta ? prom(D.cfg.lb_desde, D.cfg.lb_hasta) : null;
const nFugas = (r) => D.fugas.filter(f => f.fecha_reporte.slice(0, 10) >= r.s && f.fecha_reporte.slice(0, 10) <= r.e);

/* Alertas: nivel bajo, consumo anormal y fugas urgentes sin atender */
function alertas() {
  const A = []; if (!can('ver')) return A;
  CIS().forEach(c => { const l = lastLect(c.id); if (l && l.nivel < D.cfg.bajo) A.push(['bad', `${c.nombre} tiene nivel bajo (${Math.round(l.nivel)}%)`]); });
  const M = {}; D.consumos.forEach(c => M[c.fecha] = (M[c.fecha] || 0) + c.litros); /* total por día: puede haber varios registros el mismo día */
  const F = Object.keys(M).sort().reverse(), hf = F[0];
  if (hf) { const dw = x => new Date(x + 'T12:00').getDay(), pv = F.filter(f => f !== hf && dw(f) === dw(hf)).slice(0, 4);
    if (pv.length >= 3) { const pr = pv.reduce((a, f) => a + M[f], 0) / pv.length; if (M[hf] > pr * (1 + D.cfg.umbral_consumo / 100)) A.push(['mid', `Consumo anormal el ${fd(hf)}: ${fmt(M[hf])} L (lo habitual ese día: ${fmt(pr)} L)`]); } }
  D.fugas.filter(f => f.estado === 'pendiente' && f.prioridad === 'alta').forEach(f => A.push(['bad', `Fuga de prioridad alta sin atender: ${f.folio} · ${f.ubicacion}`]));
  return A;
}

/* ---------- Pantalla principal ---------- */
const UI = { f: 'todo', d: iso(addDays(today(), -30)), h: iso(today()), pr: 'mes', rt: 'resumen', rd: iso(addDays(today(), -30)), rh: iso(today()) };
function estado() {
  const a = agua(), n = a == null ? ['', 'mu'] : nivel(a), hoy = sum('total', 'dia', 0), ay = sum('total', 'dia', 1), ab = cuenta('pendiente') + cuenta('atencion'), poblacion = D.cfg.alumnos + D.cfg.docentes + D.cfg.personal, mes = sum('total', 'mes', 0), dm = dias('mes', 0);
  return `<div><small>Agua en cisternas</small><div class="ring" style="--p:${a || 0};--c:var(--${n[1]})"><b>${a == null ? '—' : Math.round(a) + '%'}</b></div><em>${a == null ? 'sin lecturas' : 'nivel ' + n[0].toLowerCase()}</em></div>
  <div><small>Consumo de hoy</small><strong>${fmt(hoy)} L</strong><em class="${cls(hoy, ay)}">${cmp(hoy, ay)} vs ayer</em></div>
  <div><small>Consumo del mes</small><strong>${fmt(mes)} L</strong><em>${poblacion && dm ? (mes / dm / poblacion).toFixed(1) + ' L por persona al día' : 'prom. diario ' + (dm ? fmt(mes / dm) + ' L' : '—')}</em></div>
  <div><small>Fugas abiertas</small><strong style="color:var(--${ab ? 'bad' : 'ok'})">${ab}</strong><em>${cuenta('pendiente')} pendientes · ${cuenta('atencion')} en atención</em></div>`;
}
const FIL = [['todo', 'Todo'], ['consumo', 'Consumo'], ['nivel', 'Niveles'], ['fuga', 'Fugas'], ['abiertas', 'Fugas abiertas']];
function eventos() {
  const d = UI.d, h = UI.h, f = UI.f, E = [], en = x => x.slice(0, 10) >= d && x.slice(0, 10) <= h, del = (t, id) => can('borrar') ? `<button class="del" data-act="del" data-t="${t}" data-id="${id}" aria-label="Quitar">×</button>` : '';
  if (can('ver') && (f === 'todo' || f === 'consumo')) D.consumos.filter(c => en(c.fecha)).forEach(c => E.push({ t: c.fecha + 'T00:00', hora: '', col: 'var(--ac)', ti: `Consumo: ${fmt(c.litros)} L${c.cisterna_id ? ' · ' + esc(cisName(c.cisterna_id)) : ''}`, de: (c.lectura_inicial != null ? `Medidor ${fmt(c.lectura_inicial)} → ${fmt(c.lectura_final)} · ` : '') + `Alumnos ${fmt(c.litros_alumnos)} · Docentes ${fmt(c.litros_docentes)} · Personal ${fmt(c.litros_personal)}${c.observaciones ? ' · ' + esc(c.observaciones) : ''}`, x: del('consumos', c.id) }));
  if (can('ver') && (f === 'todo' || f === 'nivel')) D.lecturas.filter(l => en(l.fecha)).forEach(l => E.push({ t: l.fecha, hora: l.fecha.slice(11, 16), col: '#60a5fa', ti: `${esc(cisName(l.cisterna_id))} al ${l.nivel}%`, de: l.fuga_id ? `Descuento por fuga: −${fmt(l.litros_desc)} L` : 'Lectura de nivel · ' + nivel(l.nivel)[0], x: del('lecturas', l.id) }));
  if (f === 'todo' || f === 'fuga' || f === 'abiertas') D.fugas.filter(x => f === 'abiertas' ? x.estado !== 'solucionada' : en(x.fecha_reporte)).forEach(x => E.push({ t: x.fecha_reporte, hora: x.fecha_reporte.slice(11, 16), id: x.id,
    col: x.estado === 'solucionada' ? 'var(--ok)' : x.prioridad === 'alta' ? 'var(--bad)' : 'var(--mid)', ti: `Fuga ${x.folio} · ${esc(x.ubicacion)}`, de: `${esc(x.tipo || '')}${x.tipo ? ' · ' : ''}${esc(x.descripcion)} · prioridad ${x.prioridad}`, x: `<span class="tag" style="color:${x.estado === 'solucionada' ? 'var(--ok)' : 'var(--mid)'}">${EST[x.estado]}</span>` }));
  return E.sort((a, b) => b.t.localeCompare(a.t));
}
const etiqueta = s => s === iso(today()) ? 'Hoy' : s === iso(addDays(today(), -1)) ? 'Ayer' : fd(s);
function render() {
  $('#login').hidden = true; $('#app').hidden = false; $('#dock').hidden = false;
  $('#fecha').textContent = new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  $('#quien').textContent = D.usuario.nombre + ' · ' + ROL[D.usuario.rol];
  const b = $('#demo'), dm = D.cisternas.some(c => c.demo) || D.consumos.some(c => c.demo); b.hidden = !dm; b.innerHTML = 'Hay <b>datos de ejemplo (ficticios)</b>. Se borran en Más › Ajustes.';
  $('#alertas').innerHTML = alertas().map(a => `<div class="alerta ${a[0]}">⚠ ${esc(a[1])}</div>`).join('');
  const v = can('ver'); $('#estado').hidden = !v; if (v) $('#estado').innerHTML = estado();
  $('#filtros').innerHTML = (v ? FIL : FIL.filter(x => x[0] === 'fuga')).map(x => `<button class="chip ${UI.f === x[0] ? 'on' : ''}" data-act="f" data-v="${x[0]}">${x[1] === 'Fugas' && !v ? 'Mis reportes' : x[1]}</button>`).join('') + `<label>Desde<input type="date" data-ui="d" value="${UI.d}"></label><label>Hasta<input type="date" data-ui="h" value="${UI.h}"></label>`;
  const E = eventos().slice(0, 150); let ult = '';
  $('#feed').innerHTML = E.map(e => { const dia = e.t.slice(0, 10), cab = dia !== ult ? `<li class="dia">${etiqueta(dia)}</li>` : ''; ult = dia;
    return `${cab}<li class="ev ${e.id ? 'clic' : ''}" ${e.id ? `data-act="verFuga" data-id="${e.id}"` : ''}><time>${e.hora}</time><i class="pt" style="background:${e.col}"></i><div><b>${e.ti}</b><small>${e.de}</small></div><div>${e.x}</div></li>`; }).join('') || '<li class="vacio">No hay registros en este filtro.</li>';
  $('#dock').innerHTML = (can('consumo') ? '<button data-act="addConsumo">+ Consumo</button>' : '') + (can('nivel') ? '<button data-act="addNivel">+ Nivel</button>' : '') + (can('fuga') ? '<button class="fuga" data-act="addFuga">+ Fuga</button>' : '') + (v ? '<button class="res" data-act="resumen">Resumen</button>' : '') + '<button data-act="menu">Más</button>';
}

/* ---------- Panel lateral ---------- */
const fld = (l, n, t, x) => `<label>${l}<input name="${n}" type="${t || 'text'}" ${x || ''}></label>`;
const sel = (l, n, o, v) => `<label>${l}<select name="${n}">${o.map(x => `<option value="${esc(x[0])}" ${String(x[0]) === String(v) ? 'selected' : ''}>${esc(x[1])}</option>`).join('')}</select></label>`;
const tbl = (h, rows) => `<table><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${h.length}" class="muted">Sin registros.</td></tr>`}</table>`;
function panel(t, html, n) { UI.dn = n || ''; $('#dt').textContent = t; $('#db').innerHTML = html; $('#drawer').hidden = false; $('#velo').hidden = false; $('#drawer').scrollTop = 0; }
function formPanel(t, html, fn, lbl) {
  panel(t, `<form id="f">${html}<button class="btn">${lbl || 'Guardar'}</button><button type="button" class="btn g" data-act="close">Cancelar</button></form>`);
  $('#f').onsubmit = async e => { e.preventDefault(); const b = e.submitter; b.disabled = true; try { const m = await fn(new FormData(e.target)); await cargar(); close(); if (m) toast(m); } catch (x) { alert(x.message); } finally { b.disabled = false; } };
}
const close = () => { $('#drawer').hidden = true; $('#velo').hidden = true; };
const foto = file => new Promise(res => {
  if (!file || !file.size) return res('');
  const fr = new FileReader();
  fr.onload = () => { const im = new Image(); im.onload = () => { const k = Math.min(1, 640 / im.width), c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.7)); }; im.onerror = () => res(''); im.src = fr.result; };
  fr.readAsDataURL(file);
});
const chips = (k, cur, o, a) => `<div class="chips">${o.map(x => `<button class="chip ${x[0] === cur ? 'on' : ''}" data-act="${a}" data-v="${x[0]}">${x[1]}</button>`).join('')}</div>`;
function barras(p) {
  const N = { dia: 14, semana: 12, mes: 12, anio: 3 }[p], v = []; for (let i = N - 1; i >= 0; i--) v.push([range(p, i).s, sum('total', p, i)]);
  const mx = Math.max(...v.map(x => x[1]), 1); return `<div class="barras">${v.map(x => `<i title="${fd(x[0])}: ${fmt(x[1])} L" style="height:${x[1] / mx * 100}%"></i>`).join('')}</div>`;
}
function resumen() {
  const p = UI.pr, a = sum('total', p, 0), b = sum('total', p, 1), d = dias(p, 0), P = personas(p), r = range(p, 0), pob = D.cfg.alumnos + D.cfg.docentes + D.cfg.personal;
  const hoy = nFugas(range('dia', 0)).length, sem = nFugas(range('semana', 0)).length, mes = nFugas(range('mes', 0)).length, lit = D.fugas.reduce((s, f) => s + (f.litros || 0), 0);
  const lad = D.cfg.alumnos && d && P[0].l ? P[0].l / D.cfg.alumnos / d : null;
  const Z = {}; D.fugas.forEach(f => { Z[f.ubicacion] = Z[f.ubicacion] || [0, 0]; Z[f.ubicacion][0]++; Z[f.ubicacion][1] += f.litros || 0; });
  const zonas = Object.entries(Z).sort((x, y) => y[1][0] - x[1][0] || y[1][1] - x[1][1]).slice(0, 5);
  panel('Resumen', `${chips('pr', p, Object.entries(PN), 'pr')}<p class="gran">${fmt(a)} L</p><p class="muted">${CUR[p]} · ${PREV[p].toLowerCase()}: ${fmt(b)} L · <span class="${cls(a, b)}">${cmp(a, b)}</span> · promedio diario ${d ? fmt(a / d) : '—'} L</p>${barras(p)}
  <h4>Consumo por persona</h4><dl>${P.map(x => `<div><dt>${x.nom}${x.n ? ' (' + fmt(x.n) + ')' : ''}</dt><dd>${x.l ? fmt(x.l) + ' L' : 'sin desglose'}${x.pp ? ' · ' + x.pp.toFixed(1) + ' L c/u' : ''}<br><span class="muted">${x.dia ? fmt(x.dia) + ' L/día · ' : ''}<span class="${cls(x.l, x.lp)}">${cmp(x.l, x.lp)}</span></span></dd></div>`).join('')}
  <div><dt>Toda la comunidad${pob ? ' (' + fmt(pob) + ')' : ''}</dt><dd>${pob && a ? (a / pob).toFixed(1) + ' L por persona' : '—'}</dd></div><div><dt>Litros por alumno al día</dt><dd>${lad ? lad.toFixed(1) + ' L' : 'sin dato'}</dd></div></dl>
  <h4>Cisternas</h4><dl>${CIS().map(c => { const l = lastLect(c.id); return `<div><dt>${esc(c.nombre)}<br><span class="muted">${l ? 'lectura ' + fh(l.fecha) : ''}</span></dt><dd>Actual ${badge(l ? l.nivel : null)}<br>Semana ${badge(avgPct(c.id, 7))}<br>Mes ${badge(avgPct(c.id, 30))}</dd></div>`; }).join('') || '<p class="muted">Sin cisternas.</p>'}</dl>
  <h4>Fugas</h4><dl><div><dt>Total registradas</dt><dd>${D.fugas.length}</dd></div><div><dt>Pendientes / En atención / Solucionadas</dt><dd>${cuenta('pendiente')} / ${cuenta('atencion')} / ${cuenta('solucionada')}</dd></div><div><dt>Registradas hoy / semana / mes</dt><dd>${hoy} / ${sem} / ${mes}</dd></div>
  <div><dt>Agua desperdiciada (estimada)</dt><dd>${fmt(lit)} L</dd></div><div><dt>Tiempo de atención promedio</dt><dd>${hTxt(tAt(D.fugas))}</dd></div></dl>
  <h4>Zonas con más fugas</h4><dl>${zonas.map(z => `<div><dt>${esc(z[0])}</dt><dd>${z[1][0]} fuga(s) · ${fmt(z[1][1])} L</dd></div>`).join('') || '<p class="muted">Sin fugas registradas.</p>'}</dl>`, 'resumen');
}
function metas() {
  const lb = lbase(), r30 = { s: iso(addDays(today(), -29)), e: iso(today()) }, act = prom(r30.s, r30.e), lit = D.fugas.reduce((s, f) => s + (f.litros || 0), 0);
  const antes = D.cfg.lb_desde && D.cfg.lb_hasta ? { s: D.cfg.lb_desde, e: D.cfg.lb_hasta } : null, fa = antes ? nFugas(antes) : [], fd2 = nFugas(r30), ahorro = lb && act != null ? Math.max(0, (lb - act) * new Set(enr(D.consumos, r30).map(c => c.fecha)).size) : null;
  const mc = D.metas.map(m => { const real = prom(m.periodo + '-01', m.periodo + '-31'), ob = lb != null ? lb * (1 - m.porcentaje_reduccion / 100) : m.consumo_objetivo, pas = m.periodo < iso(today()).slice(0, 7);
    return [m.periodo, m.porcentaje_reduccion + '%', ob != null ? fmt(ob) + ' L/día' : '—', real != null ? fmt(real) + ' L/día' : '—', real == null ? 'Sin datos' : real <= ob ? '<span class="bd ok">Cumple</span>' : pas ? '<span class="bd bad">No cumplida</span>' : '<span class="bd mid">En curso</span>', can('metas') ? `<button class="mini" data-act="del" data-t="metas" data-id="${m.id}" data-re="metas">×</button>` : '']; });
  panel('Línea base y metas', `<h4>Antes y después</h4>${lb == null ? '<p class="muted">Define el periodo de la línea base (por ejemplo, el primer mes) en Más › Ajustes.</p>' : ''}
  ${tbl(['Indicador', 'Antes (línea base)', 'Después (últimos 30 días)'], [['Consumo promedio', lb != null ? fmt(lb) + ' L/día' : '—', act != null ? fmt(act) + ' L/día' : '—'], ['Fugas reportadas', antes ? fa.length : '—', fd2.length], ['Tiempo de atención', hTxt(tAt(fa)), hTxt(tAt(fd2))]])}
  <h4>Impacto ambiental</h4><dl><div><dt>Agua ahorrada vs. línea base (30 días)</dt><dd>${ahorro != null ? fmt(ahorro) + ' L' : '—'}</dd></div><div><dt>Agua perdida en fugas (estimada)</dt><dd>${fmt(lit)} L</dd></div></dl>
  <h4>Metas de reducción</h4>${tbl(['Mes', 'Meta', 'Objetivo', 'Real', 'Estado', ''], mc)}
  ${can('metas') ? `<form data-form="meta"><h4>Nueva meta</h4><div class="dr">${fld('Mes', 'periodo', 'month', 'required')}${fld('Reducción (%)', 'porcentaje_reduccion', 'number', 'min="1" max="100" required')}</div><button class="btn">Agregar meta</button></form>` : ''}`, 'metas');
}
function mantenimiento() {
  const L = D.mantenimiento.slice().sort((a, b) => b.fecha.localeCompare(a.fecha)), fg = id => (D.fugas.find(f => f.id === id) || {}).folio || '—';
  panel('Mantenimiento', `${tbl(['Fecha', 'Actividad', 'Fuga', 'Responsable', 'Costo', ''], L.map(m => [fd(m.fecha), esc(m.actividad) + (m.observaciones ? `<br><span class="muted">${esc(m.observaciones)}</span>` : ''), fg(m.fuga_id), esc(m.responsable), m.costo != null ? '$' + fmt(m.costo) : '—', can('atender') ? `<button class="mini" data-act="del" data-t="mantenimiento" data-id="${m.id}" data-re="mantenimiento">×</button>` : '']))}
  ${can('atender') ? `<form data-form="mant"><h4>Registrar acción</h4>${fld('Actividad realizada', 'actividad', 'text', 'required')}${sel('Fuga relacionada', 'fuga_id', [['', 'Ninguna'], ...D.fugas.map(f => [f.id, f.folio + ' · ' + f.ubicacion])])}<div class="dr">${fld('Fecha', 'fecha', 'date', `value="${iso(today())}"`)}${fld('Responsable', 'responsable', 'text', `value="${esc(D.usuario.nombre)}"`)}</div>${fld('Observaciones', 'observaciones')}${fld('Costo ($)', 'costo', 'number', 'min="0" step="0.01"')}<button class="btn">Guardar</button></form>` : ''}`, 'mantenimiento');
}
const TIPS = ['Reporta cualquier fuga de inmediato, por pequeña que sea: una llave que gotea pierde decenas de litros al día.', 'Cierra bien las llaves después de usarlas y no las dejes corriendo mientras te enjabonas.', 'Usa el agua de los bebederos solo para beber; llena tu botella en lugar de dejar correr el agua.', 'Avisa si un sanitario no deja de correr o la palanca queda atorada.', 'Riega las áreas verdes temprano o al atardecer, y solo cuando haga falta.', 'Barre en lugar de lavar patios y pasillos con manguera.', 'Revisa los niveles de las cisternas con la misma frecuencia para detectar consumos anormales.', 'Comparte las metas de ahorro del plantel con alumnos y docentes y celebra cuando se cumplan.'];
const recomendaciones = () => panel('Recomendaciones de ahorro', `<ul>${TIPS.map(t => `<li>${t}</li>`).join('')}</ul>`, 'recomendaciones');
function repData() {
  const d = UI.rd, h = UI.rh, t = UI.rt, en = x => x.slice(0, 10) >= d && x.slice(0, 10) <= h, C = D.consumos.filter(c => c.fecha >= d && c.fecha <= h).sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (t === 'consumo') return { head: ['Fecha', 'Cisterna', 'Lectura inicial', 'Lectura final', 'Alumnos (L)', 'Docentes (L)', 'Personal (L)', 'Total (L)', 'Observaciones'], rows: [...C.map(c => [fd(c.fecha), c.cisterna_id ? cisName(c.cisterna_id) : 'Toma general', c.lectura_inicial ?? '', c.lectura_final ?? '', c.litros_alumnos ?? '', c.litros_docentes ?? '', c.litros_personal ?? '', c.litros, c.observaciones || '']), ['TOTAL', '', '', '', '', '', '', C.reduce((a, c) => a + c.litros, 0), '']] };
  if (t === 'niveles') return { head: ['Fecha y hora', 'Cisterna', 'Nivel (%)', 'Clasificación', 'Origen'], rows: D.lecturas.filter(l => en(l.fecha)).sort((a, b) => a.fecha.localeCompare(b.fecha)).map(l => [fh(l.fecha), cisName(l.cisterna_id), l.nivel, nivel(l.nivel)[0], l.fuga_id ? 'Descuento por fuga' : l.fuente]) };
  if (t === 'fugas') return { head: ['Folio', 'Fecha', 'Ubicación', 'Tipo', 'Descripción', 'Reporta', 'Prioridad', 'Estado', 'Litros est.', 'Atención', 'Solución'], rows: D.fugas.filter(f => en(f.fecha_reporte)).sort((a, b) => a.fecha_reporte.localeCompare(b.fecha_reporte)).map(f => [f.folio, fh(f.fecha_reporte), f.ubicacion, f.tipo || '', f.descripcion, f.reporta, f.prioridad, EST[f.estado], f.litros || '', fh(f.fecha_atencion), f.fecha_solucion ? fh(f.fecha_solucion) + ' · ' + (f.solucion || '') : '']) };
  if (t === 'mantenimiento') return { head: ['Fecha', 'Actividad', 'Responsable', 'Observaciones', 'Costo'], rows: D.mantenimiento.filter(m => en(m.fecha)).map(m => [fd(m.fecha), m.actividad, m.responsable || '', m.observaciones || '', m.costo ?? '']) };
  const tot = C.reduce((a, c) => a + c.litros, 0), nd = new Set(C.map(c => c.fecha)).size, pob = D.cfg.alumnos + D.cfg.docentes + D.cfg.personal, F = D.fugas.filter(f => en(f.fecha_reporte));
  return { head: ['Indicador', 'Valor'], rows: [['Periodo', fd(d) + ' al ' + fd(h)], ['Consumo total (L)', fmt(tot)], ['Días con registro', nd], ['Consumo promedio diario (L)', nd ? fmt(tot / nd) : '—'], ['Litros por persona al día', nd && pob ? (tot / nd / pob).toFixed(2) : '—'],
    ['Fugas registradas', F.length], ['Fugas solucionadas', F.filter(f => f.estado === 'solucionada').length], ['Agua perdida en fugas (L, estimada)', fmt(F.reduce((a, f) => a + (f.litros || 0), 0))], ['Tiempo de atención promedio', hTxt(tAt(F))], ...CIS().map(c => { const L = D.lecturas.filter(l => l.cisterna_id === c.id && en(l.fecha)); return ['Nivel promedio · ' + c.nombre, L.length ? Math.round(L.reduce((a, l) => a + l.nivel, 0) / L.length) + '%' : '—']; })] };
}
const uis = (l, k, o) => `<label>${l}<select data-ui="${k}">${o.map(x => `<option value="${x[0]}" ${x[0] === UI[k] ? 'selected' : ''}>${x[1]}</option>`).join('')}</select></label>`;
function reportes() {
  const R = repData();
  panel('Reportes', `${uis('Tipo de reporte', 'rt', [['resumen', 'Resumen del periodo (mensual)'], ['consumo', 'Consumo de agua'], ['niveles', 'Niveles de cisternas'], ['fugas', 'Fugas'], ['mantenimiento', 'Mantenimiento']])}
  <div class="dr"><label>Desde<input type="date" data-ui="rd" value="${UI.rd}"></label><label>Hasta<input type="date" data-ui="rh" value="${UI.rh}"></label></div>
  <button class="btn" data-act="csv">Descargar CSV</button><button class="btn g" data-act="print">Imprimir</button><p></p>${tbl(R.head, R.rows.map(r => r.map(x => esc(x))))}`, 'reportes');
}
async function usuarios() {
  const L = await api('GET', 'usuarios');
  const pendientes = L.filter(u => u.estado === 'pendiente');
  const solicitudes = pendientes.length ? (D.usuario.rol === 'admin' ? tbl(['Solicitud de cuenta', 'Acciones'], pendientes.map(u => [`<b>${esc(u.nombre)}</b><br><span class="muted">${esc(u.correo)}</span><br><span class="bd mid">Pendiente</span>`, `<button class="mini" data-act="uEst" data-id="${u.id}" data-v="activo">Autorizar</button> <button class="mini" data-act="uEst" data-id="${u.id}" data-v="rechazado">Rechazar</button>`])) : '<p class="muted">Hay solicitudes pendientes. Solo un administrador puede autorizarlas o rechazarlas.</p>') : '<p class="muted">No hay solicitudes pendientes.</p>';
  panel('Usuarios', `<h4>Solicitudes de registro (${pendientes.length})</h4>${solicitudes}<h4>Usuarios registrados</h4>${tbl(['Usuario', 'Rol', 'Estado'], L.map(u => [`${esc(u.nombre)}<br><span class="muted">${esc(u.correo)}</span>`, `<select data-ur="${u.id}" ${u.estado === 'pendiente' || u.estado === 'rechazado' ? 'disabled' : ''}>${Object.entries(ROL).map(r => `<option value="${r[0]}" ${r[0] === u.rol ? 'selected' : ''}>${r[1]}</option>`).join('')}</select>`,
    `${u.estado}<br>${u.id !== D.usuario.id && u.estado !== 'pendiente' && u.estado !== 'rechazado' ? `<button class="mini" data-act="uEst" data-id="${u.id}" data-v="${u.estado === 'activo' ? 'inactivo' : 'activo'}">${u.estado === 'activo' ? 'Desactivar' : 'Activar'}</button> ` : ''}<button class="mini" data-act="uEmail" data-id="${u.id}" data-correo="${esc(u.correo)}">Modificar correo</button> <button class="mini" data-act="uPass" data-id="${u.id}">Nueva contraseña</button>`]))}
  <form data-form="nu"><h4>Nuevo usuario (alta administrativa)</h4>${fld('Nombre', 'nombre', 'text', 'required')}${fld('Correo', 'correo', 'email', 'required')}${sel('Rol', 'rol', Object.entries(ROL), 'alumno')}${fld('Contraseña (mínimo 8 caracteres)', 'clave', 'password', 'required minlength="8"')}<button class="btn">Crear usuario</button></form>`, 'usuarios');
}
async function auditoria() {
  const L = await api('GET', 'bitacora');
  panel('Bitácora de cambios', `<p class="muted">Registra quién hizo qué y cuándo (últimos 300 movimientos).</p>${tbl(['Fecha', 'Usuario', 'Acción'], L.map(b => [fh(b.fecha), esc(b.usuario), `${esc(b.accion)}<br><span class="muted">${esc((b.detalle || '').slice(0, 160))}</span>`]))}`, 'auditoria');
}
function ajustes() {
  const c = D.cfg, cu = can('config');
  panel('Ajustes', `${cu ? `<h4>Población y alertas</h4><form data-form="cfg"><div class="dr">${fld('Alumnos', 'alumnos', 'number', `min="0" value="${c.alumnos}"`)}${fld('Docentes', 'docentes', 'number', `min="0" value="${c.docentes}"`)}</div>${fld('Personal escolar', 'personal', 'number', `min="0" value="${c.personal}"`)}
  <div class="dr">${fld('Nivel alto desde (%)', 'alto', 'number', `min="1" max="100" value="${c.alto}"`)}${fld('Nivel bajo debajo de (%)', 'bajo', 'number', `min="1" max="99" value="${c.bajo}"`)}</div>${fld('Alertar consumo que supere lo habitual en (%)', 'umbral_consumo', 'number', `min="1" value="${c.umbral_consumo}"`)}
  <div class="dr">${fld('Línea base desde', 'lb_desde', 'date', `value="${c.lb_desde}"`)}${fld('Línea base hasta', 'lb_hasta', 'date', `value="${c.lb_hasta}"`)}</div><button class="btn">Guardar</button></form>
  <h4>Cisternas</h4><form data-form="cis">${D.cisternas.map(x => `<div class="dr">${fld('Nombre', 'n_' + x.id, 'text', `required value="${esc(x.nombre)}"`)}${fld('Ubicación', 'u_' + x.id, 'text', `value="${esc(x.ubicacion)}"`)}${fld('Capacidad (L)', 'c_' + x.id, 'number', `min="1" required value="${x.capacidad}"`)}${sel('Estado', 'e_' + x.id, [['activa', 'Activa'], ['inactiva', 'Inactiva']], x.estado)}</div><button type="button" class="mini" data-act="del" data-t="cisternas" data-id="${x.id}" data-re="ajustes">Quitar ${esc(x.nombre)}</button>`).join('')}${D.cisternas.length ? '<p></p><button class="btn">Guardar cisternas</button>' : '<p class="muted">Sin cisternas.</p>'}</form>
  <form data-form="ncis"><div class="dr">${fld('Nueva cisterna', 'nombre', 'text', 'required')}${fld('Ubicación', 'ubicacion')}</div>${fld('Capacidad (L)', 'capacidad', 'number', 'min="1" required')}<button class="btn g">Agregar cisterna</button></form>
  <h4>Ubicaciones para reportar fugas</h4><p>${D.ubicaciones.map(u => `<span class="bd">${esc(u.nombre)} <button class="mini" data-act="del" data-t="ubicaciones" data-id="${u.id}" data-re="ajustes">×</button></span> `).join(' ')}</p><form data-form="ub">${fld('Nueva ubicación', 'nombre', 'text', 'required')}<button class="btn g">Agregar</button></form>` : ''}
  <h4>Datos</h4>${can('respaldo') ? '<button class="btn g" data-act="respaldo">Descargar respaldo (JSON)</button>' : ''}${can('usuarios') ? '<button class="btn g" data-act="demoOn">Cargar datos de ejemplo</button><button class="btn r" data-act="demoOff">Borrar datos de ejemplo</button>' : ''}`, 'ajustes');
}
function cuenta_() {
  panel('Mi cuenta', `<p><b>${esc(D.usuario.nombre)}</b><br><span class="muted">${ROL[D.usuario.rol]}</span></p><form data-form="pass"><h4>Cambiar contraseña</h4>${fld('Contraseña actual', 'actual', 'password', 'required')}${fld('Nueva contraseña (mínimo 8 caracteres)', 'nueva', 'password', 'required minlength="8"')}<button class="btn">Cambiar</button></form><h4>Sesión</h4><button class="btn r" data-act="salir">Cerrar sesión</button>`, 'cuenta');
}
function menu() {
  const o = [];
  if (can('ver')) o.push(['metas', 'Línea base y metas', 'Antes y después, impacto ambiental, metas de reducción'], ['mantenimiento', 'Mantenimiento', 'Acciones realizadas en fugas y reparaciones']);
  o.push(['recomendaciones', 'Recomendaciones de ahorro', 'Buenas prácticas para la comunidad escolar']);
  if (can('reportes')) o.push(['reportes', 'Reportes', 'Mensual, consumo, niveles, fugas · CSV e impresión']);
  if (can('usuarios')) o.push(['usuarios', 'Usuarios y roles', 'Altas, roles, activar y restablecer contraseñas']);
  if (can('bitacora')) o.push(['auditoria', 'Bitácora de cambios', 'Quién hizo qué y cuándo']);
  if (can('config') || can('respaldo') || can('usuarios')) o.push(['ajustes', 'Ajustes', 'Población, cisternas, ubicaciones, respaldo']);
  o.push(['cuenta', 'Mi cuenta', 'Contraseña y cerrar sesión']);
  panel('Más', `<div class="menu">${o.map(x => `<button data-act="${x[0]}"><b>${x[1]}</b><small>${x[2]}</small></button>`).join('')}</div>`, 'menu');
}

/* ---------- Acciones ---------- */
const download = (n, t, ty) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: ty })); a.download = n; a.click(); };
const num = v => v === '' || v == null ? null : +v;
window.calc = f => { const a = f.elements.lectura_inicial.value, b = f.elements.lectura_final.value; f.querySelector('#cc').textContent = a !== '' && b !== '' ? fmt(b - a) + ' L' : '—'; };
const ACT = {
  close, menu, resumen, metas, mantenimiento, recomendaciones, reportes, usuarios, auditoria, ajustes, cuenta: cuenta_, salir: () => salir(false),
  f: d => { UI.f = d.v; render(); },
  pr: d => { UI.pr = d.v; resumen(); },
  addConsumo() {
    formPanel('Registrar consumo', `${fld('Fecha', 'fecha', 'date', `required value="${iso(today())}"`)}${sel('Cisterna o medidor', 'cisterna_id', [['', 'Toma de agua general'], ...CIS().map(c => [c.id, c.nombre])])}
    <div oninput="calc(this.closest('form'))"><div class="dr">${fld('Lectura inicial (L)', 'lectura_inicial', 'number', 'min="0"')}${fld('Lectura final (L)', 'lectura_final', 'number', 'min="0"')}</div></div>
    <p class="muted">Consumo calculado: <b id="cc">—</b></p>${fld('Consumo total (L), si no usas lecturas', 'litros', 'number', 'min="0"')}
    <h4>Reparto por grupo (opcional)</h4><div class="dr">${fld('Alumnos (L)', 'litros_alumnos', 'number', 'min="0"')}${fld('Docentes (L)', 'litros_docentes', 'number', 'min="0"')}</div>${fld('Personal escolar (L)', 'litros_personal', 'number', 'min="0"')}${fld('Observaciones', 'observaciones')}`,
      async f => { await api('POST', 'consumos', Object.fromEntries(f)); return 'Consumo registrado'; });
    $('#f').addEventListener('input', () => calc($('#f')));
  },
  addNivel() {
    if (!CIS().length) return alert('Primero agrega una cisterna en Más › Ajustes.');
    formPanel('Registrar nivel', `${sel('Cisterna', 'cisterna_id', CIS().map(c => [c.id, c.nombre]))}${fld('Nivel de agua (%)', 'nivel', 'number', 'min="0" max="100" required')}${fld('Fecha y hora', 'fecha', 'datetime-local', `required value="${iso(new Date())}T${pad(new Date().getHours())}:${pad(new Date().getMinutes())}"`)}`,
      async f => { await api('POST', 'lecturas', Object.fromEntries(f)); return 'Nivel registrado'; });
  },
  addFuga() {
    const nv = can('nivel');
    formPanel('Reportar fuga', `${sel('Ubicación de la fuga', 'ubicacion', [...D.ubicaciones.map(u => [u.nombre, u.nombre]), ['', 'Otra (escribir abajo)']])}${fld('Otra ubicación', 'otra')}${sel('Tipo de fuga', 'tipo', TIPOS.map(t => [t, t]))}<label>Descripción del problema<textarea name="descripcion" required></textarea></label>
    <div class="dr">${sel('Prioridad', 'prioridad', [['baja', 'Baja'], ['media', 'Media'], ['alta', 'Alta']], 'media')}${fld('Agua perdida estimada (L)', 'litros', 'number', 'min="0"')}</div>
    ${nv && CIS().length ? sel('Cisterna afectada (se descuenta su nivel)', 'cisterna_id', [...CIS().map(c => [c.id, c.nombre]), ['', 'Ninguna']], CIS()[0].id) : ''}<label>Fotografía (opcional)<input name="foto" type="file" accept="image/*" capture="environment"></label>`,
      async f => { const b = Object.fromEntries(f); b.ubicacion = (b.otra || '').trim() || b.ubicacion; b.foto = await foto(f.get('foto')); const r = await api('POST', 'fugas', b); return `Reporte enviado · Folio ${r.folio} · Estado: Pendiente`; });
  },
  verFuga(d) {
    const x = D.fugas.find(f => f.id === +d.id); if (!x) return;
    const info = `<p><b>${esc(x.ubicacion)}</b> <span class="bd ${x.prioridad}">${x.prioridad}</span><br>${x.tipo ? esc(x.tipo) + ' · ' : ''}${esc(x.descripcion)}<br><span class="muted">${x.folio} · reportó ${esc(x.reporta)} el ${fh(x.fecha_reporte)}${x.litros ? ' · ' + fmt(x.litros) + ' L estimados' : ''}${x.cisterna_id ? ' · descontados de ' + esc(cisName(x.cisterna_id)) : ''}<br>Atención: ${fh(x.fecha_atencion)} · Solución: ${fh(x.fecha_solucion)}${x.fecha_solucion ? ' (' + hTxt(horas(x)) + ')' : ''}</span></p><div id="fotoc"></div>`;
    if (can('atender')) formPanel('Fuga ' + x.folio, info + `${sel('Estado', 'estado', Object.entries(EST), x.estado)}<label>Solución aplicada (obligatoria si queda solucionada)<textarea name="solucion">${esc(x.solucion)}</textarea></label>`, async f => { await api('PATCH', 'fugas/' + x.id, Object.fromEntries(f)); return 'Fuga actualizada'; });
    else panel('Fuga ' + x.folio, info + `<p>Estado: <b>${EST[x.estado]}</b>${x.solucion ? '<br>Solución: ' + esc(x.solucion) : ''}</p>`);
    if (x.tiene_foto) api('GET', 'foto/' + x.id).then(r => { $('#fotoc').innerHTML = `<img class="photo" src="${r.foto}" alt="Fotografía de la fuga">`; }).catch(() => {});
  },
  del(d) { if (!confirm('¿Eliminar este registro? Quedará anotado en la bitácora.')) return; go(() => api('DELETE', d.t + '/' + d.id), 'Eliminado').then(() => { if (d.re && ACT[d.re]) ACT[d.re](); }); },
  csv() { const R = repData(); download('reporte_' + UI.rt + '_' + UI.rd + '_' + UI.rh + '.csv', '\ufeff' + [R.head, ...R.rows].map(r => r.map(x => '"' + String(x == null ? '' : x).replace(/"/g, '""') + '"').join(',')).join('\n'), 'text/csv'); },
  print: () => window.print(),
  respaldo: async () => { try { download('gotacero_respaldo_' + iso(today()) + '.json', JSON.stringify(await api('GET', 'respaldo'), null, 2), 'application/json'); } catch (e) { alert(e.message); } },
  demoOn: () => go(() => api('POST', 'demo'), 'Datos de ejemplo cargados').then(ajustes),
  demoOff: () => confirm('Se borrarán los datos de ejemplo (consumos, cisternas, fugas y usuarios de ejemplo).') && go(() => api('DELETE', 'demo'), 'Datos de ejemplo borrados').then(ajustes),
  uEst: d => go(() => api('PATCH', 'usuarios/' + d.id, { estado: d.v })).then(usuarios),
  uEmail: d => { const c = prompt('Nuevo correo electrónico:', d.correo || ''); if (c === null) return; const correo = c.trim(); if (!correo) return alert('Escribe un correo electrónico.'); go(() => api('PATCH', 'usuarios/' + d.id, { correo }), 'Correo actualizado').then(usuarios); },
  uPass: d => panel('Nueva contraseña', `<p class="muted">${+d.id === D.usuario.id ? 'Al guardar se cerrará tu sesión y tendrás que entrar con la nueva contraseña.' : 'Esa persona tendrá que iniciar sesión de nuevo con la nueva contraseña.'}</p><form data-form="upass"><input type="hidden" name="id" value="${esc(d.id)}">${fld('Nueva contraseña (mínimo 8 caracteres)', 'nueva', 'password', 'required minlength="8" autocomplete="new-password"')}${fld('Confirmar contraseña', 'confirmar', 'password', 'required minlength="8" autocomplete="new-password"')}<p class="err" role="alert"></p><button class="btn">Restablecer contraseña</button><button type="button" class="btn g" data-act="usuarios">Cancelar</button></form>`, 'usuarios')
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b) return; if (b.classList.contains('ev') && e.target.closest('.del')) return; if (ACT[b.dataset.act]) ACT[b.dataset.act](b.dataset); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
document.addEventListener('change', e => {
  const u = e.target.dataset.ui; if (u) { UI[u] = e.target.value; return e.target.closest('#drawer') ? reportes() : render(); }
  if (e.target.dataset.ur) go(() => api('PATCH', 'usuarios/' + e.target.dataset.ur, { rol: e.target.value }), 'Rol actualizado').then(usuarios);
});
document.addEventListener('submit', async e => {
  const t = e.target.dataset.form; if (!t) return; e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target)), mt = { ...f, consumo_objetivo: lbase() != null ? lbase() * (1 - f.porcentaje_reduccion / 100) : null };
  if (t === 'upass' && f.nueva !== f.confirmar) { e.target.querySelector('.err').textContent = 'Las contraseñas no coinciden.'; return; }
  await go(async () => {
    if (t === 'cfg') await api('PUT', 'config', f);
    else if (t === 'cis') { for (const c of D.cisternas) await api('PUT', 'cisternas/' + c.id, { nombre: f['n_' + c.id], ubicacion: f['u_' + c.id], capacidad: f['c_' + c.id], estado: f['e_' + c.id] }); }
    else if (t === 'ncis') await api('POST', 'cisternas', f);
    else if (t === 'ub') await api('POST', 'ubicaciones', f);
    else if (t === 'nu') await api('POST', 'usuarios', f);
    else if (t === 'meta') await api('POST', 'metas', mt);
    else if (t === 'mant') await api('POST', 'mantenimiento', f);
    else if (t === 'pass') await api('POST', 'password', f);
    else if (t === 'upass') await api('PATCH', 'usuarios/' + f.id, { clave: f.nueva });
  }, t === 'upass' ? 'Contraseña restablecida' : 'Guardado');
  if (!TOKEN) return;
  if (t !== 'pass' && ACT[UI.dn]) ACT[UI.dn](); else if (t === 'pass') e.target.reset();
});

if (TOKEN) cargar().catch(() => salir(true)); else salir(true);
