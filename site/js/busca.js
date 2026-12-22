/* Busca de lugar (terras, pistas, cidades, estados e coordenadas) e os nomes escritos no mapa. */
import { $, $$, esc, ponto, caixa, int, clamp } from './util.js';
import { D, json, nomeArea } from './dados.js';
import { map, dados, claro, vis } from './mapa.js';
import { voa, voaCaixa } from './painel.js';
import * as ficha from './ficha.js';

const limpo = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
let I = null, R = [], sel = -1;
async function indice() {
  if (I) return I;
  const c = await json('base/cidades.json'), out = [];
  for (const n of new Set((D.areas?.features || []).map((f) => f.properties.n))) out.push({ t: nomeArea(n), s: 'terra protegida com garimpo', p: 5, vai: () => ficha.area(n) });
  for (const f of D.estados?.features || []) if ('AC AM AP MA MT PA RO RR TO'.includes(f.properties.uf)) out.push({ t: f.properties.nome, s: 'estado', p: 6, vai: () => { ficha.fecha(); voaCaixa(caixa(f.geometry)); } });
  for (const [n, uf, x, y, pop] of c?.data || []) out.push({ t: n, s: `cidade, ${uf}`, p: 2 + Math.log10(pop) / 3, vai: () => { ficha.fecha(); voa(x, y, 10.5); } });
  for (const r of D.ar?.L || []) if (r.nome || r.cod) out.push({ t: r.nome || r.cod, s: `pista fora do cadastro da ANAC, ${int(r.m)} m`, k: r.cod, p: 3, vai: () => ficha.pista(r, true) });
  for (const r of D.ar?.reg || []) out.push({ t: r.nome || r.cod, s: `pista registrada, ${r.lugar || ''}`, k: `${r.cod} ${r.lugar || ''}`, p: 1, vai: () => ficha.registrada(r, true) });
  for (const o of out) o.k = limpo(`${o.t} ${o.k || ''}`);
  return (I = out);
}
/** Aceita "-6,22, -57,75", "-6.22 -57.75" e "6°13'S 57°45'O". */
function coordenada(q) {
  const g = [...q.matchAll(/(\d{1,2})\s*°\s*(\d{1,2}(?:[.,]\d+)?)?\s*['’′]?\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*["”″])?\s*([NSOLWE])/gi)];
  if (g.length === 2) { const v = g.map((m) => (+m[1] + +(m[2] || '0').replace(',', '.') / 60 + +(m[3] || '0').replace(',', '.') / 3600) * (/[SOW]/i.test(m[4]) ? -1 : 1)); return [v[1], v[0]]; }
  const m = /^\s*(-?\d{1,2}(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:[.,]\d+)?)\s*$/.exec(q);
  if (!m) return null;
  const y = +m[1].replace(',', '.'), x = +m[2].replace(',', '.');
  return Math.abs(y) <= 35 && x > -180 && x < 180 ? [x, y] : null;
}
async function procura() {
  const q = $('#busca-q').value.trim(), k = limpo(q), c = coordenada(q);
  if (c) R = [{ t: `${c[1]}, ${c[0]}`, s: 'ir para a coordenada', vai: () => { voa(c[0], c[1], 13); ficha.vazio({ lng: c[0], lat: c[1] }); } }];
  else if (k.length < 2) R = [];
  else {
    const L = await indice();
    if ($('#busca-q').value.trim() !== q) return;
    const pal = k.split(/\s+/);
    R = L.map((o) => ({ o, n: pal.every((w) => o.k.includes(w)) ? o.p + (o.k.startsWith(k) ? 5 : o.k.includes(` ${k}`) ? 3 : 0) : 0 })).filter((r) => r.n).sort((a, b) => b.n - a.n).slice(0, 8).map((r) => r.o);
  }
  sel = R.length ? 0 : -1;
  const u = $('#busca-r');
  u.hidden = k.length < 2 && !c;
  u.innerHTML = R.length ? R.map((r, i) => `<li role="option" id="br-${i}" data-i="${i}" aria-selected="${i === sel}"><b>${esc(r.t)}</b><span>${esc(r.s)}</span></li>`).join('') : '<li class="nada">Nada com esse nome. Tente uma cidade, uma terra indígena ou uma coordenada como -6.22, -57.75.</li>';
  marca();
}
function marca() {
  const i = $('#busca-q');
  i.setAttribute('aria-expanded', !$('#busca-r').hidden);
  if (sel >= 0) i.setAttribute('aria-activedescendant', `br-${sel}`); else i.removeAttribute('aria-activedescendant');
  $$('#busca-r [role=option]').forEach((l, k) => l.setAttribute('aria-selected', k === sel));
}
const esconde = () => { $('#busca-r').hidden = true; marca(); };
function vai(i) { const r = R[i]; if (!r) return; $('#busca-q').value = r.t; $('#busca-q').blur(); esconde(); r.vai(); }
export function monta() {
  const q = $('#busca-q');
  q.addEventListener('input', procura); q.addEventListener('focus', procura);
  q.addEventListener('blur', () => setTimeout(esconde, 150));
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); vai(sel); }
    if (e.key === 'Escape') { e.stopPropagation(); esconde(); q.blur(); }
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (d && R.length) { e.preventDefault(); sel = (sel + d + R.length) % R.length; marca(); }
  });
  $('#busca-r').addEventListener('mousedown', (e) => { const l = e.target.closest('[data-i]'); if (l) { e.preventDefault(); vai(+l.dataset.i); } });
}

