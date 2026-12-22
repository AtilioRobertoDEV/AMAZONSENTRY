/* Fotos de satélite de um lugar: a data da foto na tela, a folha de contato com todas as antigas e a evolução, que passa
 * uma a uma na ordem do tempo. De perto a imagem é a da Esri, bem mais nítida; onde ela não guarda foto antiga entram os
 * mosaicos anuais do Sentinel-2 (EOX). */
import { $, $$, num, ha, esc, dia, mesAno, MESES, clamp, quadrado, lista, calmo } from './util.js';
import { D, emVolta, soma } from './dados.js';
import { map, E, claro, raster, vis, forcaPistas, ESRI_FOTO, alvo } from './mapa.js';
import * as wb from './wayback.js';
import { S, url, voa } from './painel.js';

const HOJE = new Date().getUTCFullYear(), PERTO = 10, ABAIXO = 'estados-linha';
const EOX = { 2016: '', 2018: '-2018', 2019: '-2019', 2020: '-2020', 2021: '-2021', 2022: '-2022', 2023: '-2023', 2024: '-2024' };
const ANOS_EOX = Object.keys(EOX).map(Number);
const eoxUrl = (a) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless${EOX[a]}_3857/default/g/{z}/{y}/{x}.jpg`;
const CRED_WB = 'Imagens © Esri World Imagery Wayback, Maxar/Vantor e outros', CRED_EOX = 'Sentinel-2 cloudless © EOX (dados Copernicus)';

const F = { escolha: null, L: [], agora: null, chave: '', busca: false, falha: false, aberta: false, T: null };
let el, evo;
const quem = (c) => [c?.who, c?.res ? `${num(c.res)} m por ponto` : ''].filter(Boolean).join(', ');
const nome = (c) => `wb:${c.rel}`;
// a mais nova só entra na lista se for diferente da atual
const antigas = () => (F.agora?.date && F.L.length && F.L[F.L.length - 1].date.getTime() === F.agora.date.getTime() ? F.L.slice(0, -1) : F.L);
const visivel = () => !claro() && !F.T && document.body.dataset.vista !== 'abertura' && map.getZoom() >= 8.9;

export function monta() {
  el = $('#foto'); evo = $('#evolucao');
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.passo) passo(+b.dataset.passo);
    if (b.dataset.foto) { F.escolha = b.dataset.foto === 'auto' ? null : b.dataset.foto; troca(); }
    if ('folha' in b.dataset) { F.aberta = !F.aberta; desenha(); if (F.aberta) $('.contato [aria-pressed="true"]', el)?.scrollIntoView({ block: 'nearest', inline: 'center' }); }
    if ('evolui' in b.dataset) { const c = map.getCenter(); evolucao(c.lng, c.lat, 'aqui'); }
  });
  evo.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.i) { pausa(); pronto(F.T); mostra(+b.dataset.i); }
    if ('toca' in b.dataset) (F.T?.t ? pausa() : roda());
    if ('fim' in b.dataset) fechaEvolucao();
  });
  addEventListener('keydown', (e) => {
    if (!F.T || $('#fontes').open) return;
    if (e.key === 'Escape') fechaEvolucao();
    if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); if (F.T.t) pausa(); else roda(); }
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (d && F.T.ok && !['INPUT', 'CANVAS'].includes(e.target.tagName)) { e.preventDefault(); pausa(); mostra((F.T.i + d + F.T.Q.length) % F.T.Q.length); }
  });
  map.on('moveend', lugar);
  map.on('zoomend', () => { if (!visivel()) el.hidden = true; });
}
export function fecha() { fechaEvolucao(); F.escolha = null; F.aberta = false; troca(); if (el) el.hidden = true; }
export const imagem = () => F.escolha?.replace('eox:', '') || null;
export function escolhe(k) { F.escolha = /^\d{4}$/.test(k) && EOX[k] !== undefined ? `eox:${k}` : /^wb:\d+$/.test(k) ? k : null; if (F.escolha) wb.config().then(troca, () => {}); }

// ------------------------------------------------------------------ que foto está na tela
/** A foto de uma versão neste lugar é a última que mudou até ela. */
function acha(k) {
  const rel = +k.slice(3), c = F.L.find((x) => x.rel === rel);
  if (c) return c;
  const r = wb.versao(rel);
  return r ? { ...r, ...(F.L.filter((x) => x.rdate <= r.rdate).pop() || {}), url: r.url, rel } : null;
}
function atual() {
  const k = F.escolha;
  if (k?.startsWith('eox:')) return { k, titulo: k.slice(4), sub: 'mosaico do Sentinel-2, menos nítido', url: eoxUrl(k.slice(4)), max: 15, cred: CRED_EOX };
  if (k?.startsWith('wb:')) { const c = acha(k); if (c) return { k: F.L.includes(c) ? k : nome(c), titulo: c.date ? mesAno(c.date) : 'Foto antiga', sub: quem(c), dica: c.date ? dia(c.date) : '', url: c.url, max: 19, cred: CRED_WB, c }; }
  // no ano a ano a foto acompanha a linha do tempo: a última tirada até o fim daquele ano
  if (!k && S.modo === 'ano' && S.vista === 'mapa' && F.L.length && S.ano < HOJE) {
    const L = antigas(), c = L.filter((x) => x.date.getUTCFullYear() <= S.ano).pop() || L[0];
    if (c) { const tarde = c.date.getUTCFullYear() > S.ano; return { k: nome(c), auto: true, titulo: mesAno(c.date), sub: tarde ? `a mais antiga daqui, não há de ${S.ano}` : quem(c), dica: dia(c.date), url: c.url, max: 19, cred: CRED_WB, c }; }
  }
  const d = F.agora;
  return { k: 'hoje', titulo: d?.date ? mesAno(d.date) : 'Foto atual', sub: quem(d) || 'a mais recente da Esri', dica: d?.date ? dia(d.date) : '' };
}
const camadas = new Set();
function camada(a) {
  const id = `foto-${a.k.replace(':', '-')}`;
  if (!map.getSource(id)) {
    map.addSource(id, raster([a.url], a.cred, a.max));
    map.addLayer({ id, type: 'raster', source: id, minzoom: 8.3, paint: { 'raster-saturation': -0.2, 'raster-brightness-max': 0.85 } }, ABAIXO);
    camadas.add(id);
  }
  return id;
}
/** Põe no mapa a foto escolhida (ou devolve a atual). */
function troca() {
  if (!el) return;
  const a = atual(), on = a.url && !claro() && !F.T ? camada(a) : null;
  for (const id of camadas) vis(id, id === on);
  desenha(); url();
}
const ordem = () => [...antigas().map(nome), 'hoje'];
function passo(d) {
  const O = ordem(), i = O.indexOf(atual().k), j = clamp((i < 0 ? O.length - 1 : i) + d, 0, O.length - 1);
  F.escolha = O[j] === 'hoje' && S.modo !== 'ano' ? null : O[j];
  troca();
}

// ------------------------------------------------------------------ procurar as fotos do centro do mapa
let espera = null, vez = 0;
export function lugar() {
  if (!el) return;
  clearTimeout(espera);
  if (!visivel()) { el.hidden = true; if (!F.T) for (const id of camadas) vis(id, false); return; }
  troca();
  espera = setTimeout(async () => {
    const n = ++vez, c = map.getCenter(), z = Math.round(clamp(map.getZoom(), PERTO, 17)), t = wb.tileDe(c.lng, c.lat, z), chave = `${z}/${t.y}/${t.x}`;
    const a = await wb.fotoAtual(map);
    if (n !== vez) return;
    F.agora = a;
    if (map.getZoom() < PERTO) { F.L = []; F.chave = ''; troca(); return; }
    if (chave !== F.chave) {
      F.busca = true; F.falha = false; desenha();
      let L = [];
      try { L = await wb.capturas(c.lng, c.lat, z); } catch { F.falha = true; }
      if (n !== vez) return;
      F.L = L; F.chave = F.falha ? '' : chave; F.busca = false; F.t = t;
    }
    troca();
  }, 450);
}
const miniatura = (c) => c.url.replace('{z}', F.t.z).replace('{y}', F.t.y).replace('{x}', F.t.x);
function desenha() {
  el.hidden = !visivel();
  if (el.hidden) return;
  const a = atual(), O = ordem(), i = O.indexOf(a.k), L = antigas(), longe = map.getZoom() < PERTO;
  const txt = longe ? 'Aproxime para ver as fotos antigas' : F.busca ? 'Procurando fotos antigas…' : F.falha ? 'As fotos antigas não carregaram' : L.length ? `Todas as ${L.length + 1} fotos daqui` : 'Só há esta foto nítida aqui';
  const rol = $('.contato', el)?.scrollLeft;
  el.innerHTML = `<div class="placa"><button data-passo="-1" aria-label="Foto anterior"${i <= 0 ? ' disabled' : ''}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4L6 10l6.5 6"/></svg></button>
    <p title="${esc(a.dica ? `Foto de ${a.dica}` : '')}"><b>${esc(a.titulo)}</b><span>${esc(a.sub)}</span></p>
    <button data-passo="1" aria-label="Foto seguinte"${i < 0 || i >= O.length - 1 ? ' disabled' : ''}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4L14 10l-6.5 6"/></svg></button>
    <button class="todas" data-folha aria-expanded="${F.aberta}">${txt}</button>${L.length ? '<button class="roda" data-evolui>Passar em sequência</button>' : ''}</div>
    ${F.aberta && !longe ? `<div class="contato">${L.map((c, k) => quadro(c, a.k, L[k - 1])).join('')}
      ${F.t ? `<button data-foto="hoje" aria-pressed="${a.k === 'hoje'}"${L.length && F.agora?.date && L[L.length - 1].date.getUTCFullYear() === F.agora.date.getUTCFullYear() ? '' : ' class="vira"'}><img src="${miniatura({ url: ESRI_FOTO })}" alt="" loading="lazy" width="104" height="104"><b>${F.agora?.date ? `${MESES[F.agora.date.getUTCMonth()]} ${F.agora.date.getUTCFullYear()}` : 'atual'}</b><span>mais recente</span></button>` : ''}
      <div class="eox"><b>Mosaicos anuais</b><span>Sentinel-2, sem nuvem e menos nítidos</span><p>${ANOS_EOX.map((y) => `<button data-foto="eox:${y}" aria-pressed="${a.k === `eox:${y}`}">${y}</button>`).join('')}</p></div></div>` : ''}`;
  if (rol && $('.contato', el)) $('.contato', el).scrollLeft = rol;
}
const quadro = (c, k, antes) => `<button data-foto="${nome(c)}" aria-pressed="${k === nome(c)}"${antes?.date.getUTCFullYear() === c.date.getUTCFullYear() ? '' : ' class="vira"'} title="${esc(`${dia(c.date)}. ${quem(c)}`)}"><img src="${miniatura(c)}" alt="" loading="lazy" width="104" height="104"><b>${MESES[c.date.getUTCMonth()]} ${c.date.getUTCFullYear()}</b><span>${c.res ? `${num(c.res)} m` : ''}</span></button>`;

// ------------------------------------------------------------------ mosaico anual ruim? pula o ano
/* O mosaico "sem nuvens" ainda tem nuvem, falha ou borrão em alguns lugares. Mede os quatro quadrados em volta do ponto:
 * muito branco sem cor é nuvem, muito preto é falha, quase sem variação é borrão. */
async function ruim(ano, x, y) {
  const n = 2 ** 12, r = (y * Math.PI) / 180, fx = ((x + 180) / 360) * n, fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  const x0 = Math.floor(fx - 0.5), y0 = Math.floor(fy - 0.5);
  try {
    let t = 0, nuvem = 0, vaz = 0, s = 0, s2 = 0;
    await Promise.all([0, 1, 2, 3].map(async (k) => {
      const q = await fetch(eoxUrl(ano).replace('{z}', 12).replace('{y}', y0 + (k >> 1)).replace('{x}', x0 + (k & 1)));
      if (!q.ok) throw new Error(q.status);
      const c = new OffscreenCanvas(64, 64), g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(await createImageBitmap(await q.blob()), 0, 0, 64, 64);
      const d = g.getImageData(0, 0, 64, 64).data;
      for (let i = 0; i < d.length; i += 4) {
        const M = Math.max(d[i], d[i + 1], d[i + 2]), m = Math.min(d[i], d[i + 1], d[i + 2]), l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
        t += 1; s += l; s2 += l * l;
        if (m > 175 && M - m < 40) nuvem += 1;
        if (M < 8) vaz += 1;
      }
    }));
    const media = s / t, dp = Math.sqrt(Math.max(0, s2 / t - media * media));
    return nuvem / t > 0.3 || vaz / t > 0.2 || dp < 4 || (media > 165 && dp < 22);
  } catch { return false; }   // sem conseguir conferir, mantém o ano
}

// ------------------------------------------------------------------ evolução
const SOME = ['pontos', 'quadros', 'quadros-linha', 'curvas-area', 'curvas-linha', 'areas-area', 'areas-linha', 'anm-area', 'anm-lavra', 'anm-pedido', 'fisc-area', 'fisc-linha', 'aneis', 'radar', 'aberturas', 'nomes', 'nomes-pt'];
export const evolucaoAberta = () => (F.T ? [F.T.x, F.T.y] : null);

export async function evolucao(x, y, tipo) {
  fechaEvolucao();
  const T = F.T = { x, y, i: 0, t: null, ok: false, Q: [], ids: [], fora: [], vis: SOME.map((id) => [id, map.getLayer(id) ? map.getLayoutProperty(id, 'visibility') : null]) };
  T.perto = emVolta(x, y, 18);
  if (D.ar) { let d0 = 0.02; for (const r of D.ar.L) { const d = Math.hypot(r.x - x, r.y - y); if (d < d0) { d0 = d; T.pista = r; } } }
  for (const [id] of T.vis) vis(id, false);
  for (const id of camadas) vis(id, false);
  document.body.classList.add('evoluindo');
  document.body.classList.remove('painel-aberto');
  for (const p of S.pinos || []) p.getElement().style.display = 'none';
  el.hidden = true; evo.hidden = false;
  alvo(null); forcaPistas(0.35);
  evo.innerHTML = `<div class="data"><b id="evo-data"></b><p id="evo-nota" aria-live="polite"></p></div><button class="fecha" data-fim aria-label="Fechar a evolução"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16"/></svg></button>
    <p id="evo-carga"><i></i><span>Procurando as fotos deste lugar</span></p><div class="tira"><button data-toca aria-label="Reproduzir"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="p" d="M7 4.5v15l12-7.5z"/><path class="q" d="M7 5h3.6v14H7zM13.6 5h3.6v14h-3.6z"/></svg></button><div id="evo-tira"></div></div>`;
  const zoom = tipo === 'aqui' ? map.getZoom() : tipo === 'pista' ? 14 : 13;
  if (tipo !== 'aqui') voa(x, y, zoom);
  url();
  let L = [];
  if (zoom >= PERTO) try { L = await wb.capturas(x, y, Math.min(17, Math.round(zoom))); } catch { L = []; }
  if (F.T !== T) return;
  // vindo de longe, a foto atual conhecida é de outro lugar: vale a da versão mais nova daqui
  T.agora = tipo === 'aqui' && F.agora ? F.agora : L[L.length - 1] || null;
  const g = T.agora?.date, t = wb.tileDe(x, y, Math.min(16, Math.round(zoom) + 1)), mini = (u) => u.replace('{z}', t.z).replace('{y}', t.y).replace('{x}', t.x);
  if (L.length && g && L[L.length - 1].date.getTime() === g.getTime()) L = L.slice(0, -1);
  T.wb = L.length > 0;
  const Q = T.wb ? L.map((c) => ({ a: c.date.getUTCFullYear(), id: `evo-${c.rel}`, url: c.url, txt: mesAno(c.date), c, max: 19, cred: CRED_WB }))
    : ANOS_EOX.map((a) => ({ a, id: `evo-${a}`, url: eoxUrl(a), txt: String(a), max: 15, cred: CRED_EOX }));
  Q.push({ a: HOJE, id: 'evo-hoje', url: ESRI_FOTO, txt: g ? mesAno(g) : 'Hoje', max: 19, cred: 'Imagens © Esri, Maxar', hoje: true });
  if (!T.wb) {
    const R = await Promise.all(ANOS_EOX.map((a) => ruim(a, x, y)));
    if (F.T !== T) return;
    T.fora = ANOS_EOX.filter((_, i) => R[i]);
  }
  T.Q = Q.filter((q) => q.hoje || !T.fora.includes(q.a));
  for (const q of T.Q) {
    map.addSource(q.id, raster([q.url], q.cred, q.max));
    map.addLayer({ id: q.id, type: 'raster', source: q.id, paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: calmo ? 0 : 450 }, 'raster-fade-duration': 0 } }, ABAIXO);
  }
  map.addSource('evo-g', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'evo-g', type: 'line', source: 'evo-g', paint: { 'line-color': ['case', ['get', 'novo'], '#ffffff', '#c9f4ee'], 'line-width': ['case', ['get', 'novo'], 2.2, 1], 'line-opacity': ['case', ['get', 'novo'], 1, 0.6] } }, 'ar-casa');
  $('#evo-tira').innerHTML = T.Q.map((q, i) => `<button data-i="${i}" disabled><img src="${mini(q.url)}" alt="" width="76" height="52"><span>${q.txt}</span></button>`).join('');
  // baixa a área em todas as fotos antes de rodar, para a troca ser instantânea
  const t0 = performance.now();
  const confere = () => {
    if (F.T !== T || T.ok) return;
    const anda = map.isMoving(), n = anda ? 0 : T.Q.filter((q) => map.isSourceLoaded(q.id)).length;
    $('#evo-carga i').style.setProperty('--w', n / T.Q.length);
    $('#evo-carga span').textContent = anda ? `Indo até o lugar` : `Carregando ${n} de ${T.Q.length} fotos`;
    if (n === T.Q.length || performance.now() - t0 > 45000) { pronto(T); mostra(0); roda(); return; }
    setTimeout(confere, 250);
  };
  setTimeout(confere, 300);
}
function pronto(T) { if (!T || T.ok) return; T.ok = true; $('#evo-carga').hidden = true; $$('#evo-tira button').forEach((b) => { b.disabled = false; }); }
function mostra(i) {
  const T = F.T;
  if (!T?.Q.length) return;
  T.i = i;
  const q = T.Q[i], de = i ? T.Q[i - 1].a + 1 : q.a, N = [];
  T.Q.forEach((o, k) => map.setPaintProperty(o.id, 'raster-opacity', k === i ? 1 : 0));
  $('#evo-data').textContent = q.txt;
  $$('#evo-tira button').forEach((b, k) => b.setAttribute('aria-pressed', k === i));
  const b = $$('#evo-tira button')[i], cx = $('#evo-tira');
  cx.scrollTo({ left: b.offsetLeft - cx.clientWidth / 2 + b.offsetWidth / 2, behavior: calmo ? 'auto' : 'smooth' });
  if (T.pista) {
    const y0 = D.ar.y0, c = T.pista.sr[q.a - y0];
    N.push(c == null ? (q.a < y0 ? `A medição da pista começa em ${y0}.` : 'A pista ainda não foi medida neste ano.') : c === '-' ? `A imagem de medição de ${q.a} estava ruim.` : `${+c * 10}% da pista limpa em ${q.a}.`);
  }
  // 2018 é a linha de base: o que já existia não conta como novo
  const novo = (o) => o.a >= Math.max(de, 2019) && o.a <= q.a, ate = T.perto.filter((o) => o.a <= q.a), nv = soma(ate.filter(novo));
  map.getSource('evo-g').setData({ type: 'FeatureCollection', features: ate.map((o) => ({ type: 'Feature', properties: { novo: novo(o) }, geometry: quadrado(o.x, o.y, o.v) })) });
  if (q.a < 2018) N.push('O mapeamento de garimpo começa em 2018.');
  else if (ate.length) N.push(`${ha(soma(ate))} de garimpo mapeado em volta${nv ? `, ${ha(nv)} surgidos ${de < q.a ? `de ${Math.max(de, 2019)} a ${q.a}` : `em ${q.a}`}, no contorno branco` : ''}.`);
  else N.push(`Nenhum garimpo mapeado em volta até ${q.a}.`);
  const m = q.c || (q.hoje ? F.T.agora : null);
  N.push(q.c || q.hoje ? (m?.date ? `Foto de ${dia(m.date)}${quem(m) ? `, ${quem(m)}` : ''}.` : 'Foto mais recente da Esri.') : 'Mosaico anual do Sentinel-2, sem nuvem.');
  if (q.hoje && !T.wb) N.push('Não há fotos nítidas antigas deste ponto.');
  if (T.fora.length && !i) N.push(`${lista(T.fora)} ${T.fora.length > 1 ? 'ficaram' : 'ficou'} de fora: imagem ruim aqui.`);
  $('#evo-nota').textContent = N.join(' ');
}
function roda() {
  const T = F.T;
  if (!T?.Q.length) return;
  pronto(T);
  const fim = () => T.i === T.Q.length - 1, passo = () => { mostra((T.i + 1) % T.Q.length); T.t = setTimeout(passo, fim() ? 3400 : 1500); };
  clearTimeout(T.t); T.t = setTimeout(passo, fim() ? 400 : 1500);
  evo.classList.add('rodando'); $('[data-toca]', evo).setAttribute('aria-label', 'Pausar');
}
function pausa() { const T = F.T; if (!T) return; clearTimeout(T.t); T.t = null; evo.classList.remove('rodando'); $('[data-toca]', evo)?.setAttribute('aria-label', 'Reproduzir'); }
function fechaEvolucao() {
  const T = F.T;
  if (!T) return;
  pausa(); F.T = null;
  if (map.getLayer('evo-g')) { map.removeLayer('evo-g'); map.removeSource('evo-g'); }
  for (const q of T.Q) if (map.getLayer(q.id)) { map.removeLayer(q.id); map.removeSource(q.id); }
  for (const [id, v] of T.vis) vis(id, v !== 'none');
  for (const p of S.pinos || []) p.getElement().style.display = '';
  document.body.classList.remove('evoluindo');
  evo.hidden = true; evo.innerHTML = '';
  forcaPistas(1); troca(); lugar();
}
