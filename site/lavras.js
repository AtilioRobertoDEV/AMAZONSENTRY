/* Quem liberou a lavra: títulos de lavra publicados na Amazônia Legal, por ano, governo, ministro, lugar e titular.
 * Dados: data/lavras/titulos.json, tirado dos microdados do Cadastro Mineiro da ANM.
 * Linha: [data, tipo, uf, ouro, área ha, titular, município, pessoa F/J, ministro]. Tipos: 0 concessão, 1 PLG, 2 PLG renovada, 3 licenciamento, 4 registro de extração. */
'use strict';

const GOVS = [
  { id: 'fhc1', nome: 'FHC 1', longo: 'primeiro governo FHC', ini: '1995-01-01', fim: '1999-01-01' },
  { id: 'fhc2', nome: 'FHC 2', longo: 'segundo governo FHC', ini: '1999-01-01', fim: '2003-01-01' },
  { id: 'lula1', nome: 'Lula 1', longo: 'primeiro governo Lula', ini: '2003-01-01', fim: '2007-01-01' },
  { id: 'lula2', nome: 'Lula 2', longo: 'segundo governo Lula', ini: '2007-01-01', fim: '2011-01-01' },
  { id: 'dilma1', nome: 'Dilma 1', longo: 'primeiro governo Dilma', ini: '2011-01-01', fim: '2015-01-01' },
  { id: 'dilma2', nome: 'Dilma 2', longo: 'segundo governo Dilma', ini: '2015-01-01', fim: '2016-05-12' },
  { id: 'temer', nome: 'Temer', longo: 'governo Temer', ini: '2016-05-12', fim: '2019-01-01' },
  { id: 'bolso', nome: 'Bolsonaro', longo: 'governo Bolsonaro', ini: '2019-01-01', fim: '2023-01-01' },
  { id: 'lula3', nome: 'Lula 3', longo: 'terceiro governo Lula', ini: '2023-01-01', fim: null },
];
const UFN = { AC: 'Acre', AM: 'Amazonas', AP: 'Amapá', MA: 'Maranhão', MT: 'Mato Grosso', PA: 'Pará', RO: 'Rondônia', RR: 'Roraima', TO: 'Tocantins' };

const METRICS = {
  area: { pega: r => r[1] === 1 && r[3], val: r => r[4], unid: 'ha', curto: 'hectares de garimpo de ouro' },
  plg: { pega: r => r[1] === 1 && r[3], val: () => 1, unid: '', curto: 'garimpos de ouro' },
  conc: { pega: r => r[1] === 0 && r[3], val: () => 1, unid: '', curto: 'concessões de lavra de ouro' },
  todos: { pega: r => r[1] !== 2, val: () => 1, unid: '', curto: 'títulos de lavra' },
};

const st = { m: 'area', gov: null };
let D, ROWS, ANO0 = 1995, ANO1, FIM;

const $ = s => document.querySelector(s);
const nf = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function num(v, m = st.m) {
  if (m !== 'area') return (v > 0 && v < 10 && v % 1 ? nf1 : nf).format(v);
  if (v >= 1e6) return nf1.format(v / 1e6) + (v >= 2e6 ? ' milhões de ha' : ' milhão de ha');
  if (v >= 1e3) return nf1.format(v / 1e3) + ' mil ha';
  return nf.format(v) + ' ha';
}
function govOf(d) { for (const g of GOVS) if (d >= g.ini && (!g.fim || d < g.fim)) return g; return null; }
function anos(g) { return (new Date(g.fim || FIM) - new Date(g.ini)) / 31557600000; }
function periodo(g) {
  const a = +g.ini.slice(0, 4), b = g.fim ? +g.fim.slice(0, 4) - (g.fim.slice(5) === '01-01' ? 1 : 0) : ANO1;
  return a === b ? String(a) : `${a} a ${b}`;
}
function sel() { return GOVS.find(g => g.id === st.gov) || null; }
function noRecorte(r) { const g = sel(); return !g || (r[0] >= g.ini && (!g.fim || r[0] < g.fim)); }

fetch('data/lavras/titulos.json').then(r => r.json()).then(d => {
  D = d; ROWS = d.t;
  FIM = ROWS[ROWS.length - 1][0];
  ANO1 = +FIM.slice(0, 4);
  for (const r of ROWS) r.g = govOf(r[0]);
  const dt = new Date(d.atualizado + 'T12:00:00');
  $('#atual').textContent = 'baixados em ' + dt.toLocaleDateString('pt-BR');
  const q = new URLSearchParams(location.search);
  if (METRICS[q.get('m')]) st.m = q.get('m');
  if (GOVS.some(g => g.id === q.get('gov'))) st.gov = q.get('gov');
  bind(); draw();
  window.addEventListener('resize', () => { clearTimeout(bind.t); bind.t = setTimeout(chart, 120); });
}).catch(() => { $('#lede').textContent = 'Não deu para carregar os títulos da ANM. Recarregue a página.'; });

