# AMAZON SENTRY

Garimpo e pistas de pouso sem registro na Amazônia, ano a ano, vistos do satélite:
<https://atiliorobertodev.github.io/AMAZONSENTRY/>

- **Começo**: a história contada pela rolagem, do alto da Amazônia até o chão de uma pista.
- **Mapa**: garimpo ano a ano desde 2018, com ou sem autorização da ANM; pistas sem registro e a situação de
  cada uma; fiscalização do Ibama; timelapse em qualquer zoom e todas as fotos nítidas antigas de cada lugar.
- **Radar IA**: onde o garimpo deve surgir no ano que vem.
- **Quem liberou a lavra**: títulos de mineração por governo, ministro, lugar e titular, desde 1995.

O satélite mostra terra revirada e pista aberta, não a licença. "Sem registro" quer dizer que não achamos registro.

Tudo roda em GitHub Actions e GitHub Pages. Os dados são baixados das fontes e copiados para a branch `data`,
então o site não depende de uma fonte externa estar no ar na hora da visita (só as imagens de perto vêm da Esri e da EOX).

## Fontes

| O quê | Fonte | Atualização |
|---|---|---|
| Garimpo | [Amazon Mining Watch](https://amazonminingwatch.org), CC BY 4.0, conferido com Hansen, GLAD e JRC | semanal |
| Autorização e áreas protegidas | ANM (SIGMINE), WDPA/Protected Planet, FUNAI | semanal |
| Pistas de pouso | [OpenStreetMap](https://www.openstreetmap.org) (ODbL), [OurAirports](https://ourairports.com/data/), MapBiomas, ANAC; medidas no [Sentinel-2 L2A](https://registry.opendata.aws/sentinel-2-l2a-cogs/) | diária, em lotes |
| Fiscalização | Ibama (dados abertos) e Portal da Transparência | diária |
| Perda de floresta (só para o radar e a conferência) | [GLAD-L](https://glad.umd.edu/) e [Hansen/UMD](https://glad.earthengine.app/view/global-forest-change) | diária e anual |
| Quem liberou a lavra | ANM, microdados do Cadastro Mineiro | manual |
| Imagem de fundo (cor natural e infravermelho) | Copernicus Sentinel-2, mosaico próprio | manual, uma vez por ano |
| Foto de perto | Esri World Imagery e Wayback; Sentinel-2 cloudless © EOX | na hora |

## Como funciona

```
pipeline/              scripts Python que baixam e agregam os dados
  mining.py            garimpo                      legal.py           autorização e áreas protegidas
  airstrips.py         pistas de pouso              airstrip_net.py    a rede que separa pista de estrada
  enforcement.py       fiscalização do Ibama        radar.py           previsão do garimpo
  deforestation.py     perda de floresta            sentinel2.py       leitura das imagens
  infravermelho.py     mosaico da Amazônia e os quadros anuais da abertura
site/                  o site (MapLibre GL, módulos do navegador, sem build)
  js/dados.js          leitura e regras dos dados   js/mapa.js         fundos, camadas e cores
  js/abertura.js       a história                   js/painel.js       camadas, linha do tempo, radar e endereço
  js/ficha.js          detalhes de cada lugar       js/fotos.js        fotos antigas e evolução
  js/busca.js          busca e nomes no mapa        js/lavras.js       página das lavras
scripts/data-branch.sh guarda os dados na branch `data` (um único commit)
```

Refazer o mosaico da Amazônia (`pip install -r pipeline/requirements.txt pillow`, leva perto de 1 hora):

```bash
cd pipeline && for p in cenas mosaico completa tiles quadros exporta; do IR_ANO=2026 python infravermelho.py $p; done
```

## Rodar localmente

```bash
git clone --branch data --depth 1 https://github.com/AtilioRobertoDEV/AMAZONSENTRY /tmp/dados
cp -r /tmp/dados/* site/data/          # não versionar
cd site && python -m http.server 8000  # http://localhost:8000
```

Links diretos: `?modo=history&ano=2020`, `?modo=all`, `?modo=radar`, `?ver=garimpo,pistas,fiscalizacao`,
`?autorizacao=sem`, `?fundo=natural`, `?em=-7.02,-56.85,12` (latitude, longitude, zoom), `?evolucao=-56.85,-7.02`.

## Pistas de pouso sem registro

Cada candidata (OSM, OurAirports, MapBiomas) que não tem código de aeródromo é conferida no Sentinel-2:
um filtro de linha orientado procura, a até ~500 m do ponto, uma faixa reta e estreita de solo exposto com
vegetação dos dois lados, e mede o eixo (comprimento e direção). Com o eixo fixo, mede-se ano a ano quanto
da pista está limpa, na cena menos nublada de cada ano. Anos com imagem ruim (nuvem e sombra na máscara SCL,
ou névoa que deixa a vegetação bem mais apagada que nos outros anos) são ignorados. Daí saem a janela em
que a pista surgiu, a situação no último ano (em uso, perdendo uso, abandonada, reaberta) e a distância até
o garimpo mais próximo. "Sem registro" quer dizer que não achamos registro, não que a pista seja ilegal.

As pistas de aldeia e de cidade ou vila (pelo nome ou município) ficam em tipos à parte: muitas não estão
na lista da ANAC, mas são de uso público. Uma pista "de vila" a até 20 km de garimpo só fica nesse tipo se houver
sede de município perto (lista pública de sedes, kelvins/municipios-brasileiros); senão é vila garimpeira e conta
como sem registro. Os aeródromos registrados na ANAC também podem ser ligados no mapa,
com o traçado do OSM quando existe. Quando a pista está desenhada no OSM (ou tem cabeceiras no OurAirports),
o eixo é esse traçado, com um ajuste fino na imagem; água (MNDWI) não conta como pista. A ficha diz se a
pista está dentro de terra indígena (polígonos da FUNAI ou do OpenStreetMap, guardados em cache).
Prioridade: as pistas a até 20 km de garimpo ou dentro de terra indígena vêm primeiro, depois as da floresta
amazônica. As do Cerrado, do Pantanal e da transição do Mato Grosso ([ecorregiões RESOLVE 2017](https://ecoregions.appspot.com/),
CC-BY 4.0), quase sempre de fazenda, ficam escondidas no tipo "Fora da floresta".

Rede própria (`pipeline/airstrip_net.py`): cada pista confirmada na imagem é recortada do Sentinel-2 já
deitada no meio do recorte (400 m x 1,9 km, seis bandas de 10-20 m mais NDVI, água e umidade), para a rede ver
a faixa inteira, as pontas, o que continua depois delas e o entorno. São duas redes convolucionais pequenas
(uma delas compara a faixa com o que vem depois das pontas) e a chance é a média delas, nas duas imagens limpas
mais recentes. A conta roda só com numpy (`airstrip_net.npz`, ~0,5 MB); o treino (`airstrip_net_train.py`,
JAX) junta pistas e estradas, ruas, asfalto e rios do OSM, as faixas retas que o detector acha em volta de
48 mil janelas de garimpo (rotuladas pela pista conhecida embaixo) e 632 faixas conferidas na foto de alta
resolução (`pipeline/airstrip_esri.json`, que valem mais que os rótulos automáticos). Nessa conferência,
14% dos rótulos antigos feitos a olho no Sentinel-2 estavam errados. Validação por região que a rede nunca
viu (validação cruzada em três faixas de longitude): com corte de 30%, ficam 92% das pistas e passam 20% das
estradas de terra (no modelo antigo de árvores, `airstrip_model.py`, ~45%), 12% do asfalto, 6% das ruas e
nenhum rio; com corte de 10%, ficam 97% das pistas e passam 33% das estradas de terra, 23% do asfalto, 12% das
ruas e 2% dos rios. Em Kayapó e Yanomami, fora do treino, as 60 faixas que a rede dá acima de 90% são todas
pista. No mapa, uma pista sai quando a rede dá menos de 10%, ou menos de 50% e o modelo antigo também dá
menos de 30%; enquanto a rede não olhou uma pista, vale a nota do modelo antigo. Conferimos na foto as 64
pistas do mapa que a rede tira: 43 eram estrada, rio, pivô de irrigação, represa ou rua, 14 não dava para
dizer e 7 eram pista (5 delas perto de garimpo, em floresta, onde a rede ainda erra mais). Essas 7 ficam no
mapa (marcadas a olho em `airstrip_reports.json`), e 4 estradas que voltariam ficam na lista `nao` do mesmo arquivo.

Pistas apontadas por quem usa o site (coordenadas copiadas da ficha) entram em `pipeline/airstrip_reports.json`
e passam pela mesma conferência no Sentinel-2. O detector também varre a imagem em volta dos garimpos atrás de
pistas que ninguém mapeou (`SHOW_DETECTOR` em `airstrips.py`). Em 1/12/2026 conferimos na foto de alta
resolução o que a rede aprova, e das 159 pistas confirmadas 146 já estavam no mapa, no OSM ou na ANAC. Entre
as faixas que ainda não estão, mesmo no corte mais alto (97%) só 1 em 6 a 8 é pista; o resto é estrada de
terra reta em pasto. As 11 pistas novas confirmadas na foto entraram em `airstrip_reports.json` (fonte "busca
conferida a olho") e as faixas que a foto mostrou não serem pista ficam na lista `nao`. Desde 1/12/2026 o que
só a busca acha, com chance de 97% ou mais, também vai para o mapa, marcado na ficha como "IA do site, ainda
não conferida a olho".
