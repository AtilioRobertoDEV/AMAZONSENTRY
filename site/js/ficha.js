/* A ficha: tudo o que se sabe do lugar clicado, numa folha à direita. Substitui os balões do mapa. */
import { $, $$, int, num, ha, km, esc, cap, clamp, lista, diaDe, copia, MESES } from './util.js';
import { D, emVolta, naCaixa, soma, porAno, nomeArea, nomePeriodo, processosEm, areaEm, rumo, alvoDeBomba, ufDe, json } from './dados.js';
import { map, alvo } from './mapa.js';
import { S, voa, voaCaixa } from './painel.js';
import * as fotos from './fotos.js';
import { ym, desde } from './fisc.js';

const HOJE = new Date().getUTCFullYear();
const el = $('#ficha');
let onde = null, voltaFoco = null;

export function fecha() {
  if (el.hidden) return;
  el.hidden = true; onde = null;
  document.body.classList.remove('com-ficha');
  alvo(null);
  if (voltaFoco?.isConnected) voltaFoco.focus({ preventScroll: true });
}
function abre(html, x, y) {
  if (el.hidden) voltaFoco = document.activeElement;
  onde = [x, y];
  el.innerHTML = `<div class="folha"><button class="fecha" data-fecha aria-label="Fechar a ficha"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16"/></svg></button><div class="rolo">${html}</div></div>`;
  el.hidden = false;
  document.body.classList.add('com-ficha');
  const f = $('.folha', el);
  f.classList.remove('nova'); void f.offsetWidth; f.classList.add('nova');
}
el.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if ('fecha' in b.dataset) fecha();
  if (b.dataset.copia) { copia(b.dataset.copia); const t = b.textContent; b.textContent = 'Copiado'; setTimeout(() => { b.textContent = t; }, 1500); }
  if ('evolui' in b.dataset) { const [x, y] = b.dataset.evolui ? b.dataset.evolui.split(',').map(Number) : onde; fotos.evolucao(x, y, b.dataset.tipo); }
  if (b.dataset.vai) { const [x, y, z] = b.dataset.vai.split(',').map(Number); voa(x, y, z); }
  if (b.dataset.pista) pista(D.ar.L[+b.dataset.pista], true);
  if (b.dataset.area) area(b.dataset.area);
});
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !el.hidden && !document.body.classList.contains('evoluindo') && !$('#fontes').open) fecha(); });

// ------------------------------------------------------------------ peças
const ll = (x, y) => `${y.toFixed(5)}, ${x.toFixed(5)}`;
const REPO = 'https://github.com/AtilioRobertoDEV/AMAZONSENTRY';
/* Abre uma issue já preenchida. O título e o corpo são lidos por pipeline: não mudar o formato. */
function avisa(tipo, x, y, nota, rotulo, pontas) {
  const corpo = `${nota}\n\nAberta pelo botão do mapa. Não mude o título.${pontas ? `\n\neixo: ${JSON.stringify(pontas)}` : ''}`;
  return `<a href="${REPO}/issues/new?title=${encodeURIComponent(`${tipo}: ${ll(x, y)}`)}&body=${encodeURIComponent(corpo)}" target="_blank" rel="noopener">${rotulo}</a>`;
}
const evolui = (tipo = '', xy = '') => `<button class="chave" data-evolui="${xy}" data-tipo="${tipo}">Ver a evolução por satélite</button>`;
function pe(x, y, extra = '') {
  const u = ufDe(x, y);
  return `<div class="lugar"><p>${u ? `${esc(u.nome)}. ` : ''}<span class="ll">${ll(x, y)}</span></p>
    <p><button data-copia="${ll(x, y)}">Copiar coordenada</button><a href="https://www.google.com/maps/@${y.toFixed(6)},${x.toFixed(6)},1500m/data=!3m1!1e3" target="_blank" rel="noopener">Abrir no Google Maps</a>${extra}</p></div>`;
}
/** Barras por ano. A de 2018 é tudo o que já existia: sai cortada quando passa das outras. */
function anos(m, atual) {
  const L = Array.from({ length: HOJE - 2017 }, (_, i) => 2018 + i), max = Math.max(...L.slice(1).map((a) => m[a] || 0), (m[2018] || 0) / 4, 0.1);
  return `<div class="anos" role="img" aria-label="Garimpo novo por ano: ${L.map((a) => `${a}, ${ha(m[a] || 0)}`).join('; ')}">${L.map((a) => { const v = m[a] || 0;
    return `<span class="${a === 2018 ? 'base' : ''}${a === atual ? ' on' : ''}" title="${a === 2018 ? `Já existiam em 2018: ${ha(v)}` : `${a}: ${ha(v)}`}"><b>${v ? (v >= 1000 ? `${num(Math.round(v / 100) / 10)} mil` : num(v >= 10 ? Math.round(v) : Math.round(v * 10) / 10)) : ''}</b><i style="--h:${clamp(v / max)}"${v > max ? ' class="corte"' : ''}></i><em>${String(a).slice(2)}</em></span>`; }).join('')}</div>
    <p class="fina">Hectares de garimpo que surgiram em cada ano. 2018 é o que já existia quando o mapeamento começou.</p>`;
}
const noPeriodo = (o) => (S.modo === 'recente' ? o.p === D.garimpo.ultimo : S.modo === 'tudo' || o.a === S.ano);
const nomeModo = () => (S.modo === 'recente' ? `no ${nomePeriodo(D.garimpo.ultimo)}` : S.modo === 'tudo' ? 'desde 2018' : `em ${S.ano}`);
const circulo = (x, y, kms) => { const h = kms / 111.32, w = h / Math.cos((y * Math.PI) / 180);
  return { type: 'Polygon', coordinates: [Array.from({ length: 65 }, (_, i) => [x + w * Math.cos((i * Math.PI) / 32), y + h * Math.sin((i * Math.PI) / 32)])] }; };

