/* Entrada: decide a vista (abertura, mapa ou radar) e liga o que cada uma precisa. */
import { $, $$ } from './util.js';
import { carregaBase } from './dados.js';
import { map, criaCamadas } from './mapa.js';
import * as abertura from './abertura.js';

const estilo = new Promise((ok) => { if (map.isStyleLoaded()) ok(); else { map.once('style.load', ok); map.once('load', ok); } });
let vista = '', painel = null;

export async function ir(para, opc = {}) {
  if (para === vista) return;
  const antes = vista;
  vista = para;
  $$('#topo [data-ir]').forEach((b) => (b.dataset.ir === para ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  if (para === 'abertura') {
    painel?.sai();
    scrollTo(0, 0);
    document.body.dataset.vista = 'abertura';
    history.replaceState(null, '', location.pathname);
    await abertura.abre();
    return;
  }
  if (antes === 'abertura') abertura.fecha();
  document.body.dataset.tom = 'mesa';
  painel ||= await import('./painel.js');
  if (vista !== para) return;
  document.body.dataset.vista = para;
  document.body.classList.add('revelado');
  painel.entra(para, { ...opc, deAbertura: antes === 'abertura' });
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ir]');
  if (b) { ir(b.dataset.ir); return; }
  if (e.target.closest('[data-fontes]')) import('./fontes.js').then((m) => m.mostra());
});
$('#marca').addEventListener('click', (e) => { e.preventDefault(); if (vista === 'abertura') scrollTo({ top: 0, behavior: 'smooth' }); else ir('abertura'); });

await Promise.all([estilo, carregaBase()]);
criaCamadas();
// link com parâmetros do mapa vai direto para o mapa
const q = new URLSearchParams(location.search);
q.delete('debug');
await ir(q.get('modo') === 'radar' ? 'radar' : [...q.keys()].length ? 'mapa' : 'abertura', { url: q });