// ------------------------------------------------------------------ nomes no mapa
/* Escritos com a própria letra do site, sem servidor de fontes: o MapLibre desenha cada letra a partir da fonte da página. */
const FASES = { estado: 0, cidade: 1, terra: 2 };
export async function rotulos() {
  const c = await json('base/cidades.json');
  await document.fonts.load('600 24px Anybody', 'Amazônia').catch(() => {});
  if (!map.getLayer('nomes')) {
    const Z = (...p) => ['interpolate', ['linear'], ['zoom'], ...p];
    map.addLayer({ id: 'nomes', type: 'symbol', source: 'd-nomes', filter: ['step', ['zoom'], ['==', ['get', 'f'], 0], 5, ['all', ['<=', ['get', 'f'], 1], ['>=', ['get', 'p'], 60000]], 6.4, ['>=', ['get', 'p'], 18000], 8, true],
      layout: { 'text-field': ['get', 'n'], 'text-font': ['Anybody', 'Anybody semibold'], 'text-size': Z(3, ['match', ['get', 'f'], 0, 11, 11], 6, ['match', ['get', 'f'], 0, 17, 12.5], 11, ['match', ['get', 'f'], 0, 22, 15]),
        'text-letter-spacing': ['match', ['get', 'f'], 0, 0.06, 0], 'text-max-width': 8, 'symbol-sort-key': ['get', 'o'], 'text-padding': 6, 'text-anchor': ['match', ['get', 'f'], 1, 'left', 'center'], 'text-offset': ['match', ['get', 'f'], 1, ['literal', [0.5, 0]], ['literal', [0, 0]]] } });
    map.addLayer({ id: 'nomes-pt', type: 'circle', source: 'd-nomes', filter: ['step', ['zoom'], false, 5, ['all', ['==', ['get', 'f'], 1], ['>=', ['get', 'p'], 60000]], 6.4, ['all', ['==', ['get', 'f'], 1], ['>=', ['get', 'p'], 18000]], 8, ['==', ['get', 'f'], 1]],
      paint: { 'circle-radius': 2.2, 'circle-stroke-width': 1 } }, 'nomes');
    const EST = { AC: [-70.3, -9.1], AM: [-64.9, -4.2], AP: [-52, 1.5], MA: [-45.3, -5.2], MT: [-55.4, -12.7], PA: [-52.8, -4.4], RO: [-63, -11], RR: [-61.3, 1.8], TO: [-48.2, -9.8] };
    const fs = (D.estados?.features || []).filter((f) => EST[f.properties.uf]).map((f) => ponto(...EST[f.properties.uf], { n: f.properties.nome, f: FASES.estado, p: 1e9, o: 0 }));
    for (const [n, , x, y, pop] of c?.data || []) fs.push(ponto(x, y, { n, f: 1, p: pop, o: 10 - Math.log10(pop) }));
    for (const f of D.areas?.features || []) {
      const a = (f.cx[2] - f.cx[0]) * (f.cx[3] - f.cx[1]);
      fs.push(ponto((f.cx[0] + f.cx[2]) / 2, (f.cx[1] + f.cx[3]) / 2, { n: nomeArea(f.properties.n).replace(/^(Terra|Território) Indígena /, 'TI '), f: 2, p: a * 30000, o: 12 - clamp(a) }));
    }
    dados('d-nomes', fs);
  }
  corNomes();
}
export function corNomes() {
  if (!map.getLayer('nomes')) return;
  const dupla = claro();                       // Mapa e Relevo já trazem os nomes desenhados
  vis('nomes', !dupla); vis('nomes-pt', !dupla);
  map.setPaintProperty('nomes', 'text-color', '#ffffff'); map.setPaintProperty('nomes', 'text-opacity', ['match', ['get', 'f'], 0, 0.75, 0.95]);
  map.setPaintProperty('nomes', 'text-halo-color', 'rgba(14,33,24,.75)'); map.setPaintProperty('nomes', 'text-halo-width', 1.3);
  map.setPaintProperty('nomes-pt', 'circle-color', '#fff'); map.setPaintProperty('nomes-pt', 'circle-stroke-color', '#0e2118');
}
