/* A vista de mapa: o painel de camadas, a linha do tempo, os cliques e o endereço da página.
 * Estado num lugar só (S). Qualquer mudança chama atualiza(), que recalcula os números e redesenha. */
import { $, $$, int, ha, haCurto, pct, cap, esc, rola, estreito, quando, calmo, ponto, lista, diaDe } from './util.js';
import { D, json, garimpo, pistas, radar, soma, proibidas, nomePeriodo, nomeArea, situacao, limpa, alvoDeBomba, carregaContornos, ufDe } from './dados.js';
import { map, E, AMZ, vis, dados, fundo, enquadra, desenhaGarimpo, pistasNoMapa, radarNoMapa, alturaRadar, alvo } from './mapa.js';
import * as ficha from './ficha.js';
import * as fotos from './fotos.js';
import * as fisc from './fisc.js';
import * as busca from './busca.js';

const HOJE = new Date().getUTCFullYear();
export const S = { vista: 'mapa', modo: 'recente', ano: HOJE, legal: 'todos', on: { garimpo: true, pistas: true, fisc: false }, tipos: new Set(['0', 'regg']), itens: [], ar: [], toca: null };

const TIPOS = [['0', 'Sem registro', 'Não achamos registro na ANAC'], ['regg', 'Registrada, perto de garimpo', 'Aeródromo privado com cadastro na ANAC, a até 5 km de garimpo'],
  ['fora', 'Fora da floresta', 'Cerrado, Pantanal e transição do Mato Grosso, longe de garimpo e de terra indígena: quase sempre de fazenda'], ['1', 'De aldeia', 'Pista de aldeia ou missão, de uso comunitário'],
  ['2', 'De cidade ou vila', 'Pista pública que falta na lista da ANAC'], ['reg', 'Outras registradas', 'Aeródromo com cadastro na ANAC, longe de garimpo']];
export const SITU = { 1: ['Em uso', 'pista limpa no último ano com imagem boa'], 4: ['Reaberta', 'voltou a ficar limpa depois de fechar'], 2: ['Perdendo uso', 'o mato está entrando'], 3: ['Abandonada', 'a vegetação tomou a pista'] };

// ------------------------------------------------------------------ esqueleto
const interruptor = (cam, nome, svg) => `<div class="cam" data-cam="${cam}">
  <button class="liga" role="switch" data-liga="${cam}"><svg viewBox="0 0 40 24" aria-hidden="true">${svg}</svg><span class="nome">${nome}</span><span class="tot" data-tot></span><i class="trava" aria-hidden="true"></i></button>
  <div class="dentro"><div>`;
