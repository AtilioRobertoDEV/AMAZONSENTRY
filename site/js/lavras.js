/* Quem liberou a lavra: títulos de lavra na Amazônia Legal por ano, governo, ministro, lugar e titular.
 * Dados: data/lavras/titulos.json, dos microdados do Cadastro Mineiro da ANM. Linha: [data, tipo, uf, ouro, área ha, titular,
 * município, pessoa F/J, ministro]. Tipos: 0 concessão, 1 garimpo (PLG), 2 PLG renovada, 3 licenciamento, 4 registro de extração. */
import { $, $$, esc, cap, int, num, calmo, MESES } from './util.js';

// entalhe: o código na borda da chapa, um por governo, como no filme em folha (v = triângulo, q = quadrado)
const GOV = [
  ['fhc1', 'FHC 1', 'primeiro governo FHC', '1995-01-01', '1999-01-01', 'v'], ['fhc2', 'FHC 2', 'segundo governo FHC', '1999-01-01', '2003-01-01', 'vv'],
  ['lula1', 'Lula 1', 'primeiro governo Lula', '2003-01-01', '2007-01-01', 'q'], ['lula2', 'Lula 2', 'segundo governo Lula', '2007-01-01', '2011-01-01', 'qq'],
  ['dilma1', 'Dilma 1', 'primeiro governo Dilma', '2011-01-01', '2015-01-01', 'vq'], ['dilma2', 'Dilma 2', 'segundo governo Dilma', '2015-01-01', '2016-05-12', 'q'],
  ['temer', 'Temer', 'governo Temer', '2016-05-12', '2019-01-01', 'vvv'], ['bolso', 'Bolsonaro', 'governo Bolsonaro', '2019-01-01', '2023-01-01', 'qv'],
  ['lula3', 'Lula 3', 'terceiro governo Lula', '2023-01-01', null, 'qqq'],
].map(([id, nome, longo, ini, fim, e]) => ({ id, nome, longo, ini, fim, e }));
const UF = { AC: 'Acre', AM: 'Amazonas', AP: 'Amapá', MA: 'Maranhão', MT: 'Mato Grosso', PA: 'Pará', RO: 'Rondônia', RR: 'Roraima', TO: 'Tocantins' };
const CONTA = {
  area: { pega: (r) => r[1] === 1 && r[3], val: (r) => r[4], nome: 'hectares de garimpo de ouro' }, plg: { pega: (r) => r[1] === 1 && r[3], val: () => 1, nome: 'garimpos de ouro' },
  conc: { pega: (r) => r[1] === 0 && r[3], val: () => 1, nome: 'concessões de lavra de ouro' }, todos: { pega: (r) => r[1] !== 2, val: () => 1, nome: 'títulos de lavra' },
};
const st = { m: 'area', gov: null };
let D, T, FIM;

const um = (v) => num(Math.round(v * 10) / 10);
function valor(v) {
  if (st.m !== 'area') return v > 0 && v < 10 && v % 1 ? um(v) : int(v);
  return v >= 1e6 ? `${um(v / 1e6)} ${v >= 2e6 ? 'milhões' : 'milhão'} de ha` : v >= 1e3 ? `${um(v / 1e3)} mil ha` : `${int(v)} ha`;
}
const anos = (g) => (new Date(g.fim || FIM) - new Date(g.ini)) / 31557600000;
const anoFim = (g) => (g.fim ? +g.fim.slice(0, 4) - (g.fim.slice(5) === '01-01' ? 1 : 0) : +FIM.slice(0, 4));
const periodo = (g) => { const a = +g.ini.slice(0, 4), b = anoFim(g); return a === b ? `${a}` : `${a} a ${b}`; };
const sel = () => GOV.find((g) => g.id === st.gov) || null;
const no = (r) => !st.gov || r.g === st.gov;
const desde = () => { const g = sel(); return g ? `no ${g.longo}` : `de 1995 a ${FIM.slice(0, 4)}`; };
function soma(filtro, chave) {
  const M = CONTA[st.m], m = new Map();
  for (const r of T) if (M.pega(r) && filtro(r)) { const k = chave(r); m.set(k, (m.get(k) || 0) + M.val(r)); }
  return m;
}
function ministros() {
  const m = new Map();
  for (const r of T) {
    if (r[8] < 0 || r[8] == null) continue;
    const o = m.get(r[8]) || { nome: D.ministros[r[8]], v: 0, govs: new Set() };
    if (CONTA.conc.pega(r)) { if (no(r)) o.v += 1; o.govs.add(r.g); }
    m.set(r[8], o);
  }
  return [...m.values()].filter((o) => o.v).sort((a, b) => b.v - a.v);
}

