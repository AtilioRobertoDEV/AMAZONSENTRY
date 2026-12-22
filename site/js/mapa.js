/* O mapa: fundos, camadas de dados e as cores de cada uma. Quem decide o que aparece é o painel.js e a abertura.js.
 *
 * Gramática visual: garimpo = pontos e curvas âmbar; pista sem registro = traço rosa na direção real; azul = tem
 * registro ou autorização; proibido = tracejado branco; previsão = coluna. De perto, cada garimpo vira o quadro da sua área
 * (cheio sem lavra, vazado com lavra). */
import { VAZIO, FC, ponto, quadrado, suave, faixa } from './util.js';
import { D, naCaixa, curvas, rumo } from './dados.js';

const ESRI = (n) => `https://server.arcgisonline.com/ArcGIS/rest/services/${n}/MapServer/tile/{z}/{y}/{x}`;
export const ESRI_FOTO = ESRI('World_Imagery');
export const raster = (tiles, attribution, maxzoom = 19) => ({ type: 'raster', tiles, tileSize: 256, attribution, maxzoom });
export const AMZ = [[-73.99, -18.05], [-43.95, 5.28]];       // Amazônia Legal
export const BRASIL = [[-74, -33.8], [-34.7, 5.3]];
export const MESA = '#e4eae5', TINTA = '#0e2118';

// cores sobre a foto (escura) e sobre os mapas claros
const CORES = {
  foto: { curva: ['#c9822e', '#e2973a', '#ffb84d', '#ffd084', '#fff0d0'], ponto: '#ffc25c', quadro: '#ffb84d',
    usa: '#ff4f9a', perde: '#c9a4ff', reabriu: '#ffffff', some: '#a3b3a9', casa: TINTA, aldeia: '#c3e4ff', cidade: '#c3e4ff', anac: '#7db8ff', perto: '#4a9bff',
    proibido: '#ffffff', lavra: '#7db8ff', fisc: ['#3fa9a8', '#56bfbc', '#6fd6d1', '#93e8e3', '#c4faf6'], anel: '#7ff0ea', radar: ['#ffe3b0', '#ffab3d', '#ff7a14'], clareira: '#ffffff' },
  papel: { curva: ['#dda562', '#c78232', '#ab6113', '#874604', '#5e2e00'], ponto: '#b35c00', quadro: '#b35c00',
    usa: '#c8145f', perde: '#7d4fd0', reabriu: '#0e2118', some: '#7c8c82', casa: '#ffffff', aldeia: '#3f86d6', cidade: '#3f86d6', anac: '#1f5fae', perto: '#1f5fae',
    proibido: '#0e2118', lavra: '#1f5fae', fisc: ['#63b4b5', '#3b9a9c', '#0a7a80', '#075b60', '#043f43'], anel: '#0a7a80', radar: ['#f0c27a', '#cf7a12', '#8a3b00'], clareira: '#0e2118' },
};
// mosaico próprio, leve, usado de longe; de perto entra a foto da Esri
export const LONGE = (qual) => [new URL(`img/${qual}/{z}/{x}/{y}.webp`, document.baseURI).href.replace(/%7B/g, '{').replace(/%7D/g, '}')];
const proprio = (qual, attribution) => ({ type: 'raster', tiles: LONGE(qual), tileSize: 512, minzoom: 3, maxzoom: 8, bounds: [-74.05, -18.1, -43.9, 5.35], attribution });
export const E = { fundo: 'natural', perto: 10.2 };
export const claro = () => E.fundo === 'mapa' || E.fundo === 'relevo';
export const cores = () => CORES[claro() ? 'papel' : 'foto'];