function bind() {
  $('#metric').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    st.m = b.dataset.m; draw();
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-gov]'); if (!b) return;
    st.gov = st.gov === b.dataset.gov ? null : b.dataset.gov; draw();
  });
}

function url() {
  const q = new URLSearchParams();
  if (st.m !== 'area') q.set('m', st.m);
  if (st.gov) q.set('gov', st.gov);
  const s = q.toString();
  history.replaceState(null, '', location.pathname + (s ? '?' + s : ''));
}

function draw() {
  for (const b of document.querySelectorAll('#metric button')) b.setAttribute('aria-pressed', b.dataset.m === st.m);
  url(); chart(); governos(); assina(); onde(); quem(); lede();
}

/* soma por chave */
function soma(filtro, chave) {
  const M = METRICS[st.m], out = new Map();
  for (const r of ROWS) {
    if (!M.pega(r) || !filtro(r)) continue;
    const k = chave(r), v = M.val(r);
    out.set(k, (out.get(k) || 0) + v);
  }
  return out;
}

function porGov() {
  const t = soma(() => true, r => r.g && r.g.id);
  return GOVS.map(g => ({ g, tot: t.get(g.id) || 0, ano: (t.get(g.id) || 0) / anos(g) }));
}

/* ---------------------------------------------------------------- frase de abertura */
function lede() {
  const M = METRICS[st.m], g = sel(), G = porGov();
  const tot = [...soma(noRecorte, () => 1).values()][0] || 0;
  let s;
  if (!g) {
    const quem = st.m === 'conc' ? 'os ministros de Minas e Energia assinaram' : st.m === 'todos' ? 'o governo federal liberou' : 'o DNPM e a ANM liberaram';
    s = `De ${ANO0} a ${ANO1}, ${quem} ${num(tot)} ${st.m === 'area' ? 'de garimpo de ouro' : M.curto} na Amazônia Legal.`;
    if (st.m === 'conc') {
      const mins = minis();
      if (mins[0]) s += ` Quem mais assinou foi ${mins[0].nome}, com ${nf.format(mins[0].n)}.`;
    } else {
      const top = [...G].sort((a, b) => b.ano - a.ano)[0];
      s += ` Por ano de mandato, quem mais liberou foi o ${top.g.longo}: ${num(top.ano)} por ano.`;
    }
  } else {
    const me = G.find(x => x.g.id === g.id), rank = [...G].sort((a, b) => b.ano - a.ano).findIndex(x => x.g.id === g.id) + 1;
    s = `No ${g.longo} (${periodo(g)}) saíram ${num(tot)} ${st.m === 'area' ? 'de garimpo de ouro' : M.curto} na Amazônia Legal, ${num(me.ano)} por ano.`;
    s += rank === 1 ? ' Foi o governo que mais liberou por ano desde 1995.' : ` É o ${rank}º entre os ${GOVS.length} governos desde 1995.`;
  }
  $('#lede').textContent = s;
}