// ------------------------------------------------------------------ as chapas: uma por governo, da largura do mandato
function entalhes(e) {
  let x = 9; const p = [];
  for (const c of e) { if (c === 'v') { p.push(`${x}px 0, ${x + 6}px 8px, ${x + 12}px 0`); x += 17; } else { p.push(`${x}px 0, ${x}px 7px, ${x + 11}px 7px, ${x + 11}px 0`); x += 16; } }
  return `polygon(0 0, ${p.join(', ')}, 100% 0, 100% 100%, 0 100%)`;
}
function chapas() {
  const m = soma(() => true, (r) => `${r.g} ${r[0].slice(0, 4)}`), max = Math.max(...m.values(), 1), pico = [...m].sort((a, b) => b[1] - a[1])[0];
  const box = $('#chapas');
  if (!box.firstChild) {
    box.innerHTML = GOV.map((g, i) => { const L = []; for (let a = +g.ini.slice(0, 4); a <= anoFim(g); a++) L.push(a);
      const parte = (a) => Math.max(0.12, (Math.min(new Date(`${a + 1}-01-01`), new Date(g.fim || `${+FIM.slice(0, 4) + 1}-01-01`)) - Math.max(new Date(`${a}-01-01`), new Date(g.ini))) / 31557600000);
      return `<button class="chapa" data-gov="${g.id}" style="flex-grow:${L.reduce((s, a) => s + parte(a), 0)};--e:${entalhes(g.e)};--d:${i * 70}ms"><span class="barras">${L.map((a) => `<span data-a="${a}" style="flex-grow:${parte(a)}"><b></b><i></i><em>${String(a).slice(2)}</em></span>`).join('')}</span><span class="rot">${g.nome}</span></button>`; }).join('');
  }
  for (const g of GOV) {
    const b = $(`[data-gov="${g.id}"]`, box);
    b.setAttribute('aria-pressed', st.gov === g.id);
    b.setAttribute('aria-label', `${cap(g.longo)}, ${periodo(g)}`);
    for (const c of $$('[data-a]', b)) {
      const v = m.get(`${g.id} ${c.dataset.a}`) || 0;
      c.title = `${c.dataset.a}${g.fim ? '' : +c.dataset.a === +FIM.slice(0, 4) ? ` até ${MESES[+FIM.slice(5, 7) - 1]}` : ''}: ${valor(v)}`;
      $('i', c).style.setProperty('--h', v / max);
      $('b', c).textContent = pico && pico[0] === `${g.id} ${c.dataset.a}` ? valor(v) : '';
    }
  }
  box.classList.toggle('escolhido', !!st.gov);
}