function autorizacao(L) {
  if (!D.legal?.ok || !L.length) return '';
  const sem = soma(L.filter((o) => o.c === 'sem')), com = soma(L.filter((o) => o.c === 'com')), nada = soma(L.filter((o) => o.t === 0)), ped = soma(L.filter((o) => o.t === 1));
  const m = new Map();
  for (const o of L) if (o.n) m.set(o.n, { v: (m.get(o.n)?.v || 0) + o.v, a: o.pr });
  const T = [...m].sort((a, b) => b[1].v - a[1].v).slice(0, 3);
  if (!sem && !com) return '';
  return `<div class="barra"><i style="flex:0"></i><i style="flex:${sem}"></i><i style="flex:${com}"></i></div><ul class="fatos">
    ${sem ? `<li><b>${ha(sem)}</b> sem lavra autorizada na ANM${nada && ped ? `: ${ha(nada)} sem processo nenhum e ${ha(ped)} só com pedido ou pesquisa` : ped ? ', só com pedido ou pesquisa' : nada ? ', sem processo nenhum' : ''}.</li>` : ''}
    ${com ? `<li><b>${ha(com)}</b> com lavra autorizada.</li>` : ''}
    ${T.map(([n, o]) => `<li>${ha(o.v)} dentro de <button class="fio" data-area="${esc(n)}">${esc(nomeArea(n))}</button>${o.a === 1 || o.a === 2 ? ', onde garimpo é proibido' : ''}.</li>`).join('')}</ul>`;
}
function processos(x, y) {
  const P = processosEm(x, y).slice(0, 3);
  return P.length ? `<h3>${P.length > 1 ? 'Processos' : 'Processo'} da ANM neste ponto</h3><ul class="anm">${P.map((p) => `<li class="${p.t === 2 ? 'lavra' : ''}"><b>${esc(p.f)}</b>${p.s ? `, ${esc(p.s.toLowerCase())}` : ''}<br>${esc(p.p)}, ${p.t === 2 ? 'com lavra autorizada' : 'ainda sem lavra autorizada'}</li>`).join('')}</ul>` : '';
}
function pistasPerto(x, y, kms) {
  const L = (D.ar?.L || []).map((r) => ({ r, d: Math.hypot((r.x - x) * Math.cos((y * Math.PI) / 180), r.y - y) * 111.32 })).filter((o) => o.d <= kms).sort((a, b) => a.d - b.d).slice(0, 4);
  return L.length ? `<h3>Pistas a até ${kms} km</h3><ul class="perto">${L.map(({ r, d }) => `<li><button data-pista="${r.i}" data-st="${r.st}"><b>${esc(r.nome || (r.cat ? 'Pista de uso público' : 'Pista sem registro'))}</b><span>${int(r.m)} m, a ${km(Math.max(d, 0.1))}</span></button></li>`).join('')}</ul>` : '';
}