const GLIFO = {
  garimpo: '<g fill="currentColor"><circle cx="9" cy="15" r="2.2"/><circle cx="14" cy="11" r="2.8"/><circle cx="20" cy="13.4" r="3.4"/><circle cx="26" cy="9" r="2.4"/><circle cx="31" cy="11.4" r="1.6"/><circle cx="16.6" cy="17.4" r="1.5"/><circle cx="25" cy="17" r="1.9"/></g>',
  pistas: '<g stroke="currentColor" stroke-width="2.6"><path d="M6 18L17 6"/><path d="M20 19l14-5"/><path d="M24 8l9-3" stroke-dasharray="3 2"/></g>',
  fisc: '<g fill="none" stroke="currentColor"><circle cx="20" cy="12" r="9" stroke-width="1.4"/><circle cx="20" cy="12" r="5" stroke-width="2.2"/><circle cx="20" cy="12" r="1.6" fill="currentColor"/></g>',
};
function monta() {
  $('#painel').innerHTML = `
  <div class="folha" id="f-mapa"><p id="frase" aria-live="polite">Carregando os dados…</p>
    ${interruptor('garimpo', 'Garimpo', GLIFO.garimpo)}
      <div class="seg" id="legal" role="group" aria-label="Autorização de lavra na ANM"><button data-legal="todos">Todo</button><button data-legal="sem">Sem autorização</button><button data-legal="com">Com autorização</button></div>
      <div id="divide" aria-live="polite"></div>
      <h3>Terras protegidas com mais garimpo</h3><ol id="terras"></ol>
      <details class="chaves"><summary>O que cada contorno quer dizer</summary><ul>
        <li><i class="k sem"></i>Garimpo sem lavra autorizada, de perto</li><li><i class="k com"></i>Garimpo com lavra autorizada</li>
        <li><i class="k lavra"></i>Processo da ANM com lavra autorizada</li><li><i class="k pedido"></i>Processo só com pedido ou pesquisa</li>
        <li><i class="k proib"></i>Terra indígena ou proteção integral, onde garimpo é proibido</li></ul>
        <p>Os contornos aparecem quando você aproxima o mapa.</p></details>
    </div></div></div>
    ${interruptor('pistas', 'Pistas de pouso', GLIFO.pistas)}
      <h3>Situação de cada pista</h3><ul id="situ"></ul><h3>Quais aparecem</h3><div id="tipos" role="group" aria-label="Tipos de pista"></div><div id="bombas"></div>
    </div></div></div>
    ${interruptor('fisc', 'Fiscalização do Ibama', GLIFO.fisc)}<div id="fisc"></div></div></div></div>
    <h3 id="fundo-h">Fundo</h3>
    <div id="fundos" role="group" aria-labelledby="fundo-h">${[['natural', 'Satélite'], ['mapa', 'Mapa'], ['relevo', 'Relevo'], ['ir', 'Infravermelho']].map(([k, n]) => `<button data-fundo="${k}"><img src="img/fundo-${k}.webp" alt="" width="72" height="52"><span>${n}</span></button>`).join('')}</div>
    <p class="pe"><span id="em"></span> <button class="fio" data-fontes>Fontes e limites</button></p>
  </div>
  <div class="folha" id="f-radar"><p id="r-frase"></p><p id="r-teste"></p><ol id="r-lista"></ol><h3>Pontos novos</h3><p class="fina">Ainda não há garimpo mapeado ali, mas o que há em volta lembra os lugares onde abriu.</p><ol id="r-novos"></ol>
    <button class="seletor" id="r-abre" role="switch" aria-checked="true"><i class="trava" aria-hidden="true"></i><span id="r-abre-t"></span></button>
    <details><summary>Como o radar funciona</summary><div id="r-metodo"></div></details>
    <p class="pe"><button class="fio" data-fontes>Fontes e limites</button></p></div>
  <button id="puxa" aria-expanded="false" aria-controls="painel"><span></span></button>`;
  $('#painel').addEventListener('click', clique);
  $('#puxa').addEventListener('click', () => { const a = document.body.classList.toggle('painel-aberto'); $('#puxa').setAttribute('aria-expanded', a); });
  const L = D.manifest.layers || {};
  $('#em').textContent = L.mining?.updated ? `Garimpo atualizado em ${quando(L.mining.updated)}.` : '';
}
function clique(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.liga) { S.on[d.liga] = !S.on[d.liga]; atualiza(); }
  if (d.legal) { S.legal = d.legal; atualiza(); }
  if (d.tipo) { if (S.tipos.has(d.tipo)) S.tipos.delete(d.tipo); else S.tipos.add(d.tipo); atualiza(); }
  if (d.fundo) { fundo(d.fundo); marcas(); busca.corNomes(); fotos.lugar(); url(); }
  if (d.terra != null) { recolhe(); ficha.area(d.terra); }
  if (d.anoBomba) { S.modo = 'ano'; S.ano = +d.anoBomba; atualiza(); }
  if (d.ponto) { recolhe(); const p = S.pontos[+d.ponto]; ficha.previsao(p); voa(p.lon, p.lat, 8.6, 40); }
  if (b.id === 'r-abre') { S.semAberturas = !S.semAberturas; b.setAttribute('aria-checked', !S.semAberturas); vis('aberturas', !S.semAberturas); }
}
const recolhe = () => { document.body.classList.remove('painel-aberto'); $('#puxa')?.setAttribute('aria-expanded', false); };

