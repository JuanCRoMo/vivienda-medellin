// Vivienda Valle de Aburrá: mapa de pendientes, barrios, estrato y opciones.
// Todo se calcula en el navegador: elevación Terrarium (AWS), barrios y estrato de GeoMedellín, metro y municipios de OpenStreetMap.
const REF = {
  unal: {n: 'UNAL El Volador', lat: 6.2606, lon: -75.5779},
  minas: {n: 'Facultad de Minas', lat: 6.2748, lon: -75.5924},
  sl: {n: 'Estación Santa Lucía', lat: 6.2577, lon: -75.5959},
  eas: {n: 'EAS (primo)', lat: 6.1745, lon: -75.5845}
};
const MUNIS = ['Medellín', 'Itagüí', 'Envigado', 'Sabaneta', 'La Estrella', 'Caldas', 'Copacabana', 'Girardota', 'Barbosa'];
const BBOX = [6.02, -75.72, 6.50, -75.30]; // s, w, n, e
const MED = 'https://www.medellin.gov.co/servidormapas/rest/services/';
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const $ = s => document.querySelector(s);
const estado = t => $('#estado').textContent = t;

const map = L.map('mapa', {preferCanvas: true}).setView([6.245, -75.58], 12);
const base = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '© OpenStreetMap'}).addTo(map);

// ---------- Elevación y pendiente ----------
const ZD = 13; // zoom de análisis
const tileCache = new Map();
function loadTile(z, x, y) {
  const k = z + '/' + x + '/' + y;
  if (!tileCache.has(k)) tileCache.set(k, new Promise(res => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, 256, 256).data; const e = new Float32Array(65536); for (let i = 0; i < 65536; i++) e[i] = d[i*4]*256 + d[i*4+1] + d[i*4+2]/256 - 32768; res(e); };
    img.onerror = () => res(null);
    img.src = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
  }));
  return tileCache.get(k);
}
const lon2x = (lon, z) => (lon + 180) / 360 * 2 ** z * 256;
const lat2y = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z * 256; };
async function elevPx(px, py, z = ZD) {
  const tx = Math.floor(px / 256), ty = Math.floor(py / 256);
  const e = await loadTile(z, tx, ty); if (!e) return NaN;
  const ix = Math.min(255, Math.max(0, Math.floor(px - tx * 256))), iy = Math.min(255, Math.max(0, Math.floor(py - ty * 256)));
  return e[iy * 256 + ix];
}
async function elevAt(lat, lon) { return elevPx(lon2x(lon, ZD), lat2y(lat, ZD)); }
async function slopeAt(lat, lon, h = 6) { // % con diferencias centrales de ±6 píxeles (~230 m): suaviza el efecto de los edificios en SRTM
  const px = lon2x(lon, ZD), py = lat2y(lat, ZD);
  const m = 40075016.686 * Math.cos(lat * Math.PI / 180) / (256 * 2 ** ZD);
  const [a, b, c, d] = await Promise.all([elevPx(px + h, py), elevPx(px - h, py), elevPx(px, py + h), elevPx(px, py - h)]);
  return Math.hypot((a - b) / (2 * h * m), (c - d) / (2 * h * m)) * 100;
}
async function meanSlope(lat, lon, r = 150) {
  const dl = r / 111320, dlo = r / (111320 * Math.cos(lat * Math.PI / 180)); const P = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (i*i + j*j <= 5) P.push(slopeAt(lat + i * dl / 2, lon + j * dlo / 2));
  const v = (await Promise.all(P)).filter(isFinite); return v.reduce((s, x) => s + x, 0) / v.length;
}
const clase = s => !isFinite(s) ? '#999' : s < 4 ? '#1a9850' : s < 8 ? '#a6d96a' : s < 12 ? '#fdae61' : '#d73027';
const claseTxt = s => !isFinite(s) ? 's/d' : s < 4 ? 'plano' : s < 8 ? 'suave' : s < 12 ? 'moderada' : 'fuerte';

