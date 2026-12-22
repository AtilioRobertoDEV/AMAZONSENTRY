/* Leitura e regras dos dados: garimpo, autorização, pistas, radar e fiscalização. Nada aqui desenha. */
import { VAZIO, percentil, dentro, caixa, poligonos, noAnel } from './util.js';

const cache = new Map();
export function json(caminho) {
  if (!cache.has(caminho)) {
    cache.set(caminho, fetch(`data/${caminho}`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  }
  return cache.get(caminho);
}

export const D = { manifest: {}, stats: {}, estados: null, garimpo: null, legal: null, ar: null, radar: null, anm: null, areas: null };

export async function carregaBase() {
  const [m, s, e] = await Promise.all([json('manifest.json'), json('stats.json'), json('base/estados.geojson')]);
  D.manifest = m || {}; D.stats = s || {}; D.estados = e;
}

export function ufDe(x, y) {
  for (const f of D.estados?.features || []) if (poligonos(f.geometry).some((p) => noAnel(x, y, p[0]))) return f.properties;
  return null;
}

// ------------------------------------------------------------------ garimpo
/* Cada detecção: { x, y, p (ano*10 + trimestre), a (ano), v (ha), t (título ANM), pr (área protegida), n (nome da área), c }
 * c = 'sem' ou 'com' autorização de lavra. Terra indígena e UC de proteção integral contam como sem autorização mesmo com
 * título, porque lá garimpo é proibido. Sem a lista da ANM (t < 0) não dá para dizer. */
const classe = (t, a) => (a === 1 || a === 2 ? 'sem' : t < 0 ? '' : t < 2 ? 'sem' : 'com');

let pronto = null;
export function garimpo() {
  pronto ||= (async () => {
    const [det, leg] = await Promise.all([json('mining/detections.json'), json('mining/legal.json')]);
    if (!det?.data?.length) return null;
    const L = new Map();
    if (leg?.data) for (let i = 0, d = leg.data; i < d.length; i += 5) L.set(d[i] * 1e6 + d[i + 1], i);
    const it = [], d = det.data;
    for (let i = 0; i < d.length; i += 5) {
      const o = { x: d[i] / 1000, y: d[i + 1] / 1000, p: d[i + 2], a: Math.floor(d[i + 2] / 10), v: d[i + 4], t: -1, pr: 0, n: '', c: '' };
      const k = L.get(d[i] * 1e6 + d[i + 1]);
      if (k !== undefined) { o.t = leg.data[k + 2]; o.pr = leg.data[k + 3]; o.n = leg.nomes[leg.data[k + 4]] || ''; o.c = classe(o.t, o.pr); }
      it.push(o);
    }
    const periodos = det.periods || [...new Set(it.map((o) => o.p))].sort();
    // índice por quadro de 0,1 grau: consultas em volta de um ponto e desenho só do que está na tela
    const idx = new Map();
    for (const o of it) {
      const k = Math.floor(o.x * 10) * 10000 + Math.floor(o.y * 10);
      if (!idx.has(k)) idx.set(k, []);
      idx.get(k).push(o);
    }
    D.legal = leg ? { ok: !!leg.titulos_ok, em: leg.titulos_em } : null;
    D.garimpo = { it, periodos, ultimo: Math.max(...periodos), idx };
    return D.garimpo;
  })();
  return pronto;
}
export function naCaixa([x0, y0, x1, y1]) {
  const out = [], G = D.garimpo;
  if (!G) return out;
  for (let i = Math.floor(x0 * 10); i <= Math.floor(x1 * 10); i++) {
    for (let j = Math.floor(y0 * 10); j <= Math.floor(y1 * 10); j++) {
      for (const o of G.idx.get(i * 10000 + j) || []) if (o.x >= x0 && o.x < x1 && o.y >= y0 && o.y < y1) out.push(o);
    }
  }
  return out;
}
export const emVolta = (x, y, kms) => { const h = kms / 111.32, w = h / Math.cos((y * Math.PI) / 180); return naCaixa([x - w, y - h, x + w, y + h]); };
export const soma = (L) => L.reduce((s, o) => s + o.v, 0);
export function porAno(L) {
  const m = {};
  for (const o of L) m[o.a] = (m[o.a] || 0) + o.v;
  return m;
}
export const nomeArea = (s) => String(s).replace(/ (D[aeo]s?|E) /g, (m) => m.toLowerCase());
export const nomePeriodo = (p) => (p % 10 ? `${p % 10}º trimestre de ${Math.floor(p / 10)}` : `${Math.floor(p / 10)}`);

/** Terras indígenas e UCs de proteção integral com garimpo, da maior para a menor área. */
export function proibidas(filtro = () => true) {
  const m = new Map();
  for (const o of D.garimpo?.it || []) {
    if ((o.pr !== 1 && o.pr !== 2) || !o.n || !filtro(o)) continue;
    const r = m.get(o.n) || { n: o.n, pr: o.pr, v: 0, anos: {} };
    r.v += o.v; r.anos[o.a] = (r.anos[o.a] || 0) + o.v;
    m.set(o.n, r);
  }
  return [...m.values()].sort((a, b) => b.v - a.v);
}

/** Curvas de nível da concentração de garimpo (grade de ~4 km suavizada, 5 degraus). */
export function curvas(L) {
  if (!L.length) return [];
  const g = 0.04, pad = 6;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const o of L) { x0 = Math.min(x0, o.x); x1 = Math.max(x1, o.x); y0 = Math.min(y0, o.y); y1 = Math.max(y1, o.y); }
  x0 -= pad * g; y0 -= pad * g;
  const W = Math.ceil((x1 - x0) / g) + pad + 1, H = Math.ceil((y1 - y0) / g) + pad + 1;
  const grade = new Float64Array(W * H);
  for (const o of L) grade[Math.floor((o.y - y0) / g) * W + Math.floor((o.x - x0) / g)] += o.v;
  const { d3 } = window;
  d3.blur2({ data: grade, width: W, height: H }, 4.5);
  const pos = grade.filter((v) => v > 0);
  const ref = percentil(pos, 0.995) || 1;
  return d3.contours().size([W, H]).thresholds([0.012, 0.04, 0.12, 0.28, 0.55].map((t) => t * ref))(grade)
    .map((mp, k) => ({ type: 'Feature', properties: { k }, geometry: { type: 'MultiPolygon',
      coordinates: mp.coordinates.map((pol) => pol.map((an) => an.map(([cx, cy]) => [x0 + cx * g, y0 + cy * g]))) } }));
}

// ------------------------------------------------------------------ ANM e áreas protegidas
let contornos = null;
export function carregaContornos() {
  contornos ||= Promise.all([json('mining/anm.json'), json('mining/areas.json')]).then(([anm, areas]) => {
    D.anm = anm || VAZIO; D.areas = areas || VAZIO;
    for (const f of [...D.anm.features, ...D.areas.features]) f.cx = caixa(f.geometry);
  });
  return contornos;
}
const contem = (fc, x, y) => (fc?.features || []).filter((f) => x >= f.cx[0] && x <= f.cx[2] && y >= f.cx[1] && y <= f.cx[3] && dentro(x, y, f.geometry));
export const processosEm = (x, y) => contem(D.anm, x, y).map((f) => f.properties).sort((a, b) => b.t - a.t);
export const areaEm = (x, y) => contem(D.areas, x, y)[0] || null;

// ------------------------------------------------------------------ pistas
/* Linha de airstrips.json -> objeto. sr = parte limpa em cada ano, "0" a "9" ou "-" (imagem ruim, ano ignorado).
 * st: 1 em uso, 2 perdendo uso, 3 abandonada, 4 reaberta. cat: 0 sem registro, 1 aldeia, 2 cidade ou vila.
 * prio: 1 perto de garimpo ou em terra indígena, 2 floresta amazônica, 3 fora da floresta. */
export const REG_KM = 5;
export const BOMBA_KM = 25;
// nomes do OurAirports vêm em inglês, os do cadastro, em maiúsculas
const limpaNome = (s) => { const t = String(s || '').replace(/ (Airport|Airstrip|Airfield)$/i, ''); return t.length > 4 && t === t.toUpperCase() ? t.toLowerCase().replace(/(^|[\s(.-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/ (D[aeo]s?|E) /g, (m) => m.toLowerCase()) : t; };
let ar = null;
export function pistas() {
  ar ||= json('airstrips/airstrips.json').then((doc) => {
    if (!doc?.data?.length) return null;
    const L = doc.data.map((r, i) => ({ i, x: r[0], y: r[1], x1: r[2], y1: r[3], x2: r[4], y2: r[5], m: r[6], b0: r[7], b1: r[8], st: r[9],
      visto: r[10], fechou: r[11], km: r[12], src: r[13], sr: String(r[14] || ''), nome: limpaNome(r[15]), cat: r[16] || 0, ti: r[17], prio: r[18] || 2,
      chance: r[19], cod: r[20] }));
    const reg = (doc.reg || []).map((r, i) => ({ i, x: r[0], y: r[1], x1: r[2], y1: r[3], x2: r[4], y2: r[5], pub: r[6], nome: limpaNome(r[7]), cod: r[8],
      lugar: r[9], km: r[10], perto: !r[6] && r[10] != null && r[10] <= REG_KM }));
    D.ar = { L, reg, y0: doc.first_year || 2017, em: doc.updated };
    return D.ar;
  });
  return ar;
}
export const rumo = (r) => Math.round(((Math.atan2((r.x2 - r.x1) * Math.cos((r.y * Math.PI) / 180), r.y2 - r.y1) * 180) / Math.PI + 360) % 180);

/** Situação da pista num ano, pela série de imagens. null = ainda não existia. */
export function situacao(r, ano) {
  const s = r.sr, y0 = D.ar.y0, nasceu = r.b1 != null && r.b1 <= ano;
  let i = Math.min(ano - y0, s.length - 1);
  while (i >= 0 && s[i] === '-') i -= 1;
  if (i < 0) return nasceu ? 1 : null;
  const v = +s[i], antes = [...s.slice(0, i)];
  const abriu = antes.some((c) => c !== '-' && +c >= 5);
  if (v >= 5) return antes.some((c, k) => c !== '-' && +c < 3 && [...s.slice(0, k)].some((q) => q !== '-' && +q >= 5)) ? 4 : 1;
  if (v >= 3) return abriu || nasceu ? 2 : null;
  return abriu ? 3 : null;
}
/** Limpa no ano? (imagem ruim: vale o último ano bom) */
export function limpa(r, ano) {
  let k = Math.min(ano - D.ar.y0, r.sr.length - 1);
  while (k >= 0 && r.sr[k] === '-') k -= 1;
  return k >= 0 && +r.sr[k] >= 5;
}
// pista clandestina da Terra Yanomami, alvo das operações: sem nome, sem registro e com garimpo por perto
export const alvoDeBomba = (r, ti) => r.ti === ti && !r.nome && !r.cat && r.km != null && r.km <= BOMBA_KM;

export const radar = () => json('radar/radar.json').then((r) => (D.radar = r));