// ------------------------------------------------------------------ entrar e sair da vista
let montado = false;
export async function entra(vista, { url: q, deAbertura } = {}) {
  S.vista = vista;
  document.body.classList.add('carregando');
  if (!montado) {
    montado = true;
    monta(); montaRegua(); fotos.monta(); busca.monta();
    map.on('click', noClique);
    map.on('moveend', () => { if (S.vista !== 'fora') url(); });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 110 }), 'bottom-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    $('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
    if (q) leUrl(q);
  }
  for (const id of ['aberturas', 'radar']) vis(id, vista === 'radar' && !(id === 'aberturas' && S.semAberturas));
  if (!q || !q.get('em')) {
    const c = casa(vista);
    if (deAbertura && !calmo) map.easeTo({ ...c, duration: 1600 }); else map.jumpTo(c);
  }
  await Promise.all([garimpo(), pistas(), vista === 'radar' ? radar() : null, vista === 'radar' ? json('base/cidades.json').then((c) => { cidades = c?.data || []; }) : null, carregaContornos()]);
  if (S.vista !== vista) return;
  fundo(E.fundo);
  map.getSource('d-areas').setData(D.areas); map.getSource('d-anm').setData(D.anm);
  document.body.classList.remove('carregando');
  if (vista === 'radar') entraRadar(); else saiRadar();
  atualiza();
  fotos.lugar();
  busca.rotulos();
  if (q) { const ev = (q.get('evolucao') || '').split(',').map(Number); if (ev.length === 2 && ev.every(Number.isFinite)) fotos.evolucao(ev[0], ev[1]); const im = q.get('imagem'); if (im) fotos.escolhe(im); }
}
export function sai() { S.vista = 'fora'; para(); ficha.fecha(); fotos.fecha(); saiRadar(); fisc.desenha(null); recolhe(); pistasNoMapa([]); dados('d-areas', []); dados('d-anm', []); fundo('natural'); vis('nomes', false); vis('nomes-pt', false); }
function casa(vista) {
  const cel = estreito(), pad = cel ? { top: 60, bottom: 190, left: 8, right: 8 } : { top: 76, bottom: 150, left: 356, right: 60 };
  const c = enquadra(AMZ, pad);
  return vista === 'radar' ? { center: [c.center[0], c.center[1] - (cel ? 5 : 1.4)], zoom: c.zoom + (cel ? 0.1 : 0.25), pitch: 46, bearing: -8 } : { center: c.center, zoom: c.zoom, pitch: 0, bearing: 0 };
}
/** Voa até um ponto deixando-o no meio do espaço livre entre os painéis. */
export function voa(x, y, zoom, pitch = 0) {
  const offset = estreito() ? [0, -innerHeight * 0.2] : [(340 - 384) / 2, -40];
  map.flyTo({ center: [x, y], zoom: Math.max(zoom, 0), pitch, offset, speed: 1.5, curve: 1.5, essential: false });
}
export function voaCaixa(b) {
  map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: estreito() ? { top: 70, bottom: innerHeight * 0.5, left: 20, right: 20 } : { top: 90, bottom: 160, left: 370, right: 420 }, speed: 1.5, maxZoom: 11 });
}