// ------------------------------------------------------------------ frase e listas
function frase() {
  const g = sel(), M = CONTA[st.m], t = [...soma(no, () => 1).values()][0] || 0, que = st.m === 'area' ? 'de garimpo de ouro' : M.nome;
  const G = GOV.map((x) => ({ x, v: ([...soma((r) => r.g === x.id, () => 1).values()][0] || 0) / anos(x) })).sort((a, b) => b.v - a.v);
  if (g) {
    const i = G.findIndex((o) => o.x === g);
    return `No ${g.longo}, ${periodo(g)}, saíram <b>${valor(t)}</b> ${que}, ${valor(G[i].v)} por ano. ${i ? `É o ${i + 1}º entre os ${GOV.length} governos desde 1995.` : 'Foi o que mais liberou por ano desde 1995.'}`;
  }
  const quem = { conc: 'Os ministros de Minas e Energia assinaram', todos: 'O governo federal liberou' }[st.m] || 'O DNPM e a ANM liberaram', mi = ministros()[0];
  return `${quem} <b>${valor(t)}</b> ${que} na Amazônia Legal desde 1995. ${st.m === 'conc' && mi ? `Quem mais assinou foi ${esc(mi.nome)}, com ${int(mi.v)}.` : `Por ano de mandato, quem mais liberou foi o ${G[0].x.longo}: ${valor(G[0].v)} por ano.`}`;
}
function lista(id, L, fmt = valor, vazio = 'Nada neste recorte.') {
  const max = Math.max(...L.map((o) => o.v), 1);
  $(id).innerHTML = L.map((o) => { const t = o.gov ? 'button' : 'div';
    return `<li><${t}${o.gov ? ` data-gov="${o.gov}" aria-pressed="${st.gov === o.gov}"` : ''}><span>${o.nome}${o.sub ? `<small>${o.sub}</small>` : ''}</span><b>${fmt(o.v)}</b><i style="--w:${o.v / max}"></i></${t}></li>`; }).join('') || `<li class="fina">${vazio}</li>`;
}
const titulo = (s) => String(s || '').toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()).replace(/\b(De|Da|Do|Dos|Das|E)\b/g, (w) => w.toLowerCase());
// a ANM publica quase tudo em maiúsculas; a sigla depois do traço continua como está
const empresa = (s) => (s === s.toUpperCase() ? s.split(' - ').map((p, i) => (i && !p.includes(' ') ? p : titulo(p).replace(/\bLtda\b/g, 'Ltda').replace(/\bS([./]?)a\b/g, 'S$1A'))).join(' - ') : s);
function desenha() {
  const g = sel(), M = CONTA[st.m];
  for (const b of $$('#conta button')) b.setAttribute('aria-pressed', b.dataset.m === st.m);
  const q = new URLSearchParams(); if (st.m !== 'area') q.set('m', st.m); if (st.gov) q.set('gov', st.gov);
  history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : ''));
  chapas(); $('#lede').innerHTML = frase(); $('#limpa').hidden = !g;
  const tg = soma(() => true, (r) => r.g);
  $('#gov-sub').textContent = `${cap(M.nome)} por ano de mandato. Mandato curto conta pela fração do ano.`;
  lista('#gov-list', GOV.map((x) => ({ nome: x.nome, sub: `${periodo(x)}, ${valor(tg.get(x.id) || 0)} no total`, v: (tg.get(x.id) || 0) / anos(x), gov: x.id })).sort((a, b) => b.v - a.v), (v) => `${valor(v)} por ano`);
  const anm = !g || (g.fim || FIM) > '2018-12-01', dn = !g || g.ini < '2018-12-01', org = dn && anm ? 'o DNPM, até 2018, e a ANM, desde dezembro de 2018' : anm ? 'a ANM' : 'o DNPM';
  $('#ass').innerHTML = { conc: `A concessão sai por portaria do Ministro de Minas e Energia, depois que o órgão de mineração (${org}) aprova a pesquisa. Desde fevereiro de 2022 a ANM assina sozinha as de areia, cascalho, brita e argila. As de ouro continuam com o ministro.`,
    todos: `Concessão: portaria do Ministro de Minas e Energia. Garimpo, licenciamento e registro de extração: ${org}. O licenciamento também depende de licença da prefeitura.` }[st.m]
    || `Quem dá a Permissão de Lavra Garimpeira é ${org}, sem passar pelo ministro. Vale por até cinco anos e pode ser renovada.`;
  lista('#min-list', ministros().map((o) => ({ nome: esc(o.nome), v: o.v })), int, 'Sem concessão de ouro registrada neste governo.');
  $('#onde-sub').textContent = `${cap(M.nome)}, ${desde()}.`;
  lista('#uf-list', [...soma(no, (r) => r[2])].filter(([k]) => UF[k]).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ nome: UF[k], v })));
  lista('#mun-list', [...soma(no, (r) => `${r[6]}|${r[2]}`)].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => { const [i, u] = k.split('|'); return { nome: `${esc(titulo(D.municipios[i]))}, ${u}`, v }; }));
  const P = new Map();
  for (const r of T) if (M.pega(r) && no(r)) { const o = P.get(r[5]) || { v: 0, n: 0, p: r[7], mu: new Map() }, k = `${r[6]}|${r[2]}`; o.v += M.val(r); o.n += 1; o.mu.set(k, (o.mu.get(k) || 0) + 1); P.set(r[5], o); }
  $('#quem-sub').textContent = `Quem mais recebeu ${M.nome}, ${desde()}. Titular na data da publicação.`;
  lista('#tit-list', [...P].filter(([i]) => D.titulares[i]).sort((a, b) => b[1].v - a[1].v).slice(0, 12).map(([i, o]) => { const [mi, u] = [...o.mu].sort((a, b) => b[1] - a[1])[0][0].split('|');
    return { nome: esc(empresa(D.titulares[i])), sub: `${o.p === 'F' ? 'pessoa física' : 'empresa ou cooperativa'}, ${esc(titulo(D.municipios[mi]))}, ${u}${st.m === 'area' ? `, ${int(o.n)} garimpo${o.n > 1 ? 's' : ''}` : ''}`, v: o.v }; }));
}

document.addEventListener('click', (e) => {
  const m = e.target.closest('[data-m]'), g = e.target.closest('[data-gov]');
  if (m) st.m = m.dataset.m; else if (g) st.gov = st.gov === g.dataset.gov ? null : g.dataset.gov; else if (e.target.closest('#limpa')) st.gov = null; else return;
  desenha();
  if (g?.closest('#gov-list')) $('#chapas').scrollIntoView({ block: 'center', behavior: calmo ? 'auto' : 'smooth' });
});
try {
  D = await fetch('data/lavras/titulos.json').then((r) => r.json());
  T = D.t; FIM = T[T.length - 1][0];
  for (const r of T) r.g = GOV.find((g) => r[0] >= g.ini && (!g.fim || r[0] < g.fim))?.id;
  $('#atual').textContent = `baixados em ${new Date(`${D.atualizado}T12:00:00`).toLocaleDateString('pt-BR')}`;
  const q = new URLSearchParams(location.search);
  if (CONTA[q.get('m')]) st.m = q.get('m');
  if (GOV.some((g) => g.id === q.get('gov'))) st.gov = q.get('gov');
  desenha();
  document.body.classList.add('pronta');
  const cx = $('#chapas'); if (cx.scrollWidth > cx.clientWidth) cx.scrollLeft = cx.scrollWidth;
} catch (e) { console.error(e); $('#lede').textContent = 'Não deu para carregar os títulos da ANM. Recarregue a página.'; }
