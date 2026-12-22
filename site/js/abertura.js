/* A abertura: uma viagem de câmera só, guiada pela rolagem. O mapa fica fixo atrás; cada trecho de texto passa por cima
 * e diz onde a câmera está, que ano a imagem mostra e o que desenhar por cima. Tudo volta se a pessoa rolar para cima. */
import { $, $$, int, clamp, mix, faixa, suave, calmo, estreito, rola, pct, ponto, FC } from './util.js';
import { D, garimpo, pistas, radar, soma, naCaixa, proibidas, carregaContornos, rumo } from './dados.js';
import { map, E, AMZ, TINTA, MESA, cobre, enquadra, mercX, mercY, deMercY, dados, vis, radarNoMapa, alturaRadar, desenhaGarimpo, eixo } from './mapa.js';

const tela = $('#desenho'), g = tela.getContext('2d');
let Q = null, chaves = [], ativa = false, raf = 0, y = 0, trecho = '', fila = null;
const camadas = {};                       // lugar -> [{ ano, id }]
const st = { anoBacia: 0, radar: -1 };

export async function abre() {
  ativa = true;
  document.body.dataset.vista = 'abertura';
  map.setPaintProperty('f-sat', 'raster-opacity', 0); vis('f-sat', false);
  for (const id of ['curvas-area', 'curvas-linha', 'quadros', 'quadros-linha', 'ar-casa', 'ar-traco', 'ar-some', 'ar-pt', 'anm-area', 'anm-lavra', 'anm-pedido', 'areas-area']) vis(id, false);
  medidas();
  y = scrollY;
  poe(camera(y));
  addEventListener('resize', medidas);
  if (y < innerHeight * 0.5 && !calmo) varredura(); else document.body.classList.add('revelado');
  Q ||= await fetch('img/quadros/quadros.json').then((r) => r.json()).catch(() => null);
  if (Q) for (const nome of Object.keys(Q)) criaQuadros(nome);
  medidas();
  raf = requestAnimationFrame(laco);
  await Promise.all([garimpo(), pistas()]);
  if (!ativa) return;
  textos();
  desenhaGarimpo(D.garimpo.it, false);
  map.setPaintProperty('pontos', 'circle-opacity-transition', { duration: 0 });
  montaFila();
  carregaContornos().then(() => { if (ativa) map.getSource('d-areas').setData(D.areas); });
  radar().then(() => { textoRadar(); if (ativa) { radarNoMapa(D.radar, 1, 25); alturaRadar(0); } });
}
export function fecha() {
  ativa = false;
  cancelAnimationFrame(raf);
  removeEventListener('resize', medidas);
  for (const L of Object.values(camadas)) for (const c of L) vis(c.id, false);
  g.clearRect(0, 0, tela.width, tela.height);
  map.setPaintProperty('f-cor', 'raster-opacity', 1);
  map.setPaintProperty('estados-linha', 'line-opacity', 0.35);
  map.setPaintProperty('brasil-linha', 'line-opacity', 0.5);
  map.setPaintProperty('brasil-papel', 'fill-opacity', 1);
  for (const id of ['curvas-area', 'curvas-linha', 'quadros', 'quadros-linha', 'ar-casa', 'ar-traco', 'ar-some', 'ar-pt', 'anm-area', 'anm-lavra', 'anm-pedido', 'areas-area', 'areas-linha', 'pontos']) vis(id, true);
  map.setFilter('pontos', null);
  st.anoBacia = 0;
  radarNoMapa(null); alturaRadar(1);
  document.body.classList.add('revelado');
}

// ------------------------------------------------------------------ a varredura da órbita
/* O Sentinel-2 desce de polo a polo numa faixa de 290 km de largura, inclinada, e volta deslocado a cada órbita.
 * A primeira imagem do site aparece do mesmo jeito: faixa por faixa, de cima para baixo. */