export const map = new maplibregl.Map({
  container: 'mapa', bounds: AMZ, minZoom: 2.4, maxZoom: 17, maxPitch: 65, attributionControl: false, fadeDuration: 150, dragRotate: true,
  // tela de altíssima densidade não ganha nitidez com mapa em 2x ou 3x, só esquenta a placa de vídeo
  pixelRatio: Math.min(devicePixelRatio || 1, 1.5),
  style: {
    version: 8,
    sources: {
      cor: proprio('cor', 'Copernicus Sentinel-2, mosaico próprio'),
      ir: proprio('ir', 'Infravermelho: Copernicus Sentinel-2, mosaico próprio'),
      sat: raster([ESRI_FOTO], 'Imagens © Esri, Maxar, Earthstar Geographics'),
      mapa: raster([ESRI('World_Street_Map')], 'Mapa © Esri, HERE, Garmin, OpenStreetMap'),
      relevo: raster([ESRI('World_Terrain_Base')], 'Relevo © Esri, USGS, NOAA', 13),
      rotulos: raster([ESRI('Reference/World_Reference_Overlay')], '', 13),
      dem: { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 13, attribution: 'Altitude: Terrain Tiles (AWS, Mapzen)',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'] },
      brasil: { type: 'geojson', data: 'data/base/brasil.geojson' },
      estados: { type: 'geojson', data: 'data/base/estados.geojson' },
    },
    layers: [
      { id: 'mesa', type: 'background', paint: { 'background-color': MESA } },
      { id: 'brasil-papel', type: 'fill', source: 'brasil', paint: { 'fill-color': '#d5ded7' } },
      { id: 'f-mapa', type: 'raster', source: 'mapa', layout: { visibility: 'none' }, paint: { 'raster-saturation': -0.35 } },
      { id: 'f-relevo', type: 'raster', source: 'relevo', layout: { visibility: 'none' }, paint: { 'raster-saturation': -0.3 } },
      { id: 'f-sombra', type: 'hillshade', source: 'dem', layout: { visibility: 'none' },
        paint: { 'hillshade-exaggeration': 0.55, 'hillshade-shadow-color': '#1b3a2b', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#50635a' } },
      { id: 'f-rotulos', type: 'raster', source: 'rotulos', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.85 } },
      { id: 'f-cor', type: 'raster', source: 'cor', paint: { 'raster-fade-duration': 0 } },
      { id: 'f-ir', type: 'raster', source: 'ir', layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 0 } },
      { id: 'f-sat', type: 'raster', source: 'sat', paint: { 'raster-opacity': 0 } },
      { id: 'estados-linha', type: 'line', source: 'estados', paint: { 'line-color': TINTA, 'line-width': 0.7, 'line-opacity': 0.35 } },
      { id: 'brasil-linha', type: 'line', source: 'brasil', paint: { 'line-color': TINTA, 'line-width': 1, 'line-opacity': 0.5 } },
    ],
  },
});
if (location.search.includes('debug')) window.__map = map;

const Z = (...p) => ['interpolate', ['linear'], ['zoom'], ...p];
const vis = (id, on) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); };
const dados = (id, fs) => map.getSource(id)?.setData(fs ? FC(fs) : VAZIO);
export { vis, dados };

// ------------------------------------------------------------------ fundos
/* "natural" e "ir": de longe o mosaico próprio, em cor natural ou infravermelho; de perto, nos dois, a foto nítida da Esri. */
export function fundo(qual) {
  E.fundo = qual;
  const mapa = qual === 'mapa', relevo = qual === 'relevo', foto = !mapa && !relevo;
  vis('f-mapa', mapa);
  for (const id of ['f-relevo', 'f-sombra', 'f-rotulos']) vis(id, relevo);
  vis('f-cor', qual === 'natural'); vis('f-ir', qual === 'ir');
  opacidadeFoto(foto ? Z(8.3, 0, 9.3, 1) : 0);
  vis('brasil-papel', foto);
  document.body.dataset.fundo = qual;
  pinta();
}
export function opacidadeFoto(v) {
  // visível só quando pode aparecer, para não baixar a foto do mundo todo atrás do mosaico
  map.setPaintProperty('f-sat', 'raster-opacity', v);
  map.setLayerZoomRange('f-sat', Array.isArray(v) ? 8.3 : 0, 24);
  vis('f-sat', v !== 0);
}

// de perto a coluna encolhe, para não tapar o chão
const alto = (t) => Z(5, ['*', ['get', 'r'], 1000 * t], 7, ['*', ['get', 'r'], 330 * t], 9, ['*', ['get', 'r'], 16 * t]);