// ------------------------------------------------------------------ recalcular e redesenhar
let vez = 0;
export function atualiza() {
  if (!D.garimpo) return;
  const n = ++vez, G = D.garimpo;
  const noPeriodo = S.modo === 'recente' ? (o) => o.p === G.ultimo : S.modo === 'tudo' ? () => true : (o) => o.a === S.ano;
  const todos = G.it.filter(noPeriodo);
  S.itens = S.legal === 'todos' ? todos : todos.filter((o) => o.c === S.legal);
  S.ar = listaPistas();
  const foraRadar = S.vista !== 'radar';
  marcas(); textosGarimpo(todos); textosPistas(); frase(); regua(); url();
  // o desenho pesado vem depois, para o painel responder na hora
  requestAnimationFrame(() => {
    if (n !== vez) return;
    desenhaGarimpo(foraRadar && S.on.garimpo ? S.itens : []);
    for (const id of ['areas-area', 'areas-linha', 'anm-area', 'anm-lavra', 'anm-pedido']) vis(id, foraRadar ? S.on.garimpo : id.startsWith('areas'));
    pistasNoMapa(foraRadar && S.on.pistas ? S.ar.lista : [], foraRadar && S.on.pistas ? S.ar.reg : []);
    fisc.desenha(foraRadar && S.on.fisc ? S : null);
  });
}
function listaPistas() {
  if (!D.ar) return { lista: [], reg: [], n: {}, st: {} };
  const hist = S.modo === 'ano', lista = [], st = { 1: 0, 2: 0, 3: 0, 4: 0 }, n = { 0: 0, 1: 0, 2: 0, fora: 0 }, sit0 = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let nasceu = 0;
  for (const r of D.ar.L) {
    const s = hist ? situacao(r, S.ano) : r.st;
    if (!s) continue;
    if (r.prio === 3) { n.fora += 1; if (!S.tipos.has('fora')) continue; } else {
      n[r.cat] += 1;
      if (!r.cat) { sit0[s] += 1; if (r.b1 === S.ano) nasceu += 1; }
    }
    if (!S.tipos.has(String(r.cat)) && !(r.prio === 3 && S.tipos.has('fora'))) continue;
    lista.push({ r, st: s }); st[s] += 1;
  }
  lista.sort((a, b) => b.r.prio - a.r.prio);      // as de garimpo e terra indígena por cima
  const perto = D.ar.reg.filter((r) => r.perto);
  n.regg = perto.length; n.reg = D.ar.reg.length - perto.length;
  return { lista, st, sit0, n, nasceu, reg: hist ? [] : D.ar.reg.filter((r) => S.tipos.has(r.perto ? 'regg' : 'reg')) };
}
function marcas() {
  for (const b of $$('[data-liga]')) { b.setAttribute('aria-checked', S.on[b.dataset.liga]); b.closest('.cam').classList.toggle('on', S.on[b.dataset.liga]); b.nextElementSibling.inert = !S.on[b.dataset.liga]; }
  for (const b of $$('[data-legal]')) b.setAttribute('aria-pressed', b.dataset.legal === S.legal);
  for (const b of $$('[data-fundo]')) b.setAttribute('aria-pressed', b.dataset.fundo === E.fundo);
}
function frase() {
  const A = S.ar, v = `<b>${ha(soma(S.itens))}</b>`, aut = S.legal === 'todos' ? '' : `, ${S.legal} autorização`, p = D.garimpo.ultimo;
  let s = '';
  if (S.on.garimpo) {
    s = S.modo === 'recente' ? `No ${nomePeriodo(p)} o satélite achou ${v} de garimpo novo${aut}.`
      : S.modo === 'tudo' ? `Desde 2018, ${v} de garimpo mapeado na Amazônia${aut}.`
        : S.ano === 2018 ? `Em 2018, quando o mapeamento começou, já havia ${v} de garimpo${aut}.` : `Em ${S.ano}${S.ano === HOJE ? ', até agora,' : ''} surgiram ${v} de garimpo${aut}.`;
    s = s.replace('No 20', 'Em 20');
  }
  if (S.on.pistas && D.ar) {
    const uso = A.sit0[1] + A.sit0[4];
    s += ` ${S.modo === 'ano' ? `Havia <b>${int(A.n[0])}</b> pistas sem registro, <b>${int(uso)}</b> delas em uso.` : `São <b>${int(A.n[0])}</b> pistas sem registro, <b>${int(uso)}</b> em uso.`}`;
  }
  if (!s) s = S.on.fisc ? 'Onde o Ibama autuou e embargou. Ligue o garimpo para comparar.' : 'Nada ligado. Escolha abaixo o que ver.';
  $('#frase').innerHTML = s;
}
const tot = (cam, v, fmt) => rola($(`[data-cam="${cam}"] [data-tot]`), v, fmt);
function textosGarimpo(todos) {
  tot('garimpo', soma(S.itens), (v) => haCurto(Math.round(v)));
  const sem = soma(todos.filter((o) => o.c === 'sem')), com = soma(todos.filter((o) => o.c === 'com')), pr = soma(todos.filter((o) => o.pr === 1 || o.pr === 2)), T = sem + com;
  $('#legal').hidden = !D.legal?.ok;
  $('#divide').innerHTML = T ? `<div class="barra" role="img" aria-label="${pct(sem, T)} sem autorização"><i style="flex:${pr}"></i><i style="flex:${sem - pr}"></i><i style="flex:${com}"></i></div>
    <p><b>${pct(sem, T)}</b> sem lavra autorizada na ANM. ${pr ? `Inclui ${ha(pr)} em terra indígena ou proteção integral, onde é proibido.` : ''}</p>` : '<p>Nenhum garimpo neste período.</p>';
  const p = new Set(todos), L = proibidas((o) => p.has(o)).slice(0, 5), max = L[0]?.v || 1;
  $('#terras').innerHTML = L.map((t) => `<li><button data-terra="${esc(t.n)}"><span>${esc(nomeArea(t.n).replace('Terra Indígena ', 'TI '))}</span><b>${ha(t.v)}</b><i style="width:${(t.v / max) * 100}%"></i></button></li>`).join('') || '<li class="fina">Nenhuma neste período.</li>';
}
function textosPistas() {
  const A = S.ar;
  if (!D.ar) return;
  tot('pistas', A.lista.length + A.reg.length, int);
  $('#situ').innerHTML = [1, 4, 2, 3].map((k) => `<li data-st="${k}" title="${SITU[k][1]}"><i></i>${SITU[k][0]}<b>${int(A.st[k])}</b></li>`).join('');
  const hist = S.modo === 'ano';
  $('#tipos').innerHTML = TIPOS.map(([k, n, t]) => { const sem = hist && k.startsWith('reg'); return `<button data-tipo="${k}" aria-pressed="${S.tipos.has(k) && !sem}" title="${sem ? 'Sem data de abertura: só aparece fora do ano a ano' : t}"${sem ? ' disabled' : ''}><i data-cor="${['0', 'fora'].includes(k) ? 'rosa' : k.startsWith('reg') ? 'azul' : 'claro'}"></i>${n} <b>${int(A.n[k] || 0)}</b></button>`; }).join('');
  json('pistas-inutilizadas.json').then(bombas);
}
/** Pistas que as Forças Armadas inutilizaram na Terra Yanomami. A posição de cada uma não é pública: fica fora do mapa. */
function bombas(doc) {
  if (!doc?.periodos?.length || !D.ar) return;
  const R = D.ar.L.filter((r) => alvoDeBomba(r, doc.ti)), ab = doc.periodos.map((p) => R.filter((r) => limpa(r, p.ano)).length);
  $('#bombas').innerHTML = `<h3>Bombardeadas pelas Forças Armadas</h3>
    <p class="fina"><b>${doc.total}</b> pistas inutilizadas com explosivo na Terra ${esc(doc.ti)}, uma marca para cada.</p>
    <ol>${doc.periodos.map((p) => `<li><button data-ano-bomba="${p.ano}" title="${p.de} a ${p.ate}"${S.modo === 'ano' && S.ano === p.ano ? ' aria-pressed="true"' : ''}><span>${p.ano}</span><span class="marcas" aria-hidden="true">${'<i></i>'.repeat(p.n)}</span><b>${p.n}</b></button></li>`).join('')}</ol>
    <p class="fina">A lista não é pública. Das <b>${R.length}</b> pistas clandestinas que nosso mapa tem nessa terra, estavam limpas ${lista(ab.map((v, i) => `<b>${v}</b> em ${doc.periodos[i].ano}`))}. Contagem oficial: ${doc.fontes.map((f) => `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.nome)}</a>`).join(', ')}.</p>`;
}

