/* Fontes e limites: de onde vem cada coisa e o que ela não diz. */
import { $ } from './util.js';
const G = 'https://github.com/AtilioRobertoDEV/AMAZONSENTRY';
export function mostra() {
  const d = $('#fontes');
  if (!d.firstChild) {
    d.innerHTML = `<div class="folha"><button class="fecha" data-fecha aria-label="Fechar"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16"/></svg></button><div class="rolo">
    <h2 id="fontes-h">Fontes e limites</h2>
    <p class="forte">O satélite vê terra revirada e pista aberta. Não vê licença. Saber se um lugar é ilegal exige conferir a autorização e, muitas vezes, ir até lá.</p>
    <h3>Garimpo</h3><p>Amazon Mining Watch (Earth Genome, Pulitzer Center e Amazon Conservation), bacia amazônica, de 2018 em diante, CC BY 4.0. Cada detecção é conferida com a perda de floresta (Hansen/UMD), os alertas GLAD e a água do JRC. Sai o que cai em floresta intacta sem sinal de abertura. Garimpo que já existia antes de ser detectado volta para o ano em que surgiu. Draga em rio conta: é garimpo de verdade.</p>
    <h3>Autorização</h3><p>Cada garimpo é cruzado com os processos da ANM (SIGMINE) e com terras indígenas e unidades de conservação (WDPA/Protected Planet, ou FUNAI quando falta). "Com autorização" é ter concessão de lavra, lavra garimpeira, licenciamento ou registro de extração, fora de terra indígena e de proteção integral. Área em disponibilidade conta como sem título. A licença ambiental não é conferida.</p>
    <h3>Pistas de pouso</h3><p>As candidatas vêm do OpenStreetMap, do OurAirports, do MapBiomas, de quem usa o site e de uma busca nossa em volta dos garimpos, na Amazônia Legal. Um modelo próprio olha cada uma em seis bandas do Sentinel-2 e tira as que parecem estrada ou rio. Depois medimos, ano a ano desde 2017, quanto da pista está limpa. Ano com imagem ruim é ignorado. Antes de 2017, a data vem da perda de floresta no traço.</p>
    <p>"Sem registro" quer dizer que não achamos a pista no cadastro da ANAC, não que ela seja ilegal. Pistas de aldeia, de cidade ou vila e as registradas ficam em tipos separados. As do Cerrado, do Pantanal e da transição de Mato Grosso, quase sempre de fazenda, ficam em "Fora da floresta" (ecorregiões RESOLVE 2017).</p>
    <h3>Pistas bombardeadas</h3><p>A contagem é a oficial da Operação Catrimani II, na Terra Yanomami, como saiu na imprensa. As posições não são públicas, por isso ficam fora do mapa.</p>
    <h3>Fiscalização</h3><p>Autos de infração e embargos dos dados abertos do Ibama. Gastos do Portal da Transparência. Polícia Federal, Forças Armadas e estados não entram.</p>
    <h3>Radar IA</h3><p>Modelo próprio, treinado com o garimpo que surgiu em cada ano e com a floresta em volta. Dá uma chance para cada quadro de 11 km. É uma lista de onde olhar primeiro, não uma prova.</p>
    <h3>Imagens</h3><p>De longe, a Amazônia em cor natural é um mosaico nosso das imagens Copernicus Sentinel-2 de 2026, sem nuvem. O fundo infravermelho vem das mesmas imagens: nele, folha viva aparece em vermelho. Alguns quadros, onde só havia nuvem, usam o ano anterior. De perto entra a foto da Esri World Imagery, com as versões antigas do Esri Wayback desde 2014; data, fornecedor e resolução vêm da própria Esri. Os mosaicos anuais são Sentinel-2 cloudless, da EOX. Nomes de cidades: GeoNames, CC BY 4.0.</p>
    <h3>Quem liberou a lavra</h3><p>Datas de outorga dos microdados da ANM, separadas por governo e ministro.</p>
    <p>Os dados ficam guardados neste site e são refeitos sozinhos: garimpo e autorização toda semana, pistas e fiscalização todo dia. O código é aberto e <a href="${G}" target="_blank" rel="noopener">está no GitHub</a>. Achou um erro? <a href="${G}/issues" target="_blank" rel="noopener">Avise lá</a>.</p></div></div>`;
    d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-fecha]')) d.close(); });
  }
  d.showModal();
  $('.rolo', d).scrollTop = 0;
}