// ------------------------------------------------------------------ camadas de dados
export function criaCamadas() {
  const add = (l) => map.addLayer(l);
  for (const id of ['areas', 'curvas', 'anm', 'pontos', 'quadros', 'fisc', 'aneis', 'radar', 'aberturas', 'ar', 'ar-pt', 'reg', 'alvo', 'nomes']) {
    map.addSource(`d-${id}`, { type: 'geojson', data: VAZIO, tolerance: id === 'pontos' ? 0 : 0.3, ...(id === 'pontos' ? { maxzoom: 9, buffer: 4 } : {}) });
  }
  add({ id: 'curvas-area', type: 'fill', source: 'd-curvas', maxzoom: 8.6 });
  add({ id: 'curvas-linha', type: 'line', source: 'd-curvas', maxzoom: 8.6 });
  add({ id: 'areas-area', type: 'fill', source: 'd-areas', minzoom: 4.4 });
  add({ id: 'areas-linha', type: 'line', source: 'd-areas', minzoom: 4.4, paint: { 'line-width': Z(4.4, 0.7, 7, 1.2, 10, 2), 'line-dasharray': [3, 1.6] } });
  add({ id: 'anm-area', type: 'fill', source: 'd-anm', minzoom: 7, filter: ['==', ['get', 't'], 2] });
  add({ id: 'anm-pedido', type: 'line', source: 'd-anm', minzoom: 8, filter: ['==', ['get', 't'], 1], paint: { 'line-width': Z(8, 0.5, 12, 1.1), 'line-dasharray': [1, 2.4], 'line-opacity': Z(8, 0.25, 12, 0.6) } });
  add({ id: 'anm-lavra', type: 'line', source: 'd-anm', minzoom: 7, filter: ['==', ['get', 't'], 2], paint: { 'line-width': Z(7, 0.9, 11, 2) } });
  add({ id: 'fisc-area', type: 'fill', source: 'd-fisc' });
  add({ id: 'fisc-linha', type: 'line', source: 'd-fisc', paint: { 'line-width': Z(3, 0.6, 9, 1.4) } });
  // um ponto por detecção, em qualquer zoom até a escala de ~10 km
  add({ id: 'pontos', type: 'circle', source: 'd-pontos', maxzoom: E.perto + 0.8, paint: { 'circle-radius': Z(3, 0.55, 5, 0.95, 7, 1.7, 9, 2.8, 11, 4),
    'circle-opacity': Z(3, 0.75, 6, 0.9, E.perto - 0.4, 0.9, E.perto + 0.6, 0) } });
  add({ id: 'quadros', type: 'fill', source: 'd-quadros', minzoom: E.perto - 1.2, paint: { 'fill-antialias': false } });
  add({ id: 'quadros-linha', type: 'line', source: 'd-quadros', minzoom: E.perto - 1.2, paint: { 'line-width': Z(9, 0.8, 13, 1.6), 'line-opacity': Z(E.perto - 1, 0, E.perto + 0.6, 1) } });
  add({ id: 'radar', type: 'fill-extrusion', source: 'd-radar', paint: {
    'fill-extrusion-height': alto(1), 'fill-extrusion-opacity': Z(6, 0.84, 8.6, 0.5), 'fill-extrusion-vertical-gradient': true } });
  add({ id: 'aberturas', type: 'circle', source: 'd-aberturas', paint: { 'circle-radius': Z(3, 1.8, 7, 3.4, 12, 7), 'circle-stroke-width': 1 } });
  add({ id: 'aneis', type: 'circle', source: 'd-aneis', paint: { 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': Z(4, 0.8, 8, 1.8), 'circle-stroke-opacity': 0.85,
    'circle-radius': Z(3, ['interpolate', ['linear'], ['get', 'ha'], 20, 2, 3000, 7], 8, ['interpolate', ['linear'], ['get', 'ha'], 20, 13, 3000, 32]) } });
  // pistas: ponto de longe, traço na direção real de perto; some sob o mouse para a foto aparecer
  const pista = (id, f, extra) => add({ id, type: 'line', source: 'd-ar', filter: f, layout: { 'line-cap': 'butt' }, paint: extra });
  pista('ar-casa', ['!=', ['get', 'st'], 3], { 'line-width': Z(3, 2.8, 8, 5, 12, 6, 14, 3.6, 16, 2.8) });
  pista('ar-traco', ['!=', ['get', 'st'], 3], { 'line-width': Z(3, 1.6, 6, 2, 8, 3, 12, 4, 14, 2.6, 16, 2) });
  pista('ar-some', ['==', ['get', 'st'], 3], { 'line-width': Z(3, 1.6, 12, 2.6, 16, 1.8), 'line-dasharray': [1.2, 1.1] });
  add({ id: 'ar-pt', type: 'circle', source: 'd-ar-pt', paint: { 'circle-radius': Z(3, 1.7, 6, 2.7), 'circle-stroke-width': 0.8 } });
  add({ id: 'reg-linha', type: 'line', source: 'd-reg', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-width': Z(3, 1.4, 10, 2.6, 14, 1.8) } });
  add({ id: 'reg-pt', type: 'circle', source: 'd-reg', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': 'rgba(0,0,0,0)', 'circle-radius': Z(3, 2, 10, 4), 'circle-stroke-width': 1.5 } });
  // o que está aberto na ficha
  add({ id: 'alvo-halo', type: 'line', source: 'd-alvo', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': '#fff', 'line-width': 9, 'line-opacity': 0.28, 'line-blur': 4 } });
  add({ id: 'alvo', type: 'line', source: 'd-alvo', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': '#fff', 'line-width': 2 } });
  // alvos de clique
  add({ id: 'ar-clique', type: 'line', source: 'd-ar', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 16 } });
  add({ id: 'reg-clique', type: 'circle', source: 'd-reg', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': '#000', 'circle-opacity': 0, 'circle-radius': 9 } });
  add({ id: 'reg-clique-linha', type: 'line', source: 'd-reg', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 14 } });
  pinta();
  for (const [id, src] of [['ar-clique', 'd-ar'], ['reg-clique', 'd-reg'], ['reg-clique-linha', 'd-reg']]) {
    map.on('mousemove', id, (e) => sobre(src, e.features[0]?.id));
    map.on('mouseleave', id, () => sobre(null));
  }
  for (const id of ['quadros', 'pontos', 'anm-area', 'areas-area', 'radar', 'aberturas', 'aneis', 'ar-clique', 'ar-pt', 'reg-clique', 'reg-clique-linha']) {
    map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
  }
  map.on('moveend', () => { desenhaQuadros(); desenhaPistas(); });
}
let sob = null;
function sobre(src, id) {
  if (sob && (sob.src !== src || sob.id !== id)) map.setFeatureState({ source: sob.src, id: sob.id }, { sob: false });
  sob = src != null && id != null ? { src, id } : null;
  if (sob) map.setFeatureState({ source: src, id }, { sob: true });
}

const situ = (c) => ['match', ['get', 'st'], 1, c.usa, 2, c.perde, 3, c.some, c.reabriu];
const corPista = (c) => ['match', ['get', 'cat'], 1, c.aldeia, 2, c.cidade, situ(c)];
/** Opacidade das pistas; k apaga tudo durante a evolução. */
export function forcaPistas(k = 1) {
  const h = (v) => ['case', ['boolean', ['feature-state', 'sob'], false], 0.06, v * k];
  const longe = (v) => Z(5.8, 0, 6.8, h(v), 11, h(v), 14, h(v * 0.55));
  map.setPaintProperty('ar-casa', 'line-opacity', longe(0.55));
  map.setPaintProperty('ar-traco', 'line-opacity', longe(1));
  map.setPaintProperty('ar-some', 'line-opacity', longe(0.95));
  for (const p of ['circle-opacity', 'circle-stroke-opacity']) map.setPaintProperty('ar-pt', p, Z(5.8, 0.95 * k, 6.8, 0));
  map.setPaintProperty('reg-linha', 'line-opacity', Z(11, h(0.85), 14, h(0.5)));
  map.setPaintProperty('reg-pt', 'circle-stroke-opacity', h(0.85));
}
export function pinta() {
  if (!map.getLayer('pontos')) return;
  const c = cores(), p = (id, k, v) => map.setPaintProperty(id, k, v), nivel = (v) => ['match', ['get', 'k'], ...v.flatMap((x, i) => [i, x]), v[0]];
  p('curvas-area', 'fill-color', nivel(c.curva));
  // de longe a mancha mostra onde se concentra; ao chegar perto ela some e fica a foto
  p('curvas-area', 'fill-opacity', Z(5, nivel([0.06, 0.08, 0.1, 0.13, 0.2]), 7, nivel([0.02, 0.03, 0.04, 0.05, 0.07]), 8.4, 0));
  p('curvas-linha', 'line-color', nivel(c.curva));
  p('curvas-linha', 'line-width', Z(3, ['match', ['get', 'k'], 0, 0.5, 0.9], 8, ['match', ['get', 'k'], 0, 0.9, 1.6]));
  p('curvas-linha', 'line-opacity', Z(7.6, 0.8, 8.4, 0));
  p('areas-area', 'fill-color', c.proibido); p('areas-area', 'fill-opacity', Z(4.4, 0.05, 10, 0.07));
  p('areas-linha', 'line-color', c.proibido); p('areas-linha', 'line-opacity', Z(4.4, 0.55, 7, 0.9));
  p('anm-area', 'fill-color', c.lavra); p('anm-area', 'fill-opacity', Z(7, 0.12, 11, 0.2));
  p('anm-lavra', 'line-color', c.lavra); p('anm-pedido', 'line-color', c.lavra);
  p('pontos', 'circle-color', c.ponto);
  const m = E.perto, cheio = (v) => ['case', ['==', ['get', 'c'], 'com'], 0, v];
  // sobre a foto o preenchimento some antes da escala de 1 km: de perto fica só o contorno e se vê o chão
  p('quadros', 'fill-color', c.quadro); p('quadros', 'fill-opacity', Z(m - 1, 0, m + 1, cheio(claro() ? 0.75 : 0.5), 12, cheio(claro() ? 0.65 : 0.2), 13, cheio(claro() ? 0.6 : 0)));
  p('quadros-linha', 'line-color', c.quadro);
  p('radar', 'fill-extrusion-color', ['interpolate', ['linear'], ['get', 'r'], 15, c.radar[0], 50, c.radar[1], 90, c.radar[2]]);
  p('aberturas', 'circle-color', c.clareira); p('aberturas', 'circle-stroke-color', c.casa);
  p('aneis', 'circle-stroke-color', c.anel);
  p('fisc-area', 'fill-color', nivel(c.fisc)); p('fisc-area', 'fill-opacity', Z(6, nivel([0.13, 0.17, 0.22, 0.28, 0.34]), 10, 0.05));
  p('fisc-linha', 'line-color', nivel(c.fisc)); p('fisc-linha', 'line-opacity', Z(3, nivel([0.35, 0.5, 0.65, 0.8, 0.95]), 10, 0.5));
  p('ar-casa', 'line-color', c.casa); p('ar-traco', 'line-color', corPista(c)); p('ar-some', 'line-color', corPista(c));
  p('ar-pt', 'circle-color', corPista(c)); p('ar-pt', 'circle-stroke-color', c.casa);
  const reg = ['case', ['==', ['get', 'perto'], 1], c.perto, c.anac];
  p('reg-linha', 'line-color', reg); p('reg-pt', 'circle-stroke-color', reg);
  forcaPistas();
}

// ------------------------------------------------------------------ desenho
const G = { itens: [], ar: [] };
/** De longe, detecções vizinhas caem no mesmo pixel: fica um ponto por quadradinho (n por grau), com o ano da mais antiga. */
export function ralos(L, n) {
  const m = new Map();
  for (const o of L) { const k = Math.floor(o.x * n) * 1e5 + Math.floor(o.y * n), v = m.get(k); if (!v || o.a < v.a) m.set(k, o); }
  return [...m.values()].map((o) => ponto(o.x, o.y, { a: o.a }));
}
export function desenhaGarimpo(itens, comCurvas = true) {
  G.itens = itens || [];
  G.conj = null;
  dados('d-pontos', ralos(G.itens, comCurvas ? 100 : 50));
  dados('d-curvas', comCurvas ? curvas(G.itens) : []);
  G.chave = '';
  desenhaQuadros();
}
/** O quadro de cada garimpo, só do que está na tela. */
function desenhaQuadros() {
  if (!map.getSource('d-quadros')) return;
  if (map.getZoom() < E.perto - 1.3 || !G.itens.length) { if (G.chave !== 'nada') dados('d-quadros', []); G.chave = 'nada'; return; }
  G.conj ||= new Set(G.itens);
  const b = map.getBounds(), w = (b.getEast() - b.getWest()) * 0.3, h = (b.getNorth() - b.getSouth()) * 0.3;
  const L = naCaixa([b.getWest() - w, b.getSouth() - h, b.getEast() + w, b.getNorth() + h]).filter((o) => G.conj.has(o));
  G.chave = 'x';
  dados('d-quadros', L.map((o) => ({ type: 'Feature', properties: { x: o.x, y: o.y, c: o.c }, geometry: quadrado(o.x, o.y, o.v) })));
}

const porGrau = (z) => (512 * 2 ** z) / 360;
/** Traço da pista com um tamanho mínimo na tela. */
export function eixo(r, minMeio = 0) {
  const k = Math.cos((r.y * Math.PI) / 180);
  const dx = (r.x2 - r.x1) * k, dy = r.y2 - r.y1, meio = Math.hypot(dx, dy) / 2 || 1e-6, e = Math.max(meio, minMeio) / meio / 2;
  return [[r.x - (dx * e) / k, r.y - dy * e], [r.x + (dx * e) / k, r.y + dy * e]];
}
export function pistasNoMapa(lista, reg = []) {
  G.ar = lista || []; G.zAr = null;
  dados('d-ar-pt', G.ar.map(({ r, st }) => ponto(r.x, r.y, { i: r.i, st, cat: r.cat })));
  map.getSource('d-reg')?.setData(FC(reg.map((r) => ({ type: 'Feature', id: r.i, properties: { i: r.i, perto: r.perto ? 1 : 0 },
    geometry: r.x1 != null ? { type: 'LineString', coordinates: [[r.x1, r.y1], [r.x2, r.y2]] } : { type: 'Point', coordinates: [r.x, r.y] } }))));
  desenhaPistas();
}
function desenhaPistas() {
  const z = Math.round(map.getZoom() * 2) / 2;
  if (!map.getSource('d-ar') || G.zAr === z) return;
  G.zAr = z;
  const min = (z < 6 ? 5 : z < 8 ? 7 : 8) / porGrau(z);
  dados('d-ar', G.ar.map(({ r, st }) => ({ type: 'Feature', id: r.i, properties: { i: r.i, st, cat: r.cat }, geometry: { type: 'LineString', coordinates: eixo(r, min) } })));
}
export const alvo = (geometry) => dados('d-alvo', geometry ? [{ type: 'Feature', properties: {}, geometry }] : []);

/** Quadros do radar com chance >= min. A altura cresce com a chance (t de 0 a 1 anima a subida). */
export function radarNoMapa(R, t = 1, min = 15) {
  if (!R) { dados('d-radar', []); return; }
  const cs = R.cell, [ox, oy] = R.origin, g = R.grid, fs = [];
  for (let i = 0; i < g.length; i += 4) {
    const r = g[i + 3];
    if (r < min) continue;
    const a = ox + g[i] * cs + cs * 0.12, b = oy + g[i + 1] * cs + cs * 0.12, s = cs * 0.76;
    fs.push({ type: 'Feature', properties: { r, h: r * t }, geometry: { type: 'Polygon', coordinates: [[[a, b], [a + s, b], [a + s, b + s], [a, b + s], [a, b]]] } });
  }
  dados('d-radar', fs);
}
export const alturaRadar = (t) => map.setPaintProperty('radar', 'fill-extrusion-height', alto(t));

// ------------------------------------------------------------------ câmera
export const mercX = (x) => (x + 180) / 360;
export const mercY = (y) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (y * Math.PI) / 360)) / (2 * Math.PI);
export const deMercY = (m) => (360 / Math.PI) * Math.atan(Math.exp((0.5 - m) * 2 * Math.PI)) - 90;
/** Câmera que cobre (e não só enquadra) uma caixa, para o quadro da imagem encher a tela. */
export function cobre([x0, y0, x1, y1], sobra = 0.88) {
  const W = innerWidth, H = innerHeight, w = (mercX(x1) - mercX(x0)) * sobra, h = (mercY(y0) - mercY(y1)) * sobra;
  return { center: [(x0 + x1) / 2, deMercY((mercY(y0) + mercY(y1)) / 2)], zoom: Math.log2(Math.max(W / w, H / h) / 512), pitch: 0, bearing: 0, pad: { top: 0, right: 0, bottom: 0, left: 0 } };
}
export function enquadra(b, pad) {
  const c = map.cameraForBounds(b, { padding: pad, bearing: 0 }) || { center: [-58, -6], zoom: 4 };
  const z = pad;
  return { center: [c.center.lng ?? c.center[0], c.center.lat ?? c.center[1]], zoom: c.zoom, pitch: 0, bearing: 0, pad: { top: 0, right: 0, bottom: 0, left: 0, _: z } };
}
export { suave, faixa, rumo };