// ------------------------------------------------------------------ garimpo
export function garimpoEm({ lng: x, lat: y }, z) {
  // de perto, um quilômetro em volta; de longe, o que cabe debaixo do dedo
  const kms = clamp((26 * 40075 * Math.cos((y * Math.PI) / 180)) / (512 * 2 ** z), 1, 60), R = kms < 10 ? Math.round(kms * 2) / 2 : Math.round(kms / 5) * 5;
  const filtra = (o) => (S.legal === 'todos' || o.c === S.legal) && Math.hypot((o.x - x) * Math.cos((y * Math.PI) / 180), o.y - y) * 111.32 <= R;
  const T = emVolta(x, y, R).filter(filtra), P = T.filter(noPeriodo);
  if (!T.length) return;
  const v = soma(P), t = soma(T), so = S.modo === 'tudo' || !v;
  abre(`<h2>${ha(so ? t : v)} de garimpo${S.modo === 'recente' && !so ? ' novo' : ''}</h2><p>${so ? 'Mapeados desde 2018' : `Surgiram ${nomeModo()}`}, a até ${km(R)} deste ponto.${S.modo === 'tudo' ? '' : v ? ` Somando desde 2018, são <b>${ha(t)}</b>.` : ` Nada novo ${nomeModo()}.`}</p>
    ${anos(porAno(T), S.modo === 'ano' ? S.ano : 0)}${autorizacao(T)}${processos(x, y)}${pistasPerto(x, y, 20)}${evolui()}${pe(x, y)}`, x, y);
  alvo(circulo(x, y, R));
}

// ------------------------------------------------------------------ terra protegida
export function area(nome) {
  const f = (D.areas?.features || []).filter((g) => g.properties.n === nome), T = D.garimpo.it.filter((o) => o.n === nome);
  const cx = f.reduce((b, g) => [Math.min(b[0], g.cx[0]), Math.min(b[1], g.cx[1]), Math.max(b[2], g.cx[2]), Math.max(b[3], g.cx[3])], [180, 90, -180, -90]);
  if (!f.length && !T.length) return;
  if (!f.length) for (const o of T) { cx[0] = Math.min(cx[0], o.x); cx[1] = Math.min(cx[1], o.y); cx[2] = Math.max(cx[2], o.x); cx[3] = Math.max(cx[3], o.y); }
  // o quadro de ~11 km com mais garimpo da terra: é onde a evolução mostra mais
  const q = new Map();
  for (const o of T) { const k = `${Math.floor(o.x * 10)},${Math.floor(o.y * 10)}`, c = q.get(k) || { v: 0, x: 0, y: 0 }; c.v += o.v; c.x += o.x * o.v; c.y += o.y * o.v; q.set(k, c); }
  const m = [...q.values()].sort((a, b) => b.v - a.v)[0], a = f[0]?.properties.a ?? T[0]?.pr, P = T.filter(noPeriodo);
  const curto = nomeArea(nome).replace(/^(Terra|Território) Indígena /, ''), L = (D.ar?.L || []).filter((r) => r.ti && r.ti === curto && r.st !== 3);
  const [x, y] = m ? [m.x / m.v, m.y / m.v] : [(cx[0] + cx[2]) / 2, (cx[1] + cx[3]) / 2];
  abre(`<h2>${esc(nomeArea(nome))}</h2><p>${a === 1 ? 'Terra indígena. Garimpo é proibido aqui.' : a === 2 ? 'Unidade de proteção integral. Garimpo é proibido aqui.' : 'Unidade de uso sustentável.'}</p>
    ${T.length ? `<p class="grande">${ha(soma(T))}<small>de garimpo desde 2018${S.modo !== 'tudo' ? `, ${ha(soma(P))} ${nomeModo()}` : ''}</small></p>${anos(porAno(T), S.modo === 'ano' ? S.ano : 0)}
    <p><button class="fio" data-vai="${x},${y},11.6">Ir ao trecho com mais garimpo</button></p>` : '<p>Nenhum garimpo mapeado.</p>'}
    ${L.length ? `<h3>Pistas abertas nesta terra</h3><ul class="perto">${L.sort((p, r) => (p.km ?? 999) - (r.km ?? 999)).slice(0, 6).map((r) => `<li><button data-pista="${r.i}" data-st="${r.st}"><b>${esc(r.nome || 'Pista sem registro')}</b><span>${int(r.m)} m${r.km != null ? `, garimpo a ${km(Math.max(r.km, 0.1))}` : ''}</span></button></li>`).join('')}</ul>${L.length > 6 ? `<p class="fina">E mais ${L.length - 6}.</p>` : ''}` : ''}
    ${evolui('', `${x},${y}`)}${pe(x, y)}`, x, y);
  if (f.length) alvo({ type: 'MultiPolygon', coordinates: f.flatMap((g) => (g.geometry.type === 'Polygon' ? [g.geometry.coordinates] : g.geometry.coordinates)) });
  voaCaixa(cx);
}
export function terreno({ lng: x, lat: y }) {
  const a = areaEm(x, y), P = processosEm(x, y);
  if (P.length) {
    abre(`<h2>${P[0].t === 2 ? 'Área com lavra autorizada' : 'Área com processo na ANM'}</h2>${a ? `<p>Fica dentro de <button class="fio" data-area="${esc(a.properties.n)}">${esc(nomeArea(a.properties.n))}</button>, onde garimpo é proibido.</p>` : ''}${processos(x, y)}${pistasPerto(x, y, 20)}${evolui()}${pe(x, y)}`, x, y);
    alvo(null);
  } else if (a) area(a.properties.n);
}

