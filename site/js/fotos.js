/* Fotos de satélite de um lugar: a data da foto na tela, a folha de contato com todas as antigas e a evolução, que passa
 * uma a uma na ordem do tempo. De perto a imagem é a da Esri, bem mais nítida; de longe, e onde ela não guarda foto antiga,
 * entram os mosaicos anuais do Sentinel-2 (EOX). Vale em qualquer zoom: nunca some da tela. */
import { $, $$, num, ha, esc, dia, mesAno, MESES, clamp, quadrado, lista, calmo } from './util.js';
import { D, emVolta, naCaixa, soma } from './dados.js';
import { map, E, claro, raster, vis, forcaPistas, ESRI_FOTO, LONGE, ralos, alvo } from './mapa.js';
import * as wb from './wayback.js';
import { S, url, voa } from './painel.js';

const HOJE = new Date().getUTCFullYear(), PERTO = 10, ABAIXO = 'estados-linha';
const EOX = { 2016: '', 2018: '-2018', 2019: '-2019', 2020: '-2020', 2021: '-2021', 2022: '-2022', 2023: '-2023', 2024: '-2024', 2025: '-2025' };
const ANOS_EOX = Object.keys(EOX).map(Number);
// os dois primeiros mosaicos saem azulados e claros: puxa para o tom dos outros
const tom = (a) => (a <= 2018 ? { 'raster-hue-rotate': -28, 'raster-brightness-max': 0.7, 'raster-contrast': 0.15 } : {});
const eoxUrl = (a) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless${EOX[a]}_3857/default/g/{z}/{y}/{x}.jpg`;
const CRED_WB = 'Imagens © Esri World Imagery Wayback, Maxar/Vantor e outros', CRED_EOX = 'Sentinel-2 cloudless © EOX (dados Copernicus)';

const F = { escolha: null, L: [], agora: null, chave: '', busca: false, falha: false, aberta: false, T: null };
let el, evo;
const quem = (c) => c?.aprox ? 'data de publicação, a da foto a Esri não diz' : [c?.who, c?.res ? `${num(c.res)} m por ponto` : ''].filter(Boolean).join(', ');
const nome = (c) => `wb:${c.rel}`;
// a mais nova só entra na lista se for diferente da atual
const antigas = () => (F.agora?.date && F.L.length && F.L[F.L.length - 1].date.getTime() === F.agora.date.getTime() ? F.L.slice(0, -1) : F.L);
const visivel = () => !F.T && document.body.dataset.vista === 'mapa';
const longe = () => map.getZoom() < PERTO;

export function monta() {
  el = $('#foto'); evo = $('#evolucao');
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.passo) passo(+b.dataset.passo);
    if (b.dataset.foto) { F.escolha = b.dataset.foto === 'auto' ? null : b.dataset.foto; troca(); }
    if ('folha' in b.dataset) { F.aberta = !F.aberta; desenha(); if (F.aberta) $('.contato [aria-pressed="true"]', el)?.scrollIntoView({ block: 'nearest', inline: 'center' }); }
    if ('satelite' in b.dataset) $('[data-fundo="natural"]').click();
    if ('evolui' in b.dataset) { const c = map.getCenter(); evolucao(c.lng, c.lat, 'aqui'); }
  });
  evo.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.i) vaiPara(+b.dataset.i);
    if ('toca' in b.dataset) (F.T?.roda ? pausa() : roda());
    if ('fim' in b.dataset) fechaEvolucao();
  });
  addEventListener('keydown', (e) => {
    if (!F.T || $('#fontes').open) return;
    if (e.key === 'Escape') fechaEvolucao();
    if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); if (F.T.roda) pausa(); else roda(); }
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (d && F.T.Q.length && !['INPUT', 'CANVAS'].includes(e.target.tagName)) { e.preventDefault(); vaiPara((F.T.i + d + F.T.Q.length) % F.T.Q.length); }
  });
  map.on('moveend', lugar);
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
const mosaico = (a) => ({ k: `eox:${a}`, titulo: String(a), sub: 'mosaico do ano, Sentinel-2', url: eoxUrl(a), max: 15, cred: CRED_EOX, tom: tom(a) });
function atual() {
  const k = F.escolha;
  if (k?.startsWith('eox:')) return mosaico(+k.slice(4));
  if (k?.startsWith('wb:')) { const c = acha(k); if (c) return { k: F.L.includes(c) ? k : nome(c), titulo: c.date ? mesAno(c.date) : 'Foto antiga', sub: quem(c), dica: c.date ? dia(c.date) : '', url: c.url, max: 19, cred: CRED_WB, c }; }
  // no ano a ano a foto acompanha a linha do tempo: a última tirada até o fim daquele ano
  if (!k && S.modo === 'ano' && longe() && map.getZoom() > 6.5 && EOX[S.ano] !== undefined) return { ...mosaico(S.ano), auto: true };
  if (!k && S.modo === 'ano' && !longe() && F.L.length && S.ano < HOJE) {
    const L = antigas(), c = L.filter((x) => x.date.getUTCFullYear() <= S.ano).pop() || L[0];
    if (c) { const tarde = c.date.getUTCFullYear() > S.ano; return { k: nome(c), auto: true, titulo: mesAno(c.date), sub: tarde ? `a mais antiga daqui, não há de ${S.ano}` : quem(c), dica: dia(c.date), url: c.url, max: 19, cred: CRED_WB, c }; }
  }
  const d = F.agora;
  if (longe()) return { k: 'hoje', titulo: String(HOJE), sub: 'mosaico do ano, Sentinel-2' };
  return { k: 'hoje', titulo: d?.date ? mesAno(d.date) : 'Foto atual', sub: quem(d) || 'a mais recente da Esri', dica: d?.date ? dia(d.date) : '' };
}
const camadas = new Set();
function camada(a) {
  const id = `foto-${a.k.replace(':', '-')}`;
  if (!map.getSource(id)) {
    map.addSource(id, raster([a.url], a.cred, a.max));
    map.addLayer({ id, type: 'raster', source: id, paint: a.tom || {} }, ABAIXO);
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
const ordem = () => [...(longe() || !F.L.length ? ANOS_EOX.map((a) => `eox:${a}`) : antigas().map(nome)), 'hoje'];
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
  if (longe()) { vez += 1; F.L = []; F.chave = ''; F.busca = false; F.falha = false; F.agora = null; desenha(); return; }
  espera = setTimeout(async () => {
    const n = ++vez, c = map.getCenter(), z = Math.round(clamp(map.getZoom(), PERTO, 17)), t = wb.tileDe(c.lng, c.lat, z), chave = `${z}/${t.y}/${t.x}`;
    wb.fotoAtual(map).then((a) => { if (n === vez) { F.agora = a; troca(); } });
    if (chave === F.chave) return;
    F.busca = true; F.falha = false; desenha();
    let L = [];
    try { L = await wb.capturas(c.lng, c.lat, z, () => { if (F.chave === chave) troca(); }); } catch { F.falha = true; }
    if (n !== vez) return;
    F.L = L; F.chave = F.falha ? '' : chave; F.busca = false; F.t = t;
    troca();
  }, 350);
}
const miniatura = (c) => c.url.replace('{z}', F.t.z).replace('{y}', F.t.y).replace('{x}', F.t.x);
const SETA = { '-1': 'M12.5 4L6 10l6.5 6', 1: 'M7.5 4L14 10l-6.5 6' };
function desenha() {
  el.hidden = !visivel();
  if (el.hidden) return;
  if (claro()) { el.innerHTML = '<div class="placa"><button class="todas" data-satelite>Ver no satélite, com timelapse e fotos antigas</button></div>'; return; }
  const a = atual(), O = ordem(), i = O.indexOf(a.k), L = antigas();
  const txt = longe() ? 'Todos os anos' : F.busca ? 'Procurando fotos antigas…' : F.falha ? 'As fotos nítidas não carregaram' : L.length ? `Todas as ${L.length + 1} fotos` : F.L.pendente ? 'Procurando fotos antigas…' : 'Todos os anos';
  const rol = $('.contato', el)?.scrollLeft, passo = (d, nome, fim) => `<button data-passo="${d}" aria-label="${nome}" title="${nome}"${fim ? ' disabled' : ''}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="${SETA[d]}"/></svg></button>`;
  el.innerHTML = `<div class="placa"><button class="roda" data-evolui aria-label="Timelapse"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>Timelapse</button>${passo(-1, 'Imagem anterior', i <= 0)}
    <p title="${esc(a.dica ? `Foto de ${a.dica}` : '')}"><b>${esc(a.titulo)}</b><span>${esc(a.sub)}</span></p>${passo(1, 'Imagem seguinte', i < 0 || i >= O.length - 1)}
    <button class="todas" data-folha aria-expanded="${F.aberta}">${txt}</button></div>
    ${F.aberta ? `<div class="contato">${longe() ? '' : L.map((c, k) => quadro(c, a.k, L[k - 1])).join('')}
      ${F.t && !longe() ? `<button data-foto="hoje" aria-pressed="${a.k === 'hoje'}"${L.length && F.agora?.date && L[L.length - 1].date.getUTCFullYear() === F.agora.date.getUTCFullYear() ? '' : ' class="vira"'}><img src="${miniatura({ url: ESRI_FOTO })}" alt="" loading="lazy" width="104" height="104"><b>${F.agora?.date ? `${MESES[F.agora.date.getUTCMonth()]} ${F.agora.date.getUTCFullYear()}` : 'atual'}</b><span>mais recente</span></button>` : ''}
      <div class="eox"><b>Mosaicos anuais</b><span>${longe() ? 'Aproxime até ver um rio ou uma vila e aqui aparecem as fotos nítidas, com data' : 'Sentinel-2, sem nuvem e menos nítidos'}</span><p>${ANOS_EOX.map((y) => `<button data-foto="eox:${y}" aria-pressed="${a.k === `eox:${y}`}">${y}</button>`).join('')}${longe() ? `<button data-foto="auto" aria-pressed="${a.k === 'hoje'}">${HOJE}</button>` : ''}</p></div></div>` : ''}`;
  if (rol && $('.contato', el)) $('.contato', el).scrollLeft = rol;
}
const quadro = (c, k, antes) => `<button data-foto="${nome(c)}" aria-pressed="${k === nome(c)}"${antes?.date.getUTCFullYear() === c.date.getUTCFullYear() ? '' : ' class="vira"'} title="${esc(`${dia(c.date)}. ${quem(c)}`)}"><img src="${miniatura(c)}" alt="" loading="lazy" width="104" height="104"><b>${MESES[c.date.getUTCMonth()]} ${c.date.getUTCFullYear()}</b><span>${c.res ? `${num(c.res)} m` : ''}</span></button>`;

// ------------------------------------------------------------------ mosaico anual ruim? pula o ano
/* O mosaico "sem nuvens" ainda tem nuvem, falha ou borrão em alguns lugares. Mede os quatro quadrados em volta do ponto:
 * muito branco sem cor é nuvem, muito preto é falha, quase sem variação é borrão (de 2019 em diante o
 * mosaico é limpo, e pouca variação é só floresta fechada). */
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
    return nuvem / t > 0.3 || vaz / t > 0.2 || dp < (ano < 2019 ? 4 : 0.8) || (media > 165 && dp < 22);
  } catch { return false; }   // sem conseguir conferir, mantém o ano
}

// ------------------------------------------------------------------ evolução
const SOME = ['pontos', 'quadros', 'quadros-linha', 'curvas-area', 'curvas-linha', 'areas-area', 'areas-linha', 'anm-area', 'anm-lavra', 'anm-pedido', 'fisc-area', 'fisc-linha', 'aneis', 'radar', 'aberturas', 'nomes', 'nomes-pt'];
export const evolucaoAberta = () => (F.T ? [F.T.x, F.T.y] : null);

export async function evolucao(x, y, tipo) {
  fechaEvolucao();
  const T = F.T = { x, y, i: 0, t: null, roda: false, Q: [], ids: [], fora: [], vis: SOME.map((id) => [id, map.getLayer(id) ? map.getLayoutProperty(id, 'visibility') : null]) };
  if (D.ar) { let d0 = 0.02; for (const r of D.ar.L) { const d = Math.hypot(r.x - x, r.y - y); if (d < d0) { d0 = d; T.pista = r; } } }
  for (const [id] of T.vis) vis(id, false);
  for (const id of camadas) vis(id, false);
  document.body.classList.add('evoluindo');
  document.body.classList.remove('painel-aberto');
  for (const p of S.pinos || []) p.getElement().style.display = 'none';
  el.hidden = true; evo.hidden = false;
  alvo(null); forcaPistas(0.35);
  evo.innerHTML = `<div class="data"><b id="evo-data"></b><p id="evo-nota" aria-live="polite"></p></div><button class="fecha" data-fim aria-label="Fechar a evolução"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16"/></svg></button>
    <p id="evo-carga"><i></i><span>Procurando as imagens deste lugar</span></p><div class="tira"><button data-toca aria-label="Reproduzir"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="p" d="M7 4.5v15l12-7.5z"/><path class="q" d="M7 5h3.6v14H7zM13.6 5h3.6v14h-3.6z"/></svg></button><div id="evo-tira"></div></div>`;
  const zoom = tipo === 'aqui' ? map.getZoom() : tipo === 'pista' ? 14 : 13, amplo = zoom < 8.8;
  // de longe, conta o garimpo da tela inteira
  T.perto = amplo ? naCaixa(map.getBounds().toArray().flat()) : emVolta(x, y, 18);
  T.onde = amplo ? 'na tela' : 'em volta';
  if (tipo !== 'aqui') voa(x, y, zoom);
  url();
  let L = [];
  if (zoom >= PERTO) {
    try {
      L = await wb.capturas(x, y, Math.min(17, Math.round(zoom)));
      // aqui vale esperar as datas atrasadas: foto fora de ordem estraga a sequência
      if (F.T === T) $('#evo-carga span').textContent = 'Conferindo a data de cada foto';
      await Promise.race([L.todas, new Promise((ok) => { setTimeout(ok, 8000); })]);
    } catch { L = []; }
  }
  if (F.T !== T) return;
  // vindo de longe, a foto atual conhecida é de outro lugar: vale a da versão mais nova daqui
  T.agora = tipo === 'aqui' && F.agora ? F.agora : L[L.length - 1] || null;
  const g = T.agora?.date, t = wb.tileDe(x, y, Math.min(16, Math.round(zoom) + 1)), mini = (u) => u.replace('{z}', t.z).replace('{y}', t.y).replace('{x}', t.x);
  // foto em preto e branco entra quase branca: parece um clarão no meio da sequência
  L = L.filter((c) => c.date.getTime() !== g?.getTime() && c.nuvem < 0.45 && !c.cinza);
  T.wb = L.length > 0;
  // de longe, a miniatura usa um quadrado que cobre a tela
  const miniLonge = (q) => { const u = wb.tileDe(x, y, Math.max(3, Math.round(zoom) - (q.lado ? 1 : 0))); return q.url.replace('{z}', u.z).replace('{y}', u.y).replace('{x}', u.x); };
  const Q = T.wb ? L.map((c) => ({ a: c.date.getUTCFullYear(), id: `evo-${c.rel}`, url: c.url, txt: mesAno(c.date), c, max: 19, cred: CRED_WB }))
    : ANOS_EOX.map((a) => ({ a, id: `evo-${a}`, url: eoxUrl(a), txt: String(a), max: 15, cred: CRED_EOX, tom: tom(a) }));
  Q.push(amplo ? { a: HOJE, id: 'evo-hoje', url: LONGE('cor')[0], txt: String(HOJE), max: 8, lado: 512, cred: 'Copernicus Sentinel-2, mosaico próprio', tom: { 'raster-brightness-max': 0.72, 'raster-saturation': 0.12 } }
    : { a: g ? g.getUTCFullYear() : HOJE, id: 'evo-hoje', url: ESRI_FOTO, txt: g ? mesAno(g) : 'Hoje', max: 19, cred: 'Imagens © Esri, Maxar', hoje: true });
  if (T.wb) {
    // nem sempre a versão mais nova da Esri tem a foto mais nova
    const quando = (q) => (q.hoje ? g || Infinity : q.c.date);
    Q.sort((a, b) => quando(a) - quando(b));
    // onde a Esri passa três anos ou mais sem foto (ou parou no passado), os anos que faltam vêm do Sentinel-2
    const tem = Q.map((q) => q.a), falta = (a) => { const b = Math.max(...tem.filter((t) => t <= a)), c = Math.min(...tem.filter((t) => t >= a)); return b < a && c > a && c - b > 2; };
    const faltam = zoom <= 14.6 ? ANOS_EOX.filter((a) => a > 2018 && falta(a)) : [], R = await Promise.all(faltam.map((a) => ruim(a, x, y)));
    if (F.T !== T) return;
    faltam.forEach((a, i) => { if (!R[i]) Q.push({ a, id: `evo-${a}`, url: eoxUrl(a), txt: String(a), max: 15, cred: CRED_EOX, extra: true }); });
    Q.sort((a, b) => a.a - b.a);
  }
  if (!T.wb && !amplo) {
    const R = await Promise.all(ANOS_EOX.map((a) => ruim(a, x, y)));
    if (F.T !== T) return;
    T.fora = ANOS_EOX.filter((_, i) => R[i]);
  }
  T.Q = Q.filter((q) => q.hoje || q.c || !T.fora.includes(q.a));
  // de perto, o contorno de cada garimpo; de longe, um ponto por lugar
  const cor = ['case', ['get', 'novo'], '#ffffff', '#ffb84d'];
  T.amplo = amplo;
  map.addSource('evo-g', { type: 'geojson', data: { type: 'FeatureCollection', features: amplo ? ralos(T.perto, 50) : [] } });
  map.addLayer(amplo ? { id: 'evo-g', type: 'circle', source: 'evo-g', filter: ['<', ['get', 'a'], 0], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 0.8, 6, 1.4, 9, 2.4] } }
    : { id: 'evo-g', type: 'line', source: 'evo-g', paint: { 'line-color': cor, 'line-width': ['case', ['get', 'novo'], 2.2, 1], 'line-opacity': ['case', ['get', 'novo'], 1, 0.28] } }, 'ar-casa');
  $('#evo-tira').innerHTML = T.Q.map((q, i) => `<button data-i="${i}"><img src="${q.lado || amplo ? miniLonge(q) : mini(q.url)}" alt="" loading="lazy" width="76" height="52"><span>${q.txt}</span></button>`).join('');
  // vindo de longe, espera a câmera chegar antes de baixar as imagens
  const parte = () => { if (F.T !== T) return; if (map.isMoving()) { setTimeout(parte, 150); return; } espia(0, () => { mostra(0); roda(); }); };
  setTimeout(parte, 60);
}
const ADIANTE = 2, MUDA = calmo ? 0 : 420;
/* As imagens entram aos poucos: a da vez e as duas seguintes. Assim o timelapse começa logo e a placa de vídeo não carrega
 * dezenas de fotos de uma vez. Nenhuma aparece antes de chegar inteira. */
// de longe, o mosaico deste ano só cobre a Amazônia Legal: o do ano anterior fica por baixo, senão o resto da tela clareia
const base = (i) => (F.T.amplo && i > 0 && i === F.T.Q.length - 1 ? i - 1 : undefined);
function prepara(i) {
  const T = F.T, n = T.Q.length;
  T.Q.forEach((q, k) => {
    const d = (k - i + n) % n, usa = d <= ADIANTE || k === T.vista || k === base(T.vista) || T.sai?.includes(k);
    if (usa && !map.getSource(q.id)) {
      map.addSource(q.id, { ...raster([q.url], q.cred, q.max), ...(q.lado ? { tileSize: q.lado } : {}) });
      map.addLayer({ id: q.id, type: 'raster', source: q.id, paint: { ...q.tom, 'raster-opacity': 0, 'raster-opacity-transition': { duration: MUDA }, 'raster-fade-duration': 0 } }, T.Q.slice(k + 1).map((o) => o.id).find((id) => map.getLayer(id)) || ABAIXO);
    } else vis(q.id, usa);
  });
}
/** Chama vai() quando a imagem i estiver inteira na tela (ou depois de 9 s, para não travar numa que falhou). */
function espia(i, vai) {
  const T = F.T, t0 = performance.now(), carga = $('#evo-carga');
  clearTimeout(T.t);
  prepara(i);
  let seguidas = 0;
  const ve = () => {
    if (F.T !== T) return;
    const pronta = map.isSourceLoaded(T.Q[i].id);
    seguidas = pronta ? seguidas + 1 : 0;
    const L = T.Q.slice(i, i + 1 + ADIANTE), n = L.filter((q) => map.getSource(q.id) && map.isSourceLoaded(q.id)).length, ja = performance.now() - t0;
    if (seguidas > 2 || ja > 9000) { carga.hidden = true; vai(); return; }
    if (ja > 350) { carga.hidden = false; $('i', carga).style.setProperty('--w', (n + 0.3) / L.length); $('span', carga).textContent = `Baixando a imagem de ${T.Q[i].txt}`; }
    T.t = setTimeout(ve, 60);
  };
  ve();
}
function mostra(i) {
  const T = F.T;
  if (!T?.Q.length) return;
  T.i = i;
  const q = T.Q[i], de = i ? T.Q[i - 1].a + 1 : q.a, N = [];
  // troca sem piscar: a imagem de trás fica inteira até a da frente terminar de acender (ou de apagar, se for voltando)
  const antes = T.vista === i ? undefined : T.vista, usa = [i, base(i)], sai = [antes, base(antes)].filter((k) => k !== undefined && !usa.includes(k));
  T.vista = i; T.sai = sai;
  clearTimeout(T.limpa);
  prepara(i);
  const o = (k, v, ms) => {
    const id = T.Q[k]?.id;
    if (!id || !map.getLayer(id)) return;
    map.setPaintProperty(id, 'raster-opacity-transition', { duration: ms });
    map.setPaintProperty(id, 'raster-opacity', v);
  };
  T.Q.forEach((_, k) => { if (!usa.includes(k) && !sai.includes(k)) o(k, 0, 0); });
  usa.forEach((k) => o(k, 1, antes > i ? 0 : MUDA));
  if (antes > i) sai.forEach((k) => o(k, 0, MUDA));
  T.limpa = setTimeout(() => { if (F.T !== T) return; sai.forEach((k) => o(k, 0, 0)); T.sai = []; prepara(i); }, MUDA + 120);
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
  if (T.amplo) { map.setFilter('evo-g', ['<=', ['get', 'a'], q.a]); const nv = ['>=', ['get', 'a'], Math.max(de, 2019)]; map.setPaintProperty('evo-g', 'circle-color', ['case', nv, '#ffffff', '#ffb84d']); map.setPaintProperty('evo-g', 'circle-opacity', ['case', nv, 1, 0.45]); }
  else map.getSource('evo-g').setData({ type: 'FeatureCollection', features: ate.map((o) => ({ type: 'Feature', properties: { novo: novo(o) }, geometry: quadrado(o.x, o.y, o.v) })) });
  if (q.a < 2018) N.push('O mapeamento de garimpo começa em 2018.');
  else if (ate.length) N.push(`${ha(soma(ate))} de garimpo mapeado ${T.onde}${nv ? `, ${ha(nv)} surgidos ${de < q.a ? `de ${Math.max(de, 2019)} a ${q.a}` : `em ${q.a}`}, ${T.amplo ? 'em branco' : 'no contorno branco'}` : ''}.`);
  else N.push(`Nenhum garimpo mapeado ${T.onde} até ${q.a}.`);
  const m = q.c || (q.hoje ? F.T.agora : null);
  N.push(q.c || q.hoje ? (m?.date ? m.aprox ? `Publicada em ${mesAno(m.date)}. A Esri não informa o dia desta foto.` : `Foto de ${dia(m.date)}${quem(m) ? `, ${quem(m)}` : ''}.` : 'Foto mais recente da Esri.') : q.extra ? `Mosaico de ${q.a} do Sentinel-2, menos nítido: a Esri não tem foto deste ano aqui.` : 'Mosaico anual do Sentinel-2, sem nuvem.');
  if (q.hoje && !T.wb) N.push('Não há fotos nítidas antigas deste ponto.');
  if (T.fora.length && !i) N.push(`${lista(T.fora)} ${T.fora.length > 1 ? 'ficaram' : 'ficou'} de fora: imagem ruim aqui.`);
  $('#evo-nota').textContent = N.join(' ');
}
function roda() {
  const T = F.T;
  if (!T?.Q.length) return;
  const fim = () => T.i === T.Q.length - 1, ritmo = T.Q.length > 14 ? 900 : 1300;
  const passo = () => { const i = (T.i + 1) % T.Q.length; espia(i, () => { mostra(i); T.t = setTimeout(passo, fim() ? 3200 : ritmo); }); };
  clearTimeout(T.t); T.t = setTimeout(passo, fim() ? 400 : ritmo);
  T.roda = true;
  evo.classList.add('rodando'); $('[data-toca]', evo).setAttribute('aria-label', 'Pausar');
}
const vaiPara = (i) => { pausa(); espia(i, () => mostra(i)); };
function pausa() { const T = F.T; if (!T) return; clearTimeout(T.t); T.roda = false; $('#evo-carga')?.setAttribute('hidden', ''); evo.classList.remove('rodando'); $('[data-toca]', evo)?.setAttribute('aria-label', 'Reproduzir'); }
function fechaEvolucao() {
  const T = F.T;
  if (!T) return;
  pausa(); clearTimeout(T.limpa); F.T = null;
  if (map.getLayer('evo-g')) { map.removeLayer('evo-g'); map.removeSource('evo-g'); }
  for (const q of T.Q) if (map.getLayer(q.id)) { map.removeLayer(q.id); map.removeSource(q.id); }
  for (const [id, v] of T.vis) vis(id, v !== 'none');
  for (const p of S.pinos || []) p.getElement().style.display = '';
  document.body.classList.remove('evoluindo');
  evo.hidden = true; evo.innerHTML = '';
  forcaPistas(1); troca(); lugar();
}