// ------------------------------------------------------------------ linha do tempo
/* Uma coluna por ano: a barra é o garimpo que surgiu, os riscos rosa em cima são as pistas que surgiram. 2018 é a linha
 * de base (tudo o que já existia), cinco vezes maior: a barra sai cortada para não achatar as outras. */
const ANOS = Array.from({ length: HOJE - 2018 + 1 }, (_, i) => 2018 + i);
function montaRegua() {
  $('#regua').innerHTML = `<button id="toca" aria-label="Passar os anos em sequência"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="p" d="M7 4.5v15l12-7.5z"/><path class="q" d="M7 5h3.6v14H7zM13.6 5h3.6v14h-3.6z"/></svg></button>
    <div id="anos" role="radiogroup" aria-label="Período"><button role="radio" data-per="tudo" class="largo">Tudo<small>desde 2018</small></button>
    ${ANOS.map((a) => `<button role="radio" data-per="${a}"><span class="col" aria-hidden="true"><span class="ps"></span><i></i></span><em>${a}</em></button>`).join('')}
    <button role="radio" data-per="recente" class="largo">Mais recente<small id="ult"></small></button></div><p id="regua-dica" aria-hidden="true"></p>`;
  $('#anos').addEventListener('click', (e) => { const b = e.target.closest('[data-per]'); if (b) { para(); periodo(b.dataset.per); } });
  $('#anos').addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault(); para();
    const B = $$('#anos [data-per]'), i = B.findIndex((b) => b.getAttribute('aria-checked') === 'true'), n = B[(i + d + B.length) % B.length];
    periodo(n.dataset.per); n.focus();
  });
  const dica = (e) => { const b = e.target.closest?.('[data-per]'); $('#regua-dica').textContent = b ? textoDica(b.dataset.per) : ''; };
  $('#anos').addEventListener('pointerover', dica); $('#anos').addEventListener('pointerleave', () => { $('#regua-dica').textContent = ''; });
  $('#toca').addEventListener('click', () => (S.toca ? para() : toca()));
}
const nPistas = (a) => (a > 2017 ? D.ar?.L.filter((r) => !r.cat && r.prio < 3 && r.b1 === a).length || 0 : 0);
const nGarimpo = (a) => (S.porAno ||= D.garimpo.it.reduce((m, o) => { m[o.a] = (m[o.a] || 0) + o.v; return m; }, {}))[a] || 0;
function textoDica(p) {
  if (!D.garimpo || !+p) return '';
  const n = nPistas(+p);
  return +p === 2018 ? `2018: ${ha(nGarimpo(2018))} de garimpo já abertos quando o mapeamento começou` : `${p}: ${ha(nGarimpo(+p))} de garimpo novo${n ? ` e ${n} ${n > 1 ? 'pistas que surgiram' : 'pista que surgiu'}` : ''}`;
}
function regua() {
  const sel = S.modo === 'ano' ? String(S.ano) : S.modo, max = Math.max(...ANOS.slice(1).map(nGarimpo));
  $('#ult').textContent = nomePeriodo(D.garimpo.ultimo).replace(' trimestre de ', ' tri ');
  for (const b of $$('#anos [data-per]')) {
    const p = b.dataset.per, on = p === sel;
    b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1;
    if (!+p || b.dataset.ok) continue;
    b.dataset.ok = 1;
    b.setAttribute('aria-label', textoDica(p));
    const v = nGarimpo(+p);
    $('i', b).style.setProperty('--h', Math.min(1, v / max));
    if (+p === 2018) b.classList.add('base');
    $('.ps', b).innerHTML = '<u></u>'.repeat(Math.round(nPistas(+p) / 5));
  }
}
function periodo(p) { if (+p) { S.modo = 'ano'; S.ano = +p; } else S.modo = p; atualiza(); }
function toca() {
  document.body.classList.add('tocando');
  $('#toca').setAttribute('aria-label', 'Parar');
  let a = S.modo === 'ano' && S.ano < HOJE ? S.ano : 2017;
  const passo = () => { a += 1; if (a > HOJE) { para(); return; } periodo(a); S.toca = setTimeout(passo, 1500); };
  passo();
}
function para() { clearTimeout(S.toca); S.toca = null; document.body.classList.remove('tocando'); $('#toca')?.setAttribute('aria-label', 'Passar os anos em sequência'); }