function varredura() {
  const W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio, 1.5);
  tela.width = W * dpr; tela.height = H * dpr;
  const km = (d) => d / (40075 / (512 * 2 ** map.getZoom()));      // km -> px na tela
  const larg = km(290), incl = Math.tan((9 * Math.PI) / 180);
  const n = Math.ceil((W + H * incl) / larg) + 1;
  const ordem = [...Array(n).keys()].sort((a, b) => ((a * 3) % n) - ((b * 3) % n));   // as órbitas não caem em ordem
  const t0 = performance.now(), cada = 1050, passo = Math.min(170, 1300 / n);
  const pinta = (t) => {
    const T = t - t0;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, W, H);
    g.fillStyle = MESA; g.fillRect(0, 0, W, H);
    let fim = true;
    ordem.forEach((k, i) => {
      const p = clamp((T - 250 - i * passo) / cada);
      if (p < 1) fim = false;
      if (p <= 0) return;
      const topo = W - (k * larg) + H * incl, h = H * (1 - (1 - p) ** 2.2);
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.moveTo(topo - larg - 0.6, 0); g.lineTo(topo + 0.6, 0); g.lineTo(topo + 0.6 - h * incl, h); g.lineTo(topo - larg - 0.6 - h * incl, h);
      g.fill();
      if (p < 1) {
        g.globalCompositeOperation = 'source-over';
        g.strokeStyle = TINTA; g.globalAlpha = 0.5 * (1 - p); g.lineWidth = 1;
        g.beginPath(); g.moveTo(topo - larg - h * incl, h); g.lineTo(topo - h * incl, h); g.stroke();
        g.globalAlpha = 1;
      }
    });
    if (!fim && ativa && scrollY < innerHeight) { requestAnimationFrame(pinta); return; }
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
    st.varrendo = false;
  };
  st.varrendo = true;
  requestAnimationFrame(pinta);
  document.body.classList.add('revelado');
}

// ------------------------------------------------------------------ câmera
function medidas() {
  const W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio, 1.5);
  if (!st.varrendo) { tela.width = W * dpr; tela.height = H * dpr; }
  const cel = estreito();
  const amz = enquadra(AMZ, cel ? { top: 118, bottom: H * 0.42, left: 14, right: 14 } : { top: 70, bottom: 40, left: W * 0.385, right: 8 });
  const chao = (nome, sobra) => (Q?.[nome] ? cobre(Q[nome].lim, sobra) : amz);
  const reg = cel ? { center: [-57, -11.8], zoom: amz.zoom + 0.55, pitch: 48, bearing: -10 } : { center: [-68, -7], zoom: amz.zoom + 0.26, pitch: 54, bearing: -8 };
  const cam = {
    's-abre': [amz, amz],
    's-mundu': [chao('munduruku', 0.86), chao('munduruku', 0.8)],
    's-bacia': [amz, { ...amz, zoom: amz.zoom + 0.06 }],
    's-sarare': [chao('sarare', 0.86), chao('sarare', 0.8)],
    's-pista': [chao('pista', 0.9), chao('pista', 0.62)],
    's-fila': [amz, amz],
    's-radar': [reg, { ...reg, bearing: 8, zoom: reg.zoom + 0.1 }],
    's-fim': [amz, amz],
  };
  chaves = [];
  for (const s of $$('#abertura > section')) {
    const a = s.offsetTop, b = Math.max(a, a + s.offsetHeight - H), c = cam[s.id];
    chaves.push({ y: a, c: c[0], id: s.id, a, b }, { y: b, c: c[1], id: s.id, a, b });
  }
  fila = null; montaFila();
}
/* Voo suave de van Wijk e Nuij: sobe, anda e desce, em vez de atravessar tudo no chão. */
function voo(A, B, t) {
  if (t <= 0) return A;
  if (t >= 1) return B;
  const rho = 1.25, W = innerWidth / 512, w0 = W / 2 ** A.zoom, w1 = W / 2 ** B.zoom;
  const ax = mercX(A.center[0]), ay = mercY(A.center[1]), dx = mercX(B.center[0]) - ax, dy = mercY(B.center[1]) - ay, d2 = dx * dx + dy * dy;
  let x, yy, w;
  if (d2 < 1e-12) { const S = Math.log(w1 / w0); w = w0 * Math.exp(S * t); x = ax + t * dx; yy = ay + t * dy; } else {
    const d1 = Math.sqrt(d2), r2 = rho * rho;
    const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * d2) / (2 * w0 * r2 * d1), b1 = (w1 * w1 - w0 * w0 - r2 * r2 * d2) / (2 * w1 * r2 * d1);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1), S = (r1 - r0) / rho, s = t * S;
    const u = (w0 / (r2 * d1)) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0));
    x = ax + u * dx; yy = ay + u * dy; w = (w0 * Math.cosh(r0)) / Math.cosh(rho * s + r0);
  }
  return { center: [x * 360 - 180, deMercY(yy)], zoom: Math.log2(W / w), pitch: mix(A.pitch, B.pitch, t), bearing: mix(A.bearing, B.bearing, t) };
}
function camera(v) {
  let i = chaves.findIndex((k) => k.y > v);
  if (i < 0) i = chaves.length;
  const A = chaves[Math.max(0, i - 1)], B = chaves[Math.min(chaves.length - 1, i)];
  if (!A) return null;
  const t = B.y > A.y ? clamp((v - A.y) / (B.y - A.y)) : 1;
  return voo(A.c, B.c, A.id === B.id ? t : suave(t));
}
const poe = (c) => c && map.jumpTo({ center: c.center, zoom: c.zoom, pitch: c.pitch, bearing: c.bearing });
/** Progresso de um trecho: < 0 antes, 0 a 1 dentro, > 1 depois (medido em telas de rolagem fora dele). */
function prog(id, v) {
  const k = chaves.find((c) => c.id === id);
  if (!k) return -9;
  return v < k.a ? (v - k.a) / innerHeight : v > k.b ? 1 + (v - k.b) / innerHeight : (v - k.a) / Math.max(1, k.b - k.a);
}