// Capa ráster de pendiente (cada teja se calcula en el navegador)
const SlopeLayer = L.GridLayer.extend({
  createTile(coords, done) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const z = Math.min(coords.z, 15), f = 2 ** (coords.z - z);
    const tx = Math.floor(coords.x / f), ty = Math.floor(coords.y / f), ox = (coords.x % f) * 256 / f, oy = (coords.y % f) * 256 / f;
    loadTile(z, tx, ty).then(e => {
      if (!e) return done(null, c);
      const g = c.getContext('2d'), out = g.createImageData(256, 256);
      const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (ty + .5) / 2 ** z))) * 180 / Math.PI;
      const m = 40075016.686 * Math.cos(lat * Math.PI / 180) / (256 * 2 ** z);
      const E = (x, y) => e[Math.min(255, Math.max(0, y)) * 256 + Math.min(255, Math.max(0, x))];
      for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
        const sx = Math.floor(ox + x / f), sy = Math.floor(oy + y / f);
        const k = Math.max(1, Math.round(4 / f));
        const s = Math.hypot((E(sx + k, sy) - E(sx - k, sy)) / (2 * k * m), (E(sx, sy + k) - E(sx, sy - k)) / (2 * k * m)) * 100;
        const col = s < 4 ? [26,152,80] : s < 8 ? [166,217,106] : s < 12 ? [253,174,97] : [215,48,39];
        const i = (y * 256 + x) * 4; out.data[i] = col[0]; out.data[i+1] = col[1]; out.data[i+2] = col[2]; out.data[i+3] = 105;
      }
      g.putImageData(out, 0, 0); done(null, c);
    });
    return c;
  }
});
const capaPend = new SlopeLayer({opacity: .8, minZoom: 10, maxZoom: 19, bounds: [[BBOX[0], BBOX[1]], [BBOX[2], BBOX[3]]]}).addTo(map);

// ---------- Estrato (GeoMedellín, por manzana) ----------
const capaEstrato = L.esri.dynamicMapLayer({url: MED + 'mapas_nacionales/VC_Distribucion_Poblacional/MapServer', layers: [0], opacity: .55, f: 'image'});