/* ---------------------------------------------------------------- gráfico ano a ano com a régua de governos */
function chart() {
  const svg = $('#chart'), wrap = $('#chart-wrap');
  const W = wrap.clientWidth, narrow = W < 640;
  const H = narrow ? 250 : 330, top = 34, regua = narrow ? 50 : 54, base = H - regua;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', W); svg.setAttribute('height', H);
  const nA = ANO1 - ANO0 + 1, x = a => (a - ANO0) / nA * W;
  const xd = d => { const a = +d.slice(0, 4), t = new Date(d) - new Date(a + '-01-01'); return x(a + t / 31622400000); };
  const per = soma(() => true, r => +r[0].slice(0, 4));
  let max = 0; for (const v of per.values()) max = Math.max(max, v);
  const y = v => base - 8 - (v / (max || 1)) * (base - 8 - top);
  const bw = W / nA, g = sel();
  let h = '';
  // linhas de referência
  for (const f of [.5, 1]) {
    const yy = y(max * f);
    h += `<line class="ref" x1="0" x2="${W}" y1="${yy}" y2="${yy}"/><text class="reft" x="0" y="${yy - 5}">${num(max * f)}</text>`;
  }
  let best = ANO0;
  for (let a = ANO0; a <= ANO1; a++) if ((per.get(a) || 0) > (per.get(best) || 0)) best = a;
  for (let a = ANO0; a <= ANO1; a++) {
    const v = per.get(a) || 0;
    const on = !g || (a + '-07-01' >= g.ini && (!g.fim || a + '-07-01' < g.fim));
    const x0 = x(a) + Math.max(1, bw * .14), w = Math.max(1, bw * .72);
    h += `<rect class="bar${on ? '' : ' off'}${a === ANO1 ? ' parcial' : ''}" data-a="${a}" x="${x0}" y="${y(v)}" width="${w}" height="${Math.max(0, base - 8 - y(v))}"/>`;
    if (a === best && v) {
      const end = x0 + w / 2 > W - 60;
      h += `<text class="pico" x="${end ? x0 + w : x0 + w / 2}" y="${y(v) - 7}" text-anchor="${end ? 'end' : 'middle'}">${num(v)}</text>`;
    }
    if (a % 5 === 0 || a === ANO0) h += `<text class="ano" x="${x0 + w / 2}" y="${base + 6}" text-anchor="middle">${narrow ? "'" + String(a).slice(2) : a}</text>`;
  }
  // régua dos governos
  const ry = base + 16, rh = regua - 22;
  GOVS.forEach((G, i) => {
    const x0 = xd(G.ini), x1 = G.fim ? xd(G.fim) : x(ANO1 + 1), w = x1 - x0, on = g && g.id === G.id;
    const lab = w < 46 ? G.nome.replace(/ (\d)$/, '$1').replace('Bolsonaro', 'Bolso.').replace('Dilma2', 'D2') : G.nome;
    h += `<g class="gov${on ? ' on' : ''}${i % 2 ? ' par' : ''}" data-gov="${G.id}" tabindex="0" role="button" aria-pressed="${!!on}" aria-label="${esc(G.longo)}, ${periodo(G)}">
      <rect x="${x0 + .5}" y="${ry}" width="${w - 1}" height="${rh}"/>
      <text x="${x0 + w / 2}" y="${ry + rh / 2 + 4}" text-anchor="middle">${esc(w < 30 ? '' : lab)}</text></g>`;
  });
  svg.innerHTML = h;
  for (const el of svg.querySelectorAll('.gov')) el.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  });
  // dica ao passar
  const tip = $('#tip');
  svg.onpointermove = e => {
    const b = e.target.closest('.bar'); if (!b) { tip.hidden = true; return; }
    const a = +b.dataset.a, M = METRICS[st.m];
    const n = [...soma(r => +r[0].slice(0, 4) === a, () => 1).values()][0] || 0;
    let t = `<b>${a}${a === ANO1 ? ' (até ' + new Date(FIM + 'T12:00').toLocaleDateString('pt-BR', { month: 'short' }) + ')' : ''}</b> ${num(n)} ${st.m === 'area' ? '' : M.curto}`;
    if (st.m === 'area') { const c = ROWS.filter(r => METRICS.plg.pega(r) && +r[0].slice(0, 4) === a).length; t += ` em ${nf.format(c)} garimpos`; }
    tip.innerHTML = t; tip.hidden = false;
    const r = wrap.getBoundingClientRect(), bx = b.getBBox();
    tip.style.left = Math.min(r.width - tip.offsetWidth, Math.max(0, bx.x + bx.width / 2 - tip.offsetWidth / 2)) + 'px';
    tip.style.top = Math.max(0, bx.y - tip.offsetHeight - 12) + 'px';
  };
  svg.onpointerleave = () => { tip.hidden = true; };
  const desc = [...per.entries()].sort((a, b) => a[0] - b[0]).map(([a, v]) => `${a}: ${num(v)}`).join('; ');
  $('#chart-desc').textContent = `${METRICS[st.m].curto} por ano na Amazônia Legal. ${desc}`;
}

/* ---------------------------------------------------------------- listas */
function barras(el, itens, fmt, opts = {}) {
  const max = Math.max(...itens.map(i => i.v), 1);
  el.innerHTML = itens.map(i => `<li${i.on ? ' class="on"' : ''}${i.dim ? ' class="dim"' : ''}>
    ${i.gov ? `<button data-gov="${i.gov}" aria-pressed="${!!i.on}">` : '<div class="lin">'}
      <span class="nome">${i.nome}</span>${i.sub ? `<span class="sub">${i.sub}</span>` : ''}
      <span class="val">${fmt(i.v)}</span>
      <span class="trilho" aria-hidden="true"><i style="width:${(i.v / max * 100).toFixed(1)}%"></i></span>
    ${i.gov ? '</button>' : '</div>'}</li>`).join('') || `<li class="vazio">${opts.vazio || 'Nada neste recorte.'}</li>`;
}

function governos() {
  const G = porGov().sort((a, b) => b.ano - a.ano);
  $('#gov-sub').textContent = `${cap(METRICS[st.m].curto)} por ano de mandato. Mandatos curtos contam pela fração do ano.`;
  barras($('#gov-list'), G.map(x => ({ nome: x.g.nome, sub: `${periodo(x.g)}, ${num(x.tot)} no total`, v: x.ano, gov: x.g.id, on: st.gov === x.g.id })), v => num(v) + '/ano');
}

