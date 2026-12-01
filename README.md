# AMAZON SENTRY

Mapa interativo do Brasil com três ameaças ambientais: **queimadas**, **desmatamento** e **garimpo**.
Dá para ver **ao vivo** (últimas 24 h), **semana**, **mês**, **ano** e a **série histórica** ano a ano,
com botão de reprodução, no estilo do Google Earth Timelapse.

Tudo roda em GitHub Actions e GitHub Pages. Os dados são baixados de fontes internacionais e
**copiados para o próprio repositório** (branch `data`), então o mapa nunca depende de uma fonte
externa estar no ar na hora da visita. Não usamos serviços do governo brasileiro.

## Fontes

| Camada | Fonte | Período | Atualização |
|---|---|---|---|
| Queimadas | [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/) (VIIRS NOAA-20/21, S-NPP, MODIS) | 2000 → hoje | a cada 3 h |
| Desmatamento (alertas) | [GLAD-L, Univ. de Maryland](https://glad.umd.edu/) (Landsat 30 m) | 2021 → hoje | diária |
| Desmatamento (anual) | [Hansen/UMD Global Forest Change](https://glad.earthengine.app/view/global-forest-change) (cobertura ≥ 30%) | 2001 → último ano publicado | anual |
| Garimpo | [Amazon Mining Watch](https://amazonminingwatch.org) (Earth Genome, Pulitzer Center, Amazon Conservation), CC BY 4.0 | 2018 → hoje (Amazônia) | semanal |
| Pistas de pouso sem registro | Candidatas do [OpenStreetMap](https://www.openstreetmap.org) (ODbL), [OurAirports](https://ourairports.com/data/) e MapBiomas; conferidas nas imagens [Sentinel-2 L2A](https://registry.opendata.aws/sentinel-2-l2a-cogs/) (Copernicus, AWS) | 2017 → hoje (antes, pela perda Hansen) | diária, em lotes |
| Imagem de fundo | Esri World Imagery; Sentinel-2 cloudless © EOX (mosaicos anuais) | 2016 → 2024 | — |

Os dados de desmatamento vêm direto do bucket público da UMD no Google Cloud Storage
(`earthenginepartners-hansen`), sem chave. Os focos vêm dos arquivos públicos de 7 dias da FIRMS.

**Limitação importante:** satélite mostra perda de floresta e áreas de garimpo, não a legalidade.
Para chamar de "ilegal" é preciso cruzar com autorizações, terras indígenas e unidades de conservação
(próxima etapa).

## Como funciona

```
pipeline/            scripts Python que baixam e agregam os dados
  fires.py           NASA FIRMS -> fires/live.json, fires/recent.json, fires/<ano>.json
  deforestation.py   GLAD-L + Hansen -> deforestation/alerts/*.json, deforestation/loss/*.json
  mining.py          Amazon Mining Watch -> mining/detections.json
  airstrips.py       pistas sem registro: candidatas + checagem no Sentinel-2 -> airstrips/airstrips.json
  sentinel2.py       leitura de janelas Sentinel-2 L2A (COGs públicos) e o detector de pistas
site/                mapa estático (MapLibre GL, sem build)
.github/workflows/   automação
scripts/data-branch.sh   guarda os dados na branch `data` (um único commit, sem crescer o repo)
```

Workflows:

- `data-fires.yml`: a cada 3 horas. Na primeira execução também preenche o histórico desde 2000.
- `data-deforestation.yml`: diário. Na primeira execução processa os alertas desde 2021 e a perda anual
  Hansen (leva perto de 1 hora). Depois só reprocessa a perda anual quando sai versão nova.
- `data-mining.yml`: semanal.
- `data-airstrips.yml`: diário. Junta as candidatas e confere no Sentinel-2 um lote por rodada (até ~4 h);
  as já conferidas ficam em cache e são revistas a cada 45 dias.
- `deploy.yml`: monta o site com os dados e publica no GitHub Pages. Roda após cada atualização.
- `ci.yml`: teste rápido do pipeline em cada pull request.

Os dados agregados usam uma grade regular (0,02° a 0,25°, conforme o período) para o navegador
carregar rápido. O formato está descrito em `pipeline/common.py`.

## Configuração (uma vez)

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
   (Em repositório privado, o GitHub Pages exige plano pago; em repositório público é grátis.)
2. Opcional: **Settings → Secrets and variables → Actions → `FIRMS_MAP_KEY`** com uma chave gratuita
   da FIRMS (<https://firms.modaps.eosdis.nasa.gov/api/map_key/>). Sem ela o mapa funciona, mas o
   começo do ano corrente só é preenchido se o arquivo anual por país da FIRMS estiver disponível.
3. Rode os workflows de dados uma vez em **Actions → (workflow) → Run workflow**, ou espere o agendamento.

## Rodar localmente

```bash
pip install -r pipeline/requirements.txt
cd pipeline
SENTRY_DATA_DIR=../site/data python fires.py live
SENTRY_DATA_DIR=../site/data python deforestation.py alerts
SENTRY_DATA_DIR=../site/data python mining.py
cd ../site && python -m http.server 8000   # abra http://localhost:8000
```

Links diretos: `?modo=history&ano=2019`, `?modo=week`, `?modo=year`.

## Próximas etapas

- Imagens Landsat desde 1985 (timelapse completo) via Google Earth Engine, quando houver uma conta de serviço.
- Cruzar com terras indígenas e unidades de conservação para destacar o que é provavelmente ilegal.
- Alertas integrados (GLAD-S2 e RADD) para detecção mais rápida em áreas nubladas.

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
o eixo é esse traçado, com um ajuste fino na imagem; água (MNDWI) não conta como pista. O popup diz se a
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

Pistas apontadas por quem usa o site (coordenadas copiadas do popup) entram em `pipeline/airstrip_reports.json`
e passam pela mesma conferência no Sentinel-2. O detector também varre a imagem em volta dos garimpos atrás de
pistas que ninguém mapeou (`SHOW_DETECTOR` em `airstrips.py`). Em 1/12/2026 conferimos na foto de alta
resolução o que a rede aprova, e das 159 pistas confirmadas 146 já estavam no mapa, no OSM ou na ANAC. Entre
as faixas que ainda não estão, mesmo no corte mais alto (97%) só 1 em 6 a 8 é pista; o resto é estrada de
terra reta em pasto. As 11 pistas novas confirmadas na foto entraram em `airstrip_reports.json` (fonte "busca
conferida a olho") e as faixas que a foto mostrou não serem pista ficam na lista `nao`. Desde 1/12/2026 o que
só a busca acha, com chance de 97% ou mais, também vai para o mapa, marcado no popup como "IA do site, ainda
não conferida a olho".
