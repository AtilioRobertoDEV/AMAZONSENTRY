/* Peças pequenas usadas em todo o site. */
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const nf = new Intl.NumberFormat('pt-BR');
export const num = (v) => nf.format(v);
export const int = (v) => nf.format(Math.round(v));
export const ha = (v) => (v >= 100 ? `${int(v)} ha` : `${nf.format(Math.round(v * 10) / 10)} ha`);
export const haCurto = (v) => (v >= 1e6 ? `${nf.format(Math.round(v / 1e4) / 100)} mi ha` : v >= 1e4 ? `${int(v / 1e3)} mil ha` : ha(v));
export const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '0%');
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const lista = (L) => (L.length > 1 ? `${L.slice(0, -1).join(', ')} e ${L[L.length - 1]}` : String(L[0] ?? ''));

export const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const dia = (d) => `${d.getUTCDate()} ${MESES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
export const mesAno = (d) => `${MESES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
export const quando = (s) => new Date(s).toLocaleString('pt-BR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
export const diaDe = (n) => { const d = new Date(n * 864e5); return `${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`; };

export const km = (v) => (v >= 10 ? `${Math.round(v)} km` : v >= 1 ? `${nf.format(Math.round(v * 10) / 10)} km` : `${Math.round(v * 100) * 10} m`);
export const lat = (v) => `${nf.format(Math.abs(v).toFixed(2))}° ${v < 0 ? 'S' : 'N'}`;
export const lon = (v) => `${nf.format(Math.abs(v).toFixed(2))}° O`;

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const faixa = (v, a, b) => clamp((v - a) / (b - a));
export const suave = (t) => t * t * (3 - 2 * t);
export const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const estreito = () => innerWidth < 860;

export const VAZIO = { type: 'FeatureCollection', features: [] };
export const FC = (features) => ({ type: 'FeatureCollection', features });
export const ponto = (x, y, properties = {}) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [x, y] } });

export function percentil(arr, p) {
  if (!arr.length) return 0;
  const s = Float64Array.from(arr).sort();
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
}

export function noAnel(x, y, ring) {
  let d = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
  }
  return d;
}
export const poligonos = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
export const dentro = (x, y, g) => poligonos(g).some((r) => noAnel(x, y, r[0]) && !r.slice(1).some((h) => noAnel(x, y, h)));
export function caixa(g) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const anda = (c) => {
    if (typeof c[0] !== 'number') { c.forEach(anda); return; }
    b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]); b[2] = Math.max(b[2], c[0]); b[3] = Math.max(b[3], c[1]);
  };
  anda(g.coordinates);
  return b;
}

/** Quadrado de `hectares` centrado no ponto (cada detecção de garimpo é um quadro dessa área). */
export function quadrado(x, y, hectares) {
  const h = Math.sqrt(Math.max(hectares, 0.5) * 1e4) / 111320 / 2, w = h / Math.cos((y * Math.PI) / 180);
  return { type: 'Polygon', coordinates: [[[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h], [x - w, y - h]]] };
}

/** Número que rola até o valor novo. */
export function rola(el, alvo, fmt = int, ms = 700) {
  const de = el._v ?? 0;
  if (el._alvo === alvo) return;
  el._alvo = alvo;
  cancelAnimationFrame(el._raf);
  if (calmo || ms === 0) { el._v = alvo; el.textContent = fmt(alvo); return; }
  const t0 = performance.now();
  const passo = (t) => {
    const k = clamp((t - t0) / ms), e = 1 - (1 - k) ** 4;
    el._v = mix(de, alvo, e);
    el.textContent = fmt(k === 1 ? alvo : el._v);
    if (k < 1) el._raf = requestAnimationFrame(passo);
  };
  el._raf = requestAnimationFrame(passo);
}

export async function copia(txt) {
  try { await navigator.clipboard.writeText(txt); } catch {
    const t = document.createElement('textarea');
    t.value = txt; document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
  }
}