function minis() {
  const n = new Map();
  for (const r of ROWS) if (METRICS.conc.pega(r) && r[8] >= 0) n.set(r[8], (n.get(r[8]) || 0) + 1);
  const ini = new Map(); for (const r of ROWS) if (r[8] >= 0 && !ini.has(r[8])) ini.set(r[8], r[0]);
  return [...n.entries()].map(([i, v]) => ({ i, nome: D.ministros[i], n: v, ini: ini.get(i) })).sort((a, b) => b.n - a.n);
}

function assina() {
  const g = sel(), anm = !g || (g.fim || FIM) > '2018-12-01', dnpm = !g || g.ini < '2018-12-01';
  const orgao = dnpm && anm ? 'o DNPM (até 2018) e a ANM (desde dezembro de 2018)' : anm ? 'a ANM' : 'o DNPM';
  const t = {
    area: `<p>A Permissão de Lavra Garimpeira é dada por ${orgao}, sem passar pelo ministro. Vale por até cinco anos e pode ser renovada.</p>`,
    plg: `<p>A Permissão de Lavra Garimpeira é dada por ${orgao}, sem passar pelo ministro. Vale por até cinco anos e pode ser renovada.</p>`,
    conc: `<p>A concessão de lavra sai por portaria do Ministro de Minas e Energia, depois que ${orgao} aprova a pesquisa. Desde fevereiro de 2022 a ANM assina sozinha as de areia, cascalho, brita e argila. As de ouro continuam com o ministro.</p>`,
    todos: `<p>Concessão: portaria do Ministro de Minas e Energia. Garimpo, licenciamento e registro de extração: ${orgao}. O licenciamento também depende de licença da prefeitura.</p>`,
  }[st.m];
  $('#ass-body').innerHTML = t;
  const M = minis().filter(m => !g || (m.ini < (g.fim || '9999') && minFim(m) > g.ini));
  barras($('#min-list'), M.map(m => ({ nome: esc(m.nome), v: m.n })), v => nf.format(v), { vazio: 'Sem concessão de ouro registrada neste governo.' });
}
function minFim(m) { let f = ''; for (const r of ROWS) if (r[8] === m.i && r[0] > f) f = r[0]; return f; }

function onde() {
  const uf = soma(noRecorte, r => r[2]);
  const g = sel();
  $('#onde-sub').textContent = `${cap(METRICS[st.m].curto)}${g ? ' no ' + g.longo : ' de ' + ANO0 + ' a ' + ANO1}, por estado.`;
  barras($('#uf-list'), [...uf.entries()].filter(e => UFN[e[0]]).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ nome: UFN[k], v })), v => num(v));
  const mu = soma(noRecorte, r => r[6] + '|' + r[2]);
  barras($('#mun-list'), [...mu.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => {
    const [i, u] = k.split('|'); return { nome: esc(titulo(D.municipios[i])), sub: u, v };
  }), v => num(v));
}

function quem() {
  const M = METRICS[st.m], g = sel(), por = new Map();
  for (const r of ROWS) {
    if (!M.pega(r) || !noRecorte(r)) continue;
    const o = por.get(r[5]) || { v: 0, n: 0, p: r[7], mun: new Map() };
    o.v += M.val(r); o.n++; o.mun.set(r[6] + '|' + r[2], (o.mun.get(r[6] + '|' + r[2]) || 0) + 1);
    por.set(r[5], o);
  }
  const lista = [...por.entries()].filter(([i]) => D.titulares[i]).sort((a, b) => b[1].v - a[1].v).slice(0, 12);
  $('#quem-sub').textContent = `Quem mais recebeu ${M.curto}${g ? ' no ' + g.longo : ' de ' + ANO0 + ' a ' + ANO1}. Titular na data da publicação.`;
  barras($('#tit-list'), lista.map(([i, o]) => {
    const [mi, u] = [...o.mun.entries()].sort((a, b) => b[1] - a[1])[0][0].split('|');
    const quem = o.p === 'F' ? 'pessoa física' : 'empresa ou cooperativa';
    const extra = st.m === 'area' ? `, ${nf.format(o.n)} garimpo${o.n > 1 ? 's' : ''}` : '';
    return { nome: esc(D.titulares[i]), sub: `${quem}, ${esc(titulo(D.municipios[mi]))} (${u})${extra}`, v: o.v };
  }), v => num(v));
}

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function titulo(s) {
  return String(s || '').toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())
    .replace(/\b(De|Da|Do|Dos|Das|E)\b/g, w => w.toLowerCase()).replace(/D'o/g, "D'O");
}