// ------------------------------------------------------------------ quadros de 10 m, um por ano
function criaQuadros(nome) {
  if (camadas[nome]) { for (const c of camadas[nome]) vis(c.id, true); return; }
  const [x0, y0, x1, y1] = Q[nome].lim;
  camadas[nome] = Q[nome].anos.map(({ ano, data }) => ({ ano, data, id: `q-${nome}-${ano}`, url: `img/quadros/${nome}-${ano}.webp`, cantos: [[x0, y1], [x1, y1], [x1, y0], [x0, y0]] }));
}
function acende(nome) {               // só baixa as imagens de um lugar quando a pessoa chega perto dele
  for (const c of camadas[nome] || []) {
    if (map.getSource(c.id)) continue;
    map.addSource(c.id, { type: 'image', url: c.url, coordinates: c.cantos });
    map.addLayer({ id: c.id, type: 'raster', source: c.id, paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 0 }, 'raster-fade-duration': 0 } }, 'f-sat');
  }
}
function mostraAno(nome, ano, forca) {
  for (const c of camadas[nome] || []) {
    if (!map.getSource(c.id)) continue;
    // cada quadro entra por cima do anterior; os de baixo só apagam quando já estão cobertos
    let o = clamp((ano - (c.ano - 0.62)) / 0.24);
    if (ano > c.ano + 1.2) o = 0;
    o = Math.round(o * forca * 100) / 100;
    if (c.o !== o) { c.o = o; map.setPaintProperty(c.id, 'raster-opacity', o); }
  }
}