// ------------------------------------------------------------------ pistas
const FONTES = [[1, 'OpenStreetMap'], [2, 'OurAirports'], [4, 'MapBiomas'], [8, 'a IA do site, que achou sozinha e ninguém conferiu a olho ainda'], [16, 'alguém que usa o site'], [32, 'nossa busca em volta dos garimpos, conferida a olho']];

/** A pista vista de cima, em escala e no rumo real, sobre a cor da mata. */
function desenho(r) {
  const W = 336, H = 196, g = rumo(r), t = (g * Math.PI) / 180, m = Math.max(r.m, 200);
  const esc1 = Math.min((W - 90) / (Math.abs(Math.sin(t)) * m + 1), (H - 64) / (Math.abs(Math.cos(t)) * m + 1), 0.24), L = m * esc1, larg = Math.max(22 * esc1, 4), cx = W / 2, cy = H / 2 - 4;
  const passo = [100, 200, 500].find((p) => p * esc1 > 34) || 1000;
  // arbustos fixos, sorteados pela posição da pista: a mesma pista sempre sai igual
  let s = Math.abs(Math.round(r.x * 1e5 + r.y * 1e4)) || 7;
  const al = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const mato = Array.from({ length: 260 }, () => { const x = al() * W, y = al() * H, dx = x - cx, dy = y - cy, u = Math.abs(dx * Math.cos(t) + dy * Math.sin(t)), v = Math.abs(dx * Math.sin(t) - dy * Math.cos(t));
    return u < larg * 1.2 + 4 && v < L / 2 + 6 ? '' : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(1.5 + al() * 5).toFixed(1)}" opacity="${(0.1 + al() * 0.3).toFixed(2)}"/>`; }).join('');
  return `<svg class="planta" data-st="${r.st}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Pista de ${int(r.m)} metros, rumo ${g} graus"><g class="copas">${mato}</g>
    <g transform="translate(${cx} ${cy}) rotate(${g})"><rect class="chao" x="${-larg / 2}" y="${-L / 2}" width="${larg}" height="${L}" style="--l:${L}"/>
    <g class="cota"><path d="M${larg / 2 + 12} ${-L / 2}v${L}M${larg / 2 + 7} ${-L / 2}h10M${larg / 2 + 7} ${L / 2}h10"/></g></g>
    <g class="norte" transform="translate(${W - 22} 24)"><path d="M0 12V-10M-4 -5L0 -11L4 -5"/><text y="24">N</text></g>
    <g class="regua" transform="translate(14 ${H - 14})"><path d="M0 -4V0H${passo * esc1}V-4"/><text x="${passo * esc1 + 6}" y="1">${int(passo)} m</text></g></svg>`;
}
function fatias(r) {
  const y0 = D.ar.y0;
  return `<div class="fatias" role="img" aria-label="Quanto da pista estava limpa em cada ano">${[...r.sr].map((c, i) => { const a = y0 + i;
    return `<span title="${c === '-' ? `${a}: imagem ruim, ano ignorado` : `${a}: ${+c * 10}% da pista limpa`}"${c === '-' ? ' class="ruim"' : ''}><i style="--h:${c === '-' ? 0 : (+c / 9).toFixed(2)};--d:${i * 45}ms"></i><em>${String(a).slice(2)}</em></span>`; }).join('')}</div>
    <p class="fina">Claro é chão limpo, vermelho é mato em cima da pista. Medido no Sentinel-2${r.sr.includes('-') ? '; ano riscado teve imagem ruim' : ''}.</p>`;
}
function nascimento(r) {
  const { b0, b1 } = r;
  if (b1 == null) return 'Data de abertura incerta.';
  if (b1 <= 2000) return 'Já estava aberta em 2000.';
  if (b0 === b1) return `Aberta por volta de <b>${b1}</b>, pela perda de floresta no traço.`;
  if (b0 == null) return `Já estava aberta na primeira imagem boa, de <b>${b1}</b>.`;
  const f = [];
  for (let a = b0 + 1; a < b1; a++) f.push(a);
  return `Surgiu entre <b>${b0}</b> e <b>${b1}</b>${f.length ? `, com ${lista(f)} sem imagem boa` : ''}.`;
}
export function pista(r, vai = false) {
  if (!r) return;
  const estado = { 1: `Em uso. Estava limpa em ${r.visto}.`, 4: `Reaberta. Voltou a ficar limpa em ${r.visto}.`, 2: `Perdendo uso. O mato estava entrando em ${r.visto}.`, 3: `Abandonada${r.fechou ? ` desde ${r.fechou}` : ''}. A mata tomou a pista.` }[r.st];
  const cat = ['Não achamos registro dela na ANAC. Isso levanta suspeita, mas não prova que seja ilegal.', 'Pista de aldeia ou missão, de uso comunitário. Não está na lista da ANAC.', 'Pista pública de cidade ou vila. Não está na lista da ANAC.'][r.cat];
  abre(`<h2>${esc(r.nome || ['Pista sem registro', 'Pista de aldeia', 'Pista de cidade ou vila'][r.cat])}</h2>${desenho(r)}
    <p class="grande">${int(r.m)} m<small>rumo ${String(rumo(r)).padStart(3, '0')}°</small></p><p class="estado" data-st="${r.st}">${estado}</p>${fatias(r)}
    <ul class="fatos"><li>${nascimento(r)}</li>${r.ti ? `<li>Dentro da Terra Indígena <b>${esc(r.ti)}</b>.</li>` : ''}
    ${r.km != null ? `<li>${r.km < 1 ? 'Colada a um garimpo.' : `Garimpo mais perto a <b>${km(r.km)}</b>.`}</li>` : ''}
    ${r.prio === 3 ? '<li>Fora da floresta e longe de garimpo. Muitas assim servem a fazendas.</li>' : ''}
    ${r.cod ? `<li>Tem o código <b>${esc(r.cod)}</b> no OpenStreetMap ou no OurAirports, mas não está no cadastro atual da ANAC.</li>` : ''}
    <li>${cat}</li><li id="f-bomba" hidden></li></ul>
    <p class="fina">Indicada por ${esc(lista(FONTES.filter(([b]) => r.src & b).map(([, n]) => n)))}.${r.chance != null ? ` Nosso modelo dá ${Math.round(r.chance * 100)}% de chance de ser pista, e não estrada ou rio.` : ''}</p>
    ${evolui('pista')}${pe(r.x, r.y, avisa('Não é pista', r.x, r.y, 'O traço do mapa caiu numa estrada, rio, cava ou outra coisa que não é pista.', 'Não é pista? Avise', [[r.x1, r.y1], [r.x2, r.y2]]))}`, r.x, r.y);
  alvo({ type: 'LineString', coordinates: [[r.x1, r.y1], [r.x2, r.y2]] });
  if (vai || map.getZoom() < 11) voa(r.x, r.y, 13.6);
  json('pistas-inutilizadas.json').then((doc) => { const b = $('#f-bomba'); if (doc && b && alvoDeBomba(r, doc.ti)) { b.hidden = false; b.textContent = `Fica onde as Forças Armadas inutilizaram ${doc.total} pistas desde ${doc.periodos[0].ano}. A lista não é pública: não dá para saber se esta foi uma delas.`; } });
}
export function registrada(r, vai = false) {
  if (!r) return;
  abre(`<h2>${esc(cap(String(r.nome || 'Aeródromo registrado')))}</h2><p class="grande">${esc(r.cod || '')}<small>${esc(r.lugar || '')}</small></p>
    <p>Aeródromo ${r.pub ? 'público' : 'privado'}, com cadastro na ANAC.${r.perto ? ` ${r.km < 1 ? 'Fica colado a um garimpo.' : `O garimpo mais perto fica a <b>${km(r.km)}</b>.`} O registro não impede que a pista sirva ao garimpo.` : ''}</p>
    <p class="fina">${r.x1 != null ? 'Traço da pista: OpenStreetMap.' : 'Só a posição do cadastro, sem o traço da pista.'}</p>${evolui('pista')}${pe(r.x, r.y)}`, r.x, r.y);
  alvo(r.x1 != null ? { type: 'LineString', coordinates: [[r.x1, r.y1], [r.x2, r.y2]] } : null);
  if (vai || map.getZoom() < 11) voa(r.x, r.y, 13.6);
}

// ------------------------------------------------------------------ radar, fiscalização e ponto vazio
const quadro11 = (x, y) => { const R = D.radar, c = R.cell, a = R.origin[0] + Math.floor((x - R.origin[0]) / c) * c, b = R.origin[1] + Math.floor((y - R.origin[1]) / c) * c;
  return { cx: [a, b, a + c, b + c], g: { type: 'Polygon', coordinates: [[[a, b], [a + c, b], [a + c, b + c], [a, b + c], [a, b]]] } }; };
const medidor = (v) => `<div class="medidor" role="img" aria-label="${v}% de chance"><i style="--h:${v / 100}"></i><b>${v}%</b><span>de chance de surgir garimpo novo neste quadro de 11 km em ${D.radar.previsao_ano}</span></div>`;
function historico(x, y) {
  const L = naCaixa(quadro11(x, y).cx);
  return L.length ? `<h3>O que já surgiu neste quadro</h3>${anos(porAno(L))}` : '<p>Ainda não há garimpo mapeado neste quadro.</p>';
}
export const motivo = (m) => m.replace(/a até ~(\d+) km/, 'num raio de $1 km').replace(/a ~/, 'a cerca de ');
export function previsao(p) {
  abre(`<h2>${p.novo ? 'Ponto novo para vigiar' : 'Ponto para vigiar primeiro'}</h2>${medidor(p.nota)}<h3>Por que aqui</h3><ul class="fatos">${(p.motivos || []).map((m) => `<li>${esc(cap(motivo(m)))}.</li>`).join('')}</ul>
    ${historico(p.lon, p.lat)}${pistasPerto(p.lon, p.lat, 30)}${evolui()}${pe(p.lon, p.lat)}`, p.lon, p.lat);
  alvo(quadro11(p.lon, p.lat).g);
}
export function celula({ lng: x, lat: y }, v) {
  abre(`<h2>Previsão para ${D.radar.previsao_ano}</h2>${medidor(v)}${historico(x, y)}${pistasPerto(x, y, 30)}${evolui()}${pe(x, y)}`, x, y);
  alvo(quadro11(x, y).g);
}
export function abertura(p, { lng: x, lat: y }) {
  abre(`<h2>Clareira nova perto de garimpo</h2><p class="grande">${ha(p.ha)}<small>derrubados até ${diaDe(p.dia)}</small></p><p>Alerta do satélite nos últimos ${D.radar.fronts_days} dias, colado a garimpo já mapeado.</p>${medidor(p.rm)}${evolui()}${pe(x, y)}`, x, y);
  alvo(null);
}
export function semFiscal(p, { lng: x, lat: y }) {
  abre(`<h2>Garimpo sem fiscalização por perto</h2><p class="grande">${ha(p.ha)}<small>de garimpo novo desde ${desde() ? ym(desde()) : MESES[0]}</small></p><p>Nenhum auto de infração ou embargo do Ibama a até 10 km no mesmo período.</p>
    <p class="fina">Não inclui operações da Polícia Federal, das Forças Armadas nem dos estados.</p>${evolui()}${pe(x, y)}`, x, y);
  alvo(null);
}
export function vazio({ lng: x, lat: y }) {
  const a = areaEm(x, y);
  abre(`<h2>Ponto no mapa</h2>${a ? `<p>Dentro de <button class="fio" data-area="${esc(a.properties.n)}">${esc(nomeArea(a.properties.n))}</button>.</p>` : '<p>Nada mapeado bem aqui.</p>'}${pistasPerto(x, y, 20)}${evolui()}
    ${pe(x, y, avisa('Pista apontada', x, y, 'Pista vista na imagem de satélite e que o mapa ainda não marca.', 'Viu uma pista aqui? Aponte'))}`, x, y);
  alvo(circulo(x, y, 0.15));
}
export const aberta = () => !el.hidden && $$('h2', el)[0]?.textContent;