// ---------- Barrios de Medellín con pendiente media y estrato moda ----------
const capaBarrios = L.layerGroup().addTo(map), capaComunas = L.layerGroup();
let modoBarrio = 'pend';
const colComuna = {}; const PAL = ['#1b9e77','#d95f02','#7570b3','#e7298a','#66a61e','#e6ab02','#a6761d','#666','#1f78b4','#b2df8a','#fb9a99','#cab2d6','#ff7f00','#6a3d9a','#b15928','#8dd3c7'];
const colEstr = {1: '#fee5d9', 2: '#fcbba1', 3: '#fc9272', 4: '#fb6a4a', 5: '#de2d26', 6: '#a50f15'};
function pip(lat, lon, ring) { let ins = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) ins = !ins; } return ins; }
function inPoly(lat, lon, geom) { const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates; return polys.some(p => pip(lat, lon, p[0]) && !p.slice(1).some(h => pip(lat, lon, h))); }
const barrios = [];
async function cargarBarrios() {
  const q = 'ServiciosCiudad/CartografiaBase/MapServer/9/query?where=subtipo_barriovereda%3D1&outFields=codigo,nombre,nombre_comuna_corregimiento&returnGeometry=true&outSR=4326&geometryPrecision=5&maxAllowableOffset=0.00015&f=geojson';
  const gj = await (await fetch(MED + q)).json();
  let estr = {};
  try { // estrato más común por barrio: se cuentan las manzanas, consultando el servicio por cuadros de ~2 km
    const vistos = new Set(), cnt = {}, P = [];
    for (let la = 6.16; la < 6.36; la += 0.02) for (let lo = -75.66; lo < -75.52; lo += 0.02) {
      const g = encodeURIComponent(JSON.stringify({xmin: lo, ymin: la, xmax: lo + 0.02, ymax: la + 0.02, spatialReference: {wkid: 4326}}));
      P.push(fetch(MED + `mapas_nacionales/VC_Distribucion_Poblacional/MapServer/0/query?where=1%3D1&geometry=${g}&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=objectid,codigo_barrio,estrato&returnGeometry=false&f=json`)
        .then(r => r.json()).then(r => { for (const f of r.features || []) { const t = f.attributes; if (vistos.has(t.objectid)) continue; vistos.add(t.objectid); const k = String(t.codigo_barrio); (cnt[k] = cnt[k] || {})[t.estrato] = (cnt[k][t.estrato] || 0) + 1; } }).catch(() => {}));
    }
    await Promise.all(P);
    for (const k in cnt) { const e = Object.entries(cnt[k]).sort((x, y) => y[1] - x[1])[0]; estr[k] = {e: +e[0], n: e[1]}; }
  } catch (e) { console.warn('estrato', e); }
  for (const f of gj.features) {
    const p = f.properties, g = f.geometry; if (!g) continue;
    const ring = (g.type === 'Polygon' ? g.coordinates : g.coordinates[0])[0];
    let [w, s, e, n] = [180, 90, -180, -90]; for (const [x, y] of ring) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
    const b = {nombre: p.nombre, comuna: p.nombre_comuna_corregimiento, codigo: p.codigo, estrato: (estr[String(p.codigo)] || estr[String(+p.codigo)] || {}).e, geom: g, bbox: [w, s, e, n], s: NaN, z: NaN};
    if (!colComuna[b.comuna]) colComuna[b.comuna] = PAL[Object.keys(colComuna).length % PAL.length];
    b.layer = L.geoJSON(f, {style: () => estiloBarrio(b)}).bindPopup(() => popBarrio(b)).bindTooltip(b.nombre, {sticky: true});
    capaBarrios.addLayer(b.layer); barrios.push(b);
  }
  estado(`${barrios.length} barrios cargados; calculando pendientes…`);
  let k = 0;
  for (const b of barrios) { // muestreo cada ~60 m dentro del polígono
    const [w, s, e, n] = b.bbox, st = 60 / 111320, P = [], Z = [];
    for (let la = s + st / 2; la < n; la += st) for (let lo = w + st / 2; lo < e; lo += st) if (inPoly(la, lo, b.geom)) { P.push(slopeAt(la, lo)); Z.push(elevAt(la, lo)); }
    if (!P.length) { const la = (s + n) / 2, lo = (w + e) / 2; P.push(slopeAt(la, lo)); Z.push(elevAt(la, lo)); }
    const sv = (await Promise.all(P)).filter(isFinite), zv = (await Promise.all(Z)).filter(isFinite);
    b.s = sv.reduce((a, x) => a + x, 0) / sv.length; b.z = zv.reduce((a, x) => a + x, 0) / zv.length;
    b.layer.setStyle(estiloBarrio(b)); if (++k % 30 === 0) estado(`Pendiente de barrios: ${k}/${barrios.length}`);
  }
}
function estiloBarrio(b) {
  const fill = modoBarrio === 'pend' ? clase(b.s) : modoBarrio === 'estrato' ? (colEstr[b.estrato] || '#ccc') : colComuna[b.comuna];
  return {color: '#555', weight: .7, fillColor: fill, fillOpacity: modoBarrio === 'pend' ? .35 : .5};
}
function popBarrio(b) {
  return `<b>${b.nombre}</b><br>Comuna: ${b.comuna}<br>Estrato más común: ${b.estrato || 's/d'}<br>Pendiente media: ${isFinite(b.s) ? b.s.toFixed(1) + '% (' + claseTxt(b.s) + ')' : 'calculando…'}<br>Altura media: ${isFinite(b.z) ? Math.round(b.z) + ' m' : '…'}${isFinite(b.z) && isFinite(REF.unal.z) ? ' (' + (b.z - REF.unal.z > 0 ? '+' : '') + Math.round(b.z - REF.unal.z) + ' m frente a la UNAL)' : ''}<br>Distancia a la UNAL: ${km(centro(b), REF.unal).toFixed(1)} km`;
}
const centro = b => ({lat: (b.bbox[1] + b.bbox[3]) / 2, lon: (b.bbox[0] + b.bbox[2]) / 2});
function km(a, b) { const R = 6371, dLa = (b.lat - a.lat) * Math.PI / 180, dLo = (b.lon - a.lon) * Math.PI / 180; const h = Math.sin(dLa/2)**2 + Math.cos(a.lat*Math.PI/180) * Math.cos(b.lat*Math.PI/180) * Math.sin(dLo/2)**2; return 2 * R * Math.asin(Math.sqrt(h)); }