// ------------------------------------------------------------------ radar
function escolhe(R) {
  // espalha a lista: nada a menos de ~2 graus de um ponto já escolhido
  const por = (novo, n) => {
    const out = [];
    for (const p of R.points.filter((q) => q.tema === 'garimpo' && !!q.novo === novo).sort((a, b) => b.prob - a.prob)) {
      if (out.length < n && out.every((q) => Math.abs(q.lon - p.lon) > 2 || Math.abs(q.lat - p.lat) > 2)) out.push(p);
    }
    return out;
  };
  return [...por(false, 8), ...por(true, 4)];
}
let cidades = [];
/** "Perto de Jacareacanga, Pará" */
function pertoDe(x, y) {
  let m = null, d0 = 2.5;
  for (const c of cidades) { const d = Math.hypot(c[2] - x, c[3] - y); if (d < d0) { d0 = d; m = c; } }
  const u = ufDe(x, y)?.nome || 'na fronteira';
  return m ? `Perto de ${m[0]}, ${ufDe(m[2], m[3])?.nome || u}` : cap(u);
}
function entraRadar() {
  const R = D.radar;
  if (!R) { $('#r-frase').textContent = 'O radar ainda não foi gerado. Volte mais tarde.'; return; }
  S.pontos ||= escolhe(R);
  $('#r-frase').innerHTML = `Onde o garimpo deve surgir em <b>${R.previsao_ano}</b>. Coluna mais alta, chance maior.`;
  const m = R.model?.garimpo || {}, v = m.validacao || {};
  $('#r-teste').innerHTML = v.area_top10 != null ? `Testado em ${v.ano} sem ver ${v.ano}: <b>${Math.round(v.area_top10 * 100)}%</b> do garimpo novo caiu nos 10% de áreas que ele achou mais arriscadas.` : '';
  const item = (p, i) => { const M = p.motivos || []; return `<li><button data-ponto="${i}"><b>${p.nota}%</b><span>${esc(pertoDe(p.lon, p.lat))}<small>${esc(ficha.motivo(M.find((m) => /garimpo novo/.test(m)) || M[0] || ''))}</small></span></button></li>`; };
  $('#r-lista').innerHTML = S.pontos.map((p, i) => (p.novo ? '' : item(p, i))).join('');
  $('#r-novos').innerHTML = S.pontos.map((p, i) => (p.novo ? item(p, i) : '')).join('');
  const n = R.fronts_fields?.length || 7, F = R.fronts || [], ab = [];
  for (let i = 0; i < F.length; i += n) if (F[i + 2] === 1) ab.push(ponto(F[i], F[i + 1], { ha: F[i + 3], dia: F[i + 4], rm: F[i + 6] }));
  dados('d-aberturas', ab);
  $('#r-abre-t').textContent = `${int(ab.length)} clareiras abertas perto de garimpo nos últimos ${R.fronts_days || 35} dias`;
  const vars = R.model?.variaveis || {}, imp = Object.entries(m.importancia || {}).slice(0, 4);
  $('#r-metodo').innerHTML = `<p>O modelo olha a Amazônia em quadros de 11 km. Para cada ano do passado ele recebe só o que se sabia até o ano anterior e aprende onde surgiu garimpo depois.</p>
    ${imp.length ? `<p>O que mais pesa: ${lista(imp.map(([k, x]) => `${esc(vars[k] || k)} (${Math.round(x * 100)}%)`))}.</p>` : ''}
    <p>Ele aprende com o passado, então um garimpo num lugar sem nada em volta recebe nota baixa até começar. É uma lista de onde olhar primeiro, não uma prova.</p><p>Atualizado em ${quando(R.updated)}.</p>`;
  radarNoMapa(R);
  let t0 = 0;
  const sobe = (t) => { t0 ||= t; const k = calmo ? 1 : Math.min(1, (t - t0) / 1400); if (S.vista !== 'radar') return; alturaRadar((1 - (1 - k) ** 3) * 1.3); if (k < 1) requestAnimationFrame(sobe); };
  requestAnimationFrame(sobe);
  for (const m2 of S.pinos || []) m2.remove();
  S.pinos = S.pontos.map((p, i) => {
    const el = document.createElement('button');
    el.className = `pino${p.novo ? ' novo' : ''}`; el.innerHTML = `<span style="animation-delay:${600 + i * 60}ms">${p.nota}%</span>`; el.setAttribute('aria-label', `${p.nota}% de chance, ver o ponto`);
    el.addEventListener('click', (e) => { e.stopPropagation(); ficha.previsao(p); voa(p.lon, p.lat, 8.6, 40); });
    return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lon, p.lat]).addTo(map);
  });
}
function saiRadar() { for (const m of S.pinos || []) m.remove(); S.pinos = []; radarNoMapa(null); dados('d-aberturas', []); }