// ------------------------------------------------------------------ o laço
const hud = { caixa: $('#visor'), ano: $('#visor-ano'), n: $('#visor-n'), txt: $('#visor-txt'), tira: $('#visor-tira') };
function laco(t = 0) {
  if (!ativa) return;
  raf = requestAnimationFrame(laco);
  // pelo relógio, não por quadro: num aparelho lento a câmera chega junto do mesmo jeito
  const dt = Math.min(0.25, (t - (laco.t || t)) / 1000), alvo = scrollY;
  laco.t = t;
  const d = alvo - y;
  if (Math.abs(d) < 0.4 && laco.parado) return;
  y = calmo || Math.abs(d) < 0.4 ? alvo : y + d * (1 - Math.exp(-dt * 9));
  laco.parado = y === alvo;
  quadro();
}
function quadro() {
  const c = camera(y);
  poe(c);
  const P = Object.fromEntries(chaves.map((k) => [k.id, prog(k.id, y)]));
  const id = Object.keys(P).find((k) => P[k] < 1.5) || 's-fim';
  if (id !== trecho) { trecho = id; document.body.dataset.trecho = id; }
  document.body.dataset.tom = ['s-mundu', 's-sarare', 's-pista'].includes(id) ? 'foto' : 'mesa';

  for (const [nome, sec] of [['munduruku', 's-mundu'], ['sarare', 's-sarare'], ['pista', 's-pista']]) {
    const p = P[sec];
    if (p > -1.6 && p < 1.9) acende(nome);
    const z = Q?.[nome] ? cobre(Q[nome].lim, 0.86).zoom : 12;
    const L = camadas[nome];
    if (L) mostraAno(nome, mix(L[0].ano, L[L.length - 1].ano, faixa(p, 0.16, 0.86)), p > -1 && p < 2 ? faixa(c.zoom, z - 2.4, z - 1.2) : 0);
  }
  visor(P);
  bacia(P, c);
  // a chapa sai da mesa de luz para as pistas se alinharem
  const some = suave(faixa(P['s-fila'], 0.1, 0.32)) * (1 - suave(faixa(P['s-fila'], 1.05, 1.5)));
  map.setPaintProperty('f-cor', 'raster-opacity', 1 - some);
  const br = estreito() ? 0 : 1 - some;         // no celular o texto fica em cima do resto do Brasil
  map.setPaintProperty('estados-linha', 'line-opacity', 0.35 * br);
  map.setPaintProperty('brasil-linha', 'line-opacity', 0.5 * br);
  map.setPaintProperty('brasil-papel', 'fill-opacity', br);
  map.setPaintProperty('areas-linha', 'line-opacity', c.zoom > 7 ? 0.75 : 0.5 * (1 - some));
  const r = suave(faixa(P['s-radar'], -0.25, 0.3)) * (1 - suave(faixa(P['s-radar'], 1.1, 1.6)));
  if (r !== st.radar) { st.radar = r; alturaRadar(r * 1.6); vis('radar', r > 0); }
  if (!st.varrendo) desenha(P, c);
}

/** O visor: ano da imagem, número daquele quadro e a tira com um risco por ano. */
function visor(P) {
  const dentro = (k, a = -0.02, b = 1.12) => P[k] > a && P[k] < b;
  let modo = '';
  if (dentro('s-mundu')) modo = 'munduruku'; else if (dentro('s-sarare')) modo = 'sarare'; else if (dentro('s-pista')) modo = 'pista'; else if (dentro('s-bacia')) modo = 'bacia';
  hud.caixa.dataset.modo = modo;
  if (!modo) return;
  const sec = { munduruku: 's-mundu', sarare: 's-sarare', pista: 's-pista', bacia: 's-bacia' }[modo];
  const y0 = modo === 'bacia' ? 2018 : 2017, y1 = 2026;
  const ano = Math.round(mix(y0, y1, faixa(P[sec], modo === 'bacia' ? 0.08 : 0.16, 0.86)));
  if (hud.modo === modo && hud.a === ano && hud.pronto === !!D.garimpo) return;
  hud.modo = modo; hud.a = ano; hud.pronto = !!D.garimpo;
  hud.ano.textContent = ano;
  hud.tira.innerHTML = Array.from({ length: y1 - y0 + 1 }, (_, i) => `<i${y0 + i <= ano ? ' class="on"' : ''}></i>`).join('');
  if (!D.garimpo) { hud.n.textContent = ''; hud.txt.textContent = ''; return; }
  if (modo === 'pista') {
    const r = pistaDoTrecho(), v = r?.sr[ano - D.ar.y0];
    rola(hud.n, v && v !== '-' ? +v * 10 : 0, (n) => `${Math.round(n)}%`, 300);
    hud.txt.textContent = v === '-' ? 'da pista: sem imagem boa' : 'da pista limpa';
    return;
  }
  const L = modo === 'bacia' ? D.garimpo.it : (hud[`L${modo}`] ||= naCaixa(Q[modo].lim));
  if (ano < 2018) rola(hud.n, 0, () => '', 1); else rola(hud.n, soma(L.filter((o) => o.a <= ano)), (n) => int(n), 420);
  hud.txt.textContent = modo === 'bacia' ? 'hectares de garimpo mapeado' : ano < 2018 ? 'o mapeamento começa em 2018' : 'hectares de garimpo neste quadro';
}
function bacia(P, c) {
  if (!D.garimpo) return;
  const p = P['s-bacia'];
  const ve = Math.max(faixa(p, -0.55, -0.1) * (1 - faixa(p, 1.3, 1.8)), faixa(P['s-fim'], -0.6, -0.1));
  const liga = ve > 0 && c.zoom < 8;
  if (liga !== st.liga) { st.liga = liga; vis('pontos', liga); }
  if (!liga) return;
  map.setPaintProperty('pontos', 'circle-opacity', ve * 0.92);
  const ano = P['s-fim'] > -0.7 ? 2026 : Math.round(mix(2018, 2026, faixa(p, 0.08, 0.86)));
  if (ano !== st.anoBacia) { st.anoBacia = ano; map.setFilter('pontos', ['<=', ['get', 'a'], ano]); }
}