// ---------- OpenStreetMap: municipios, barrios de otros municipios, metro ----------
const capaMunis = L.layerGroup().addTo(map), capaMetro = L.layerGroup().addTo(map), capaBarriosAM = L.layerGroup().addTo(map);
async function overpass(q) { const r = await fetch(OVERPASS, {method: 'POST', body: 'data=' + encodeURIComponent(q)}); return r.json(); }
async function cargarOSM() {
  const bb = BBOX.join(',');
  try {
    const m = await overpass(`[out:json][timeout:60];area["name"="Antioquia"]["admin_level"="4"]->.a;(relation["boundary"="administrative"]["admin_level"="6"](area.a)(${bb}););out geom;`);
    for (const r of m.elements) {
      const nom = r.tags.name, excl = nom === 'Bello', inc = MUNIS.includes(nom);
      for (const w of r.members.filter(x => x.type === 'way' && x.geometry)) L.polyline(w.geometry.map(p => [p.lat, p.lon]), {color: excl ? '#b00' : inc ? '#222' : '#999', weight: inc ? 2 : 1, dashArray: excl ? '6 4' : null}).addTo(capaMunis);
      if (r.bounds) { const c = [(r.bounds.minlat + r.bounds.maxlat) / 2, (r.bounds.minlon + r.bounds.maxlon) / 2]; L.marker(c, {interactive: false, icon: L.divIcon({className: 'lbl', html: excl ? nom + ' (excluido)' : nom, iconSize: null})}).addTo(capaMunis); }
    }
  } catch (e) { console.warn('municipios', e); }
  try {
    const t = await overpass(`[out:json][timeout:60];(relation["route"~"subway|tram|light_rail|monorail|aerialway"](${bb});way["aerialway"~"gondola|cable_car"](${bb}););out geom;(node["railway"="station"](${bb});node["public_transport"="station"](${bb}););out;`);
    for (const el of t.elements) {
      if (el.type === 'relation') { const col = /tram/.test(el.tags.route) ? '#2a9d8f' : /aerialway/.test(el.tags.route) ? '#7c3aed' : (el.tags.colour || '#1d4ed8'); for (const w of el.members.filter(x => x.type === 'way' && x.geometry)) L.polyline(w.geometry.map(p => [p.lat, p.lon]), {color: col, weight: 4, opacity: .8}).addTo(capaMetro); }
      else if (el.type === 'way') L.polyline(el.geometry.map(p => [p.lat, p.lon]), {color: '#7c3aed', weight: 3, dashArray: '5 4'}).addTo(capaMetro);
      else if (el.type === 'node' && el.tags && el.tags.name) {
        L.circleMarker([el.lat, el.lon], {radius: 4, color: '#111', weight: 1.5, fillColor: '#fff', fillOpacity: 1}).bindTooltip(el.tags.name).addTo(capaMetro);
        if (/^(Estación )?Santa Luc[ií]a$/i.test(el.tags.name) && /subway|train|light/.test(JSON.stringify(el.tags))) { REF.sl.lat = el.lat; REF.sl.lon = el.lon; }
      }
    }
  } catch (e) { console.warn('metro', e); }
  try { // barrios de los otros municipios (puntos de OSM) con pendiente en 300 m
    const b = await overpass(`[out:json][timeout:60];area["name"="Antioquia"]["admin_level"="4"]->.a;(node["place"~"neighbourhood|suburb|quarter"](area.a)(${bb}););out;`);
    for (const el of b.elements) {
      if (el.lat > 6.30 && el.lon > -75.60 && el.lon < -75.50) continue; // evita Bello aproximadamente
      const enMed = barrios.some(x => inPoly(el.lat, el.lon, x.geom)); if (enMed) continue;
      const mk = L.circleMarker([el.lat, el.lon], {radius: 5, weight: 1, color: '#333', fillOpacity: .9, fillColor: '#999'}).addTo(capaBarriosAM);
      meanSlope(el.lat, el.lon, 300).then(s => { mk.setStyle({fillColor: clase(s)}); mk.bindTooltip(`${el.tags.name}: ${isFinite(s) ? s.toFixed(1) + '%' : 's/d'}`); });
    }
  } catch (e) { console.warn('barrios AM', e); }
}

// ---------- Puntos de referencia ----------
const capaRef = L.layerGroup().addTo(map);
function pintarRef() { capaRef.clearLayers(); for (const r of Object.values(REF)) L.marker([r.lat, r.lon], {icon: L.divIcon({className: '', html: `<span class="ref">${r.n}</span>`, iconSize: null})}).addTo(capaRef); }