// ------------------------------------------------------------------ cliques no mapa
function noClique(e) {
  if (S.vista === 'fora' || document.body.dataset.vista === 'abertura') return;
  const p = 5, cx = [[e.point.x - p, e.point.y - p], [e.point.x + p, e.point.y + p]];
  const acha = (ids, area = e.point) => map.queryRenderedFeatures(area, { layers: ids.filter((i) => map.getLayer(i)) })[0];
  if (S.vista === 'radar') {
    const f = acha(['aberturas', 'radar']);
    if (f?.layer.id === 'aberturas') ficha.abertura(f.properties, e.lngLat); else if (f) ficha.celula(e.lngLat, f.properties.r);
    return;
  }
  let f = acha(['ar-clique', 'ar-pt'], map.getZoom() < 6.4 ? cx : e.point);
  if (f) { ficha.pista(D.ar.L[f.properties.i]); return; }
  f = acha(['reg-clique', 'reg-clique-linha']);
  if (f) { ficha.registrada(D.ar.reg[f.properties.i]); return; }
  f = acha(['aneis']);
  if (f && map.getZoom() < 9.5) { ficha.semFiscal(f.properties, e.lngLat); return; }
  f = acha(['quadros', 'pontos'], cx);
  if (f && S.on.garimpo) { ficha.garimpoEm(e.lngLat, map.getZoom()); return; }
  if (acha(['anm-area', 'areas-area'])) { ficha.terreno(e.lngLat); return; }
  if (map.getZoom() >= 10) ficha.vazio(e.lngLat); else ficha.fecha();
}