// ------------------------------------------------------------------ desenho por cima do mapa
const CORST = { 1: '#c8145f', 2: '#7d4fd0', 3: '#7c8c82', 4: '#c8145f' };
const pistaDoTrecho = () => { const l = Q?.pista?.lim; return l && D.ar ? D.ar.L.filter((r) => r.x > l[0] && r.x < l[2] && r.y > l[1] && r.y < l[3])[0] : null; };

/** As pistas sem registro em fila, da maior para a menor, cada traço no comprimento real. */
function montaFila() {
  if (fila || !D.ar) return;
  const W = innerWidth, H = innerHeight, cel = estreito();
  const L = D.ar.L.filter((r) => !r.cat && r.prio < 3).sort((a, b) => b.m - a.m);
  const x0 = cel ? 18 : W * 0.4, x1 = W - (cel ? 18 : 48), chao = cel ? H * 0.52 : H * 0.86, alto = cel ? H * 0.36 : H * 0.62;
  const max = L[0].m, passo = (x1 - x0) / L.length;
  fila = { L: L.map((r, i) => ({ r, x: x0 + (i + 0.5) * passo, h: (r.m / max) * alto, ang: ((rumo(r) - 90) * Math.PI) / 180, ord: (i * 37) % 100 / 100 })), x0, x1, chao, alto, max, passo };
}
function desenha(P, c) {
  const W = innerWidth, H = innerHeight, dpr = tela.width / W, p = P['s-fila'], q = P['s-pista'];
  const usa = (p > -0.75 && p < 1.75) || (q > -0.2 && q < 1.2);
  if (!usa) { if (st.sujo) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, tela.width, tela.height); st.sujo = false; } return; }
  st.sujo = true;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  if (q > -0.2 && q < 1.2) cota(1 - Math.max(faixa(q, 1, 1.2), 1 - faixa(q, -0.2, 0)));
  if (!fila || p <= -0.75 || p >= 1.75) return;
  const chega = suave(faixa(p, -0.7, -0.2)), volta = faixa(p, 1.05, 1.5), vai = faixa(p, 0.12, 0.62) * (1 - volta);
  g.lineCap = 'butt';
  for (const f of fila.L) {
    const m = suave(clamp(vai * 1.7 - f.ord * 0.7)), pt = map.project([f.r.x, f.r.y]);
    const comp = mix(7, f.h, m), a = f.ang + ((((-Math.PI / 2 - f.ang) % Math.PI) - Math.PI) % Math.PI) * m;
    const cx = mix(pt.x, f.x, m), cy = mix(pt.y, fila.chao - f.h / 2, m), dx = (Math.cos(a) * comp) / 2, dy = (Math.sin(a) * comp) / 2;
    g.globalAlpha = chega * (1 - faixa(p, 1.45, 1.75));
    g.strokeStyle = m < 0.35 ? '#ff4f9a' : CORST[f.r.st];
    g.lineWidth = mix(2, Math.max(0.8, fila.passo * 0.62), m);
    g.beginPath(); g.moveTo(cx - dx, cy - dy); g.lineTo(cx + dx, cy + dy); g.stroke();
  }
  // régua de comprimento
  const v = faixa(vai, 0.75, 1);
  if (v > 0) {
    g.globalAlpha = v; g.fillStyle = TINTA; g.strokeStyle = 'rgba(14,33,24,.28)'; g.lineWidth = 1; g.font = '500 13px Anybody, sans-serif'; g.textAlign = 'right';
    for (const mts of [500, 1000, 1500, 2000]) {
      if (mts > fila.max) continue;
      const yy = fila.chao - (mts / fila.max) * fila.alto;
      g.beginPath(); g.moveTo(fila.x0 + (fila.x1 - fila.x0) * 0.2, yy); g.lineTo(fila.x1, yy); g.stroke();
      g.fillText(mts === 500 ? '500 m' : `${int(mts)} m`, fila.x1, yy - 6);
    }
  }
  g.globalAlpha = 1;
}
/** Cota de desenho técnico ao lado da pista: o comprimento medido. */
function cota(o) {
  const r = pistaDoTrecho();
  if (!r || o <= 0) return;
  const [a, b] = eixo(r).map((q) => map.project(q)), L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L < 40) return;
  const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L, s = ny > 0 ? 1 : -1, d = 26 * s;
  const A = { x: a.x + nx * d, y: a.y + ny * d }, B = { x: b.x + nx * d, y: b.y + ny * d };
  g.globalAlpha = o; g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(A.x, A.y); g.lineTo(B.x, B.y);
  for (const [k, K] of [[a, A], [b, B]]) { g.moveTo(k.x + nx * 8 * s, k.y + ny * 8 * s); g.lineTo(K.x + nx * 7 * s, K.y + ny * 7 * s); }
  g.stroke();
  g.save();
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2);
  let ang = Math.atan2(B.y - A.y, B.x - A.x);
  if (Math.abs(ang) > Math.PI / 2) ang += Math.PI;
  g.rotate(ang);
  g.font = '600 17px Anybody, sans-serif'; g.textAlign = 'center'; g.fillText(`${int(r.m)} m`, 0, 24);
  g.restore(); g.globalAlpha = 1;
}