// ---------- Opciones ----------
const capaOp = L.layerGroup().addTo(map); let OP = [], orden = {k: 's', asc: true};
const CONTACTADO = /Escrito|Respondi|Visita/i;
let SEL = new Set(); try { SEL = new Set(JSON.parse(localStorage.getItem('vivSel') || '[]')); } catch (e) {}
function guardarSel() { try { localStorage.setItem('vivSel', JSON.stringify([...SEL])); } catch (e) {} $('#nSel').textContent = SEL.size; }
function marcar(id, on) { on ? SEL.add(id) : SEL.delete(id); guardarSel(); document.querySelectorAll('input[data-sel="' + id + '"]').forEach(c => c.checked = on); }
document.addEventListener('change', e => { if (e.target.dataset && e.target.dataset.sel) marcar(e.target.dataset.sel, e.target.checked); });
const TIPO = {A: 'apartamento', B: 'apartaestudio', C: 'habitación'};
function textoSel() { const S = OP.filter(o => SEL.has(o.id)); return 'Contacta estas opciones de vivienda (' + S.length + '):\n' + S.map(o => '- ' + o.id + ': ' + TIPO[o.f] + ' en ' + o.barrio + ', ' + (o.municipio || 'Medellín') + ', ' + $$(o.precio) + ' · ' + o.enlace).join('\n'); }
$('#copiar').onclick = async () => { const t = textoSel(), ta = $('#txtSel'); ta.value = t; ta.style.display = 'block'; try { await navigator.clipboard.writeText(t); $('#copiar').firstChild.textContent = 'Copiado, pégalo en el chat '; } catch (e) { ta.select(); } };
$('#limpiar').onclick = () => { [...SEL].forEach(id => marcar(id, false)); $('#txtSel').style.display = 'none'; pintarOpciones(); };
async function cargarOpciones() {
  OP = await (await fetch('opciones.json?' + Date.now())).json();
  REF.unal.z = await elevAt(REF.unal.lat, REF.unal.lon);
  await Promise.all(OP.map(async o => { o.s = await meanSlope(o.lat, o.lon); o.z = await elevAt(o.lat, o.lon); o.dz = o.z - REF.unal.z; o.dU = km(o, REF.unal); o.dS = km(o, REF.sl); o.dE = km(o, REF.eas); }));
  llenarMunis(); pintarOpciones();
}
function visibles() {
  const fs = [...document.querySelectorAll('.ff:checked')].map(x => x.value), pm = +$('#pmax').value, dm = +$('#dmax').value, od = $('#ocultaDesc').checked, hoy = Date.now(), ds = $('#desde').value, ct = $('#contacto').value;
  const rg = $('#rango').value ? $('#rango').value.split('-').map(Number) : null;
  const p0 = rg ? rg[0] : (+$('#pmin').value || 0), p1 = rg ? rg[1] : (+$('#pmaxP').value || 1e12), mu = $('#muni').value, qb = norm($('#qbarrio').value), ku = +$('#kmU').value, es = $('#estr').value, fu = $('#fuente').value, vm = $('#soloMapa').checked ? map.getBounds() : null;
  const [e0, e1] = es ? es.split('-').map(Number).concat(es.includes('-') ? [] : [+es]) : [0, 9];
  const pasa = o => total(o) >= p0 && total(o) <= p1 && (!mu || (o.municipio || 'Medellín') === mu) && (!qb || norm(o.barrio).includes(qb)) && (!isFinite(o.dU) || o.dU <= ku)
    && (!es || (o.estrato && o.estrato >= e0 && o.estrato <= e1)) && (!fu || (o.fuente || '').includes(fu)) && (!vm || vm.contains([o.lat, o.lon]))
    && (!isFinite(o.s) || o.s < pm) && (!o.fecha || (ds ? o.fecha >= ds : (hoy - Date.parse(o.fecha)) / 864e5 <= dm)) && !(od && /Descartado|estafa/i.test(o.estado));
  return OP.filter(o => fs.includes(o.f) && ((stClase(o.estado) && ct !== 'no') || pasa(o))
    && (ct === 'todos' || (ct === 'no' && !CONTACTADO.test(o.estado)) || (ct === 'si' && CONTACTADO.test(o.estado)) || (ct === 'sel' && SEL.has(o.id))));
}
function pintarOpciones() {
  capaOp.clearLayers(); const V = visibles();
  V.sort((a, b) => { const x = a[orden.k], y = b[orden.k]; return (x > y ? 1 : x < y ? -1 : 0) * (orden.asc ? 1 : -1); });
  V.forEach((o, i) => {
    o.n = i + 1;
    const mk = L.marker([o.lat, o.lon], {zIndexOffset: stClase(o.estado) ? 1000 : 0, icon: L.divIcon({className: '', html: `<span class="pin ${o.f} ${stClase(o.estado)}${/Descartado/.test(o.estado) ? ' desc' : ''}">${o.n}</span>`, iconSize: [22, 22]})}).bindPopup(popOp(o)).addTo(capaOp);
    o.mk = mk;
  });
  $('#nOp').textContent = V.length;
  $('#tabla tbody').innerHTML = V.map(o => `<tr data-id="${o.id}" class="${stClase(o.estado) ? 'contactado' : ''}"><td class="ck"><input type="checkbox" data-sel="${o.id}" ${SEL.has(o.id) ? 'checked' : ''} ${CONTACTADO.test(o.estado) ? 'disabled title="Ya contactado"' : ''}></td><td><b style="color:${clase(o.s)}">■</b> ${f1(o.s)}</td><td>${$$(o.precio)}</td><td>${o.f}</td><td>${o.barrio}</td><td>${isFinite(o.dz) ? Math.round(o.dz) : ''}</td><td>${f1(o.dU)}</td><td>${f1(o.dS)}</td><td><span class="est ${stClase(o.estado)}">${o.estado}</span></td><td>${o.fecha || ''}</td></tr>`).join('');
  const cuenta = k => V.filter(o => k(o)).length;
  $('#resumen').innerHTML = `<span>A: ${cuenta(o => o.f === 'A')}</span><span>B: ${cuenta(o => o.f === 'B')}</span><span>C: ${cuenta(o => o.f === 'C')}</span><span>Sin contactar: ${cuenta(o => !stClase(o.estado))}</span><span>Escritos: ${cuenta(o => stClase(o.estado) === 'st-escrito')}</span><span>Respondieron: ${cuenta(o => /st-resp|st-visita/.test(stClase(o.estado)))}</span>`;
  document.querySelectorAll('#tabla tbody tr').forEach(tr => tr.onclick = (ev) => { if (ev.target.tagName === 'INPUT') return; const o = OP.find(x => x.id == tr.dataset.id); map.setView([o.lat, o.lon], 16); o.mk.openPopup(); });
}
const f1 = x => isFinite(x) ? x.toFixed(1) : '';
const stClase = e => /Visita/i.test(e) ? 'st-visita' : /Respondi/i.test(e) ? 'st-resp' : /Escrito/i.test(e) ? 'st-escrito' : '';
const total = o => (o.precio || 0) + (o.admin || 0);
const norm = t => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function llenarMunis() { const m = [...new Set(OP.map(o => o.municipio || 'Medellín'))].sort(); $('#muni').innerHTML = '<option value="">Todos</option>' + m.map(x => `<option>${x}</option>`).join(''); }
function estratoOpciones() { for (const o of OP) { const b = barrios.find(x => o.lat >= x.bbox[1] && o.lat <= x.bbox[3] && o.lon >= x.bbox[0] && o.lon <= x.bbox[2] && inPoly(o.lat, o.lon, x.geom)); if (b) { o.estrato = b.estrato; o.comuna = b.comuna; } } }
const $$ = x => x ? '$' + Math.round(x).toLocaleString('es-CO') : 's/d';
function popOp(o) {
  const tipo = {A: 'Apartamento', B: 'Apartaestudio', C: 'Habitación'}[o.f];
  return `<b>${o.n}. ${tipo} en ${o.barrio}</b> (${o.municipio || 'Medellín'}${o.estrato ? ', estrato ' + o.estrato : ''})<br>Precio: ${$$(o.precio)}${o.admin ? ' + administración ' + $$(o.admin) : ''}${o.nota ? '<br>' + o.nota : ''}<br>Pendiente: ${f1(o.s)}% (${claseTxt(o.s)}) · Desnivel vs UNAL: ${Math.round(o.dz)} m<br>UNAL ${f1(o.dU)} km · Est. Santa Lucía ${f1(o.dS)} km · EAS ${f1(o.dE)} km<br>Estado: ${o.estado}${o.aprox ? ' · ubicación aproximada' : ''}<br>Publicado: ${o.fecha || 's/d'} · ${o.fuente}<br><a href="${o.enlace}" target="_blank" rel="noopener">Ver anuncio</a>${CONTACTADO.test(o.estado) ? '' : `<br><label><input type="checkbox" data-sel="${o.id}" ${SEL.has(o.id) ? 'checked' : ''}> Quiero que lo contactes</label>`}`;
}
document.querySelectorAll('.ff,#pmax,#dmax,#ocultaDesc,#desde,#contacto,#muni,#kmU,#estr,#fuente,#soloMapa,#rango').forEach(x => x.onchange = pintarOpciones);
document.querySelectorAll('.tb').forEach(b => b.onclick = () => { document.querySelectorAll('.tb').forEach(x => x.classList.toggle('on', x === b)); document.querySelectorAll('.ff').forEach(c => c.checked = b.dataset.t.includes(c.value)); pintarOpciones(); });
document.querySelectorAll('.ff').forEach(c => c.addEventListener('change', () => document.querySelectorAll('.tb').forEach(x => x.classList.remove('on')))); guardarSel();
['#pmin', '#pmaxP', '#qbarrio'].forEach(k => $(k).oninput = () => { clearTimeout(window.__t); window.__t = setTimeout(pintarOpciones, 300); });
map.on('moveend', () => { if ($('#soloMapa').checked) pintarOpciones(); });
$('#reset').onclick = () => { document.querySelectorAll('.ff').forEach(c => c.checked = true); ['#pmin', '#pmaxP', '#qbarrio', '#desde'].forEach(k => $(k).value = ''); $('#muni').value = ''; $('#estr').value = ''; $('#rango').value = ''; document.querySelectorAll('.tb').forEach(x => x.classList.toggle('on', x.dataset.t === 'ABC')); $('#fuente').value = ''; $('#kmU').value = '99'; $('#pmax').value = '99'; $('#dmax').value = '9999'; $('#contacto').value = 'todos'; $('#soloMapa').checked = false; pintarOpciones(); };
document.querySelectorAll('#tabla th').forEach(th => th.onclick = () => { orden = {k: th.dataset.k, asc: orden.k === th.dataset.k ? !orden.asc : true}; pintarOpciones(); });