// ------------------------------------------------------------------ endereço da página
const NOMES = { garimpo: 'garimpo', pistas: 'pistas', fisc: 'fiscalizacao' };
const TIPO_URL = { reg: 'anac', regg: 'anac-garimpo' };
export function url() {
  const q = new URLSearchParams(), c = map.getCenter();
  q.set('modo', S.vista === 'radar' ? 'radar' : { recente: 'recente', ano: 'history', tudo: 'all' }[S.modo]);
  if (S.modo === 'ano' && S.vista !== 'radar') q.set('ano', S.ano);
  const v = Object.keys(NOMES).filter((k) => S.on[k]);
  if (S.on.fisc || v.length < 2) q.set('ver', v.map((k) => NOMES[k]).join(',') || 'nada');
  const t = [...S.tipos].sort();
  if (t.join() !== '0,regg') q.set('pistas', t.map((k) => TIPO_URL[k] || k).join(','));
  if (S.legal !== 'todos') q.set('autorizacao', S.legal);
  if (E.fundo !== 'natural') q.set('fundo', E.fundo);
  const im = fotos.imagem();
  if (im) q.set('imagem', im);
  const ev = fotos.evolucaoAberta();
  if (ev) q.set('evolucao', `${ev[0].toFixed(4)},${ev[1].toFixed(4)}`);
  q.set('em', `${c.lat.toFixed(4)},${c.lng.toFixed(4)},${map.getZoom().toFixed(2)}`);
  history.replaceState(null, '', `?${q.toString().replace(/%2C/g, ',').replace(/%3A/g, ':')}`);
}
function leUrl(q) {
  // os nomes antigos continuam valendo, para os links já enviados
  const modo = { history: 'ano', year: 'ano', all: 'tudo' }[q.get('modo')];
  if (modo) S.modo = modo;
  const a = +q.get('ano');
  if (a) { S.ano = Math.min(HOJE, Math.max(2018, a)); if (!q.get('modo')) S.modo = 'ano'; }
  if (q.get('ver')) { const v = q.get('ver').split(','); for (const [k, n] of Object.entries(NOMES)) S.on[k] = v.includes(n); }
  const t = (q.get('pistas') || '').split(',').map((x) => Object.keys(TIPO_URL).find((k) => TIPO_URL[k] === x) || x).filter((x) => TIPOS.some(([k]) => k === x));
  if (t.length) S.tipos = new Set(t);
  if (['sem', 'com'].includes(q.get('autorizacao'))) S.legal = q.get('autorizacao');
  if (['ir', 'mapa', 'relevo'].includes(q.get('fundo'))) E.fundo = q.get('fundo');
  const em = (q.get('em') || '').split(',').map(Number);
  if (em.length === 3 && em.every(Number.isFinite)) map.jumpTo({ center: [em[1], em[0]], zoom: em[2], pitch: 0, bearing: 0 }); else q.delete('em');
}
export { alvo, diaDe, cap };