// ------------------------------------------------------------------ números do texto, sempre dos dados
function textos() {
  const G = D.garimpo.it, tot = soma(G), sem = soma(G.filter((o) => o.c === 'sem')), pr = soma(G.filter((o) => o.pr === 1 || o.pr === 2));
  const T = proibidas(), ti = (n) => T.find((t) => t.n.includes(n))?.anos || {};
  const A = fila?.L.map((f) => f.r) || D.ar.L.filter((r) => !r.cat && r.prio < 3), por = (s) => A.filter((r) => r.st === s).length;
  const m = ti('Munduruku'), s = ti('Sararé');
  const poeT = { tot: int(tot), sem: D.legal?.ok ? pct(sem, tot) : null, proib: int(pr), 'mu-20': int(m[2020] || 0), 'mu-24': int(m[2024] || 0), 'sa-20': int(s[2020] || 0), 'sa-24': int(s[2024] || 0),
    'p-tot': int(A.length), 'p-uso': int(por(1) + por(4)), 'p-reab': int(por(4)), 'p-ab': int(por(3)), 'p-perde': int(por(2)), 'p-fora': int(D.ar.L.filter((r) => !r.cat && r.prio === 3).length), 'p-perto': int(A.filter((r) => r.km != null && r.km <= 20).length) };
  for (const el of $$('[data-n]')) if (poeT[el.dataset.n] != null) el.textContent = poeT[el.dataset.n];
}
function textoRadar() {
  const R = D.radar, v = R?.model?.garimpo?.validacao;
  if (!R) return;
  for (const el of $$('[data-r="ano"]')) el.textContent = R.previsao_ano;
  if (v?.area_top10 != null) { $('#radar-teste').innerHTML = `No teste com ${v.ano}, feito sem mostrar ${v.ano} a ele, <b>${Math.round(v.area_top10 * 100)}%</b> do garimpo novo caiu nos 10% de áreas que ele marcou como mais arriscadas.`; }
}
