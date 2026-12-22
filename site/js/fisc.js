/* Fiscalização do Ibama: onde houve auto de infração ou embargo, e o garimpo novo que ficou longe disso. */
import { $, int, esc, rola, MESES, ponto } from './util.js';
import { json, curvas } from './dados.js';
import { dados, vis } from './mapa.js';

let D = null, vez = 0;
const liga = (on) => ['fisc-area', 'fisc-linha', 'aneis'].forEach((id) => vis(id, on));
export const ym = (t) => `${MESES[(t % 100) - 1]} de ${Math.floor(t / 100)}`;
const soma = (t, n) => { const k = Math.floor(t / 100) * 12 + (t % 100) - 1 + n; return Math.floor(k / 12) * 100 + (k % 12) + 1; };
export const desde = () => D?.falta?.since;

// o dado do Ibama é mensal: "mais recente" mostra os três últimos meses, como o trimestre do garimpo
function periodo(S) {
  const M = D.mes.months, fim = M[M.length - 1];
  if (S.modo === 'tudo') return { a: M[0], b: fim, txt: `de ${ym(M[0])} a ${ym(fim)}` };
  if (S.modo === 'ano') { const a = S.ano * 100 + 1; return a > fim || S.ano * 100 + 12 < M[0] ? null : { a, b: Math.min(a + 11, fim), txt: `em ${S.ano}` }; }
  const a = soma(fim, -2);
  return { a, b: fim, txt: `de ${ym(a)} a ${ym(fim)}` };
}

export async function desenha(S) {
  const n = ++vez;
  if (!S) { liga(false); return; }
  D ||= await Promise.all(['heat', 'monthly', 'gaps'].map((k) => json(`enforcement/${k}.json`))).then(([calor, mes, falta]) => ({ calor, mes, falta }));
  if (n !== vez) return;
  const el = $('#fisc');
  if (!D.calor || !D.mes) { D = null; el.innerHTML = '<p>Os dados do Ibama não carregaram. Desligue e ligue de novo.</p>'; return; }
  const p = periodo(S), C = D.calor, [ox, oy] = C.origin, d = C.data, k = C.fields.length, ac = new Map();
  let autos = 0, emb = 0;
  if (p) for (let i = 0; i < d.length; i += k) {
    if (d[i + 2] < p.a || d[i + 2] > p.b) continue;
    const c = d[i] * 1e5 + d[i + 1];
    ac.set(c, (ac.get(c) || 0) + d[i + 3] + d[i + 4]);
    autos += d[i + 3]; emb += d[i + 4];
  }
  dados('d-fisc', curvas([...ac].map(([c, v]) => ({ x: ox + (Math.floor(c / 1e5) + 0.5) * C.cell, y: oy + ((c % 1e5) + 0.5) * C.cell, v }))));
  const F = D.falta, sem = [];
  if (F && S.modo !== 'ano') for (let i = 0; i < F.data.length; i += 4) if (!F.data[i + 3]) sem.push(ponto(F.origin[0] + (F.data[i] + 0.5) * F.cell, F.origin[1] + (F.data[i + 1] + 0.5) * F.cell, { ha: F.data[i + 2] }));
  dados('d-aneis', sem);
  liga(true);
  rola($('[data-cam="fisc"] [data-tot]'), autos + emb, int);
  painel(el, p, autos, emb, sem.length);
}

function barras(v, M, ativo) {
  const max = Math.max(...v, 1), w = 300 / v.length;
  return `<svg viewBox="0 0 300 64" preserveAspectRatio="none" aria-hidden="true">${v.map((x, i) => (x > 0 ? `<rect x="${(i * w).toFixed(1)}" y="${(64 - (x / max) * 60).toFixed(1)}" width="${(w - 0.8).toFixed(1)}" height="${((x / max) * 60).toFixed(1)}"${ativo(M[i]) ? '' : ' opacity=".32"'}/>` : '')).join('')}</svg>
    <p class="eixo">${M.map((t, i) => (t % 100 === 1 ? `<span style="left:${(i * w) / 3}%">${Math.floor(t / 100)}</span>` : '')).join('')}</p>`;
}
function painel(el, p, autos, emb, nSem) {
  const { months: T, uf, spend } = D.mes, i0 = Math.max(0, T.indexOf(202301)), M = T.slice(i0), no = (t) => p && t >= p.a && t <= p.b;
  const v = M.map((_, i) => Object.values(uf).reduce((s, u) => s + u.autos[i0 + i] + u.embargos[i0 + i], 0));
  const U = Object.entries(uf).map(([k, u]) => [k, T.reduce((s, t, i) => (no(t) ? s + u.autos[i] + u.embargos[i] : s), 0)]).sort((a, b) => b[1] - a[1]);
  const G = (spend?.ibama?.fisc_empenhado || []).slice(i0).map((x) => x / 1e6), ult = G.findLastIndex((x) => x !== 0);
  el.innerHTML = `<p>${p ? `<b>${int(autos)}</b> autos de infração e <b>${int(emb)}</b> embargos na Amazônia Legal, ${p.txt}.` : 'Sem dados do Ibama para este ano.'}</p>
    ${D.falta && nSem ? `<p class="falta"><i class="k anel"></i><span><b>${Math.round(D.falta.far_share * 100)}%</b> do garimpo aberto desde ${ym(D.falta.since)} fica a mais de 10 km de qualquer auto ou embargo. São os círculos no mapa.</span></p>` : ''}
    <h3>Autos e embargos por mês</h3><div class="graf" role="img" aria-label="Autos e embargos por mês, no máximo ${int(Math.max(...v))}">${barras(v, M, no)}</div><p class="fina">Mês com mais ações: ${ym(M[v.indexOf(Math.max(...v))])}, com ${int(Math.max(...v))}.</p>
    <h3>Por estado</h3><ol class="ufs">${U.map(([k, x]) => `<li><b>${esc(k)}</b><i style="--w:${x / (U[0][1] || 1)}"></i><span>${int(x)}</span></li>`).join('')}</ol>
    ${ult >= 0 ? `<h3>Dinheiro para fiscalizar</h3><div class="graf" role="img" aria-label="Valor empenhado por mês">${barras(G, M, () => true)}</div><p class="fina">Empenho do Ibama em controle e fiscalização ambiental, até ${ym(M[ult])}. Mês mais alto: R$ ${int(Math.max(...G))} milhões. Os meses seguintes ainda não saíram no Portal da Transparência.</p>` : ''}
    <p class="fina">Não inclui Polícia Federal, Forças Armadas nem órgãos dos estados.</p>`;
}