// ---------- Control de capas ----------
const ModoCtl = L.Control.extend({onAdd() { const d = L.DomUtil.create('div', 'leaflet-bar'); d.style.background = '#fff'; d.style.padding = '4px 6px'; d.innerHTML = 'Colorear barrios por: <select id="modo"><option value="pend">Pendiente</option><option value="estrato">Estrato</option><option value="comuna">Comuna</option></select>'; L.DomEvent.disableClickPropagation(d); return d; }});
map.addControl(new ModoCtl({position: 'topright'}));
$('#modo').onchange = e => { modoBarrio = e.target.value; barrios.forEach(b => b.layer.setStyle(estiloBarrio(b))); };
L.control.layers({'Mapa base': base}, {'Pendiente (ráster)': capaPend, 'Barrios de Medellín': capaBarrios, 'Estrato por manzana (Medellín)': capaEstrato, 'Municipios (Bello excluido)': capaMunis, 'Barrios de otros municipios': capaBarriosAM, 'Metro, tranvía y cables': capaMetro, 'Puntos de referencia': capaRef, 'Opciones': capaOp}, {collapsed: true}).addTo(map);

(async () => {
  pintarRef();
  try { await cargarOpciones(); estado(`${OP.length} opciones; cargando barrios…`); } catch (e) { estado('No pude leer opciones.json'); }
  try { await cargarBarrios(); } catch (e) { console.warn(e); estado('No pude cargar los barrios de GeoMedellín'); }
  estratoOpciones(); await cargarOSM(); pintarRef(); if (OP.length) { OP.forEach(o => { o.dS = km(o, REF.sl); o.dE = km(o, REF.eas); }); pintarOpciones(); }
  estado(`Listo: ${OP.length} opciones · ${barrios.length} barrios de Medellín · datos de ${new Date().toLocaleDateString('es-CO')}`);
})();
