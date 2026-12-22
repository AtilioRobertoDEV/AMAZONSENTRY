/* Fotos antigas da imagem nítida (Esri World Imagery Wayback).
 *
 * A Esri guarda cada versão do World Imagery desde 2014. Num lugar, a foto só muda de vez em quando; o "tilemap" de cada
 * versão diz de qual versão vem o quadrado daquele lugar. Andando da mais nova para trás, pulando direto para a versão de
 * onde o quadrado vem, sai a lista das versões em que a foto mudou. O serviço de metadados de cada uma diz a data da foto,
 * quem fez e a resolução. Fotos com a mesma data contam uma vez só. */
const CONFIG = 'https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json';
const TILEMAP = 'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tilemap';
const ATUAL = 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer';
let versoes = null, lista = [];
const cache = new Map();

async function pega(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}

export function config() {
  if (!versoes) {
    versoes = pega(CONFIG).then((doc) => {
      lista = Object.entries(doc).map(([k, v]) => {
        const m = /(\d{4})-(\d\d)-(\d\d)/.exec(v.itemTitle || '');
        return { rel: +k, rdate: m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : 0,
          url: v.itemURL.replace('{level}', '{z}').replace('{row}', '{y}').replace('{col}', '{x}'), meta: v.metadataLayerUrl };
      }).sort((a, b) => b.rdate - a.rdate);
      return lista;
    });
    versoes.catch(() => { versoes = null; });
  }
  return versoes;
}
export const versao = (rel) => lista.find((r) => r.rel === rel) || null;

export function tileDe(lng, lat, z) {
  const n = 2 ** z, r = (lat * Math.PI) / 180;
  return { z, x: Math.floor(((lng + 180) / 360) * n), y: Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n) };
}
function limites({ x, y, z }) {
  const n = 2 ** z, lon = (i) => (i / n) * 360 - 180, la = (j) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * j) / n))) * 180) / Math.PI;
  return [lon(x), la(y + 1), lon(x + 1), la(y)];
}
function leData(a) {
  const t = String(a.SRC_DATE ?? '');
  if (/^\d{8}$/.test(t)) return new Date(Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8)));
  const d2 = a.SRC_DATE2;
  if (typeof d2 === 'number' && d2 > 1e11) return new Date(d2);
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(d2 ?? ''));   // m/d/aaaa
  return m ? new Date(Date.UTC(+m[3], +m[1] - 1, +m[2])) : null;
}
function ficha(a) {
  const res = parseFloat(a.SRC_RES);
  return { date: leData(a), who: [a.NICE_DESC, a.NICE_NAME].filter((v) => v && v !== 'Null').join(' '), res: Number.isFinite(res) ? res : null };
}
async function metaDe(r, lng, lat, tile) {
  const q = new URLSearchParams({ f: 'json', geometry: `${lng},${lat}`, geometryType: 'esriGeometryPoint', sr: '4326',
    layers: 'visible', tolerance: '0', returnGeometry: 'false', mapExtent: limites(tile).join(','), imageDisplay: '256,256,96' });
  try {
    const a = ((await pega(`${r.meta}/identify?${q}`)).results || []).map((x) => x.attributes).find((x) => x && leData(x));
    return a ? ficha(a) : null;
  } catch { return null; }
}

/** Data, autor e resolução da foto atual no centro do mapa (camadas 5 a 18 do serviço, uma por faixa de escala). */
export async function fotoAtual(map) {
  const b = map.getBounds(), c = map.getCenter(), cv = map.getCanvas();
  const q = new URLSearchParams({ f: 'json', geometry: `${c.lng},${c.lat}`, geometryType: 'esriGeometryPoint', sr: '4326',
    layers: 'visible:5,6,7,8,9,10,11,12,13,14,15,16,17,18', tolerance: '0', returnGeometry: 'false',
    mapExtent: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].join(','), imageDisplay: `${cv.clientWidth},${cv.clientHeight},96` });
  try {
    const a = ((await pega(`${ATUAL}/identify?${q}`)).results || [])[0]?.attributes;
    return a ? ficha(a) : null;
  } catch { return null; }
}

/** Fotos diferentes no ponto, da mais velha para a mais nova. */
export function capturas(lng, lat, z) {
  const tile = tileDe(lng, lat, z), chave = `${z}/${tile.y}/${tile.x}`;
  if (!cache.has(chave)) {
    const job = (async () => {
      const V = await config();
      // pede o tilemap de várias versões de uma vez; as que caem dentro de um pulo são descartadas
      const sel = new Map();
      const pergunta = (k) => pega(`${TILEMAP}/${V[k].rel}/${z}/${tile.y}/${tile.x}`).then((tm) => {
        if (!tm?.data?.[0]) return -1;
        const s = tm.select?.[0], j = s ? V.findIndex((r) => r.rel === s) : k;
        return Math.max(j, k);
      }, () => -1);
      const achadas = [];
      let i = 0;
      while (i < V.length && achadas.length < 80) {
        if (!sel.has(i)) {
          const ks = [];
          for (let k = i; k < Math.min(V.length, i + 10); k++) if (!sel.has(k)) ks.push(k);
          (await Promise.all(ks.map(pergunta))).forEach((j, n) => sel.set(ks[n], j));
        }
        const j = sel.get(i);
        if (j < 0) break;
        achadas.push(V[j]);
        i = j + 1;
      }
      const metas = await Promise.all(achadas.map((r) => metaDe(r, lng, lat, tile)));
      const vistas = new Set(), out = [];
      achadas.forEach((r, k) => {
        const m = metas[k];
        if (!m) return;
        const d = m.date.toISOString().slice(0, 10);
        if (vistas.has(d)) return;            // mesma foto republicada: fica a versão mais nova
        vistas.add(d);
        out.push({ ...r, ...m });
      });
      return out.sort((a, b) => a.date - b.date);
    })();
    cache.set(chave, job);
    job.catch(() => cache.delete(chave));
  }
  return cache.get(chave);
}
