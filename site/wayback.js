/* Fotos antigas da imagem nítida (Esri World Imagery Wayback).
 *
 * A Esri guarda cada versão mensal do World Imagery desde 2014. Num lugar, a foto só
 * muda de vez em quando; o "tilemap" de cada versão diz de qual versão vem o quadrado
 * daquele lugar. Andando da versão mais nova para trás, pulando direto para a versão
 * de onde o quadrado vem, sai a lista das versões em que a foto daquele lugar mudou.
 * Para cada uma, o serviço de metadados da versão diz a data da foto, quem fez e a
 * resolução. Fotos com a mesma data contam uma vez só.
 */
const WB = (() => {
  const CONFIG = 'https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json';
  const TILEMAP = 'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tilemap';
  let releases = null;          // Promise<[{ rel, rdate, url, meta }]>, da mais nova para a mais velha
  let relList = [];
  const cache = new Map();      // `${z}/${y}/${x}` -> Promise<[captura]>

  async function json(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r.json();
  }

  async function config() {
    if (!releases) {
      releases = json(CONFIG).then((doc) => Object.entries(doc).map(([k, v]) => {
        const m = /(\d{4})-(\d\d)-(\d\d)/.exec(v.itemTitle || '');
        return { rel: +k, rdate: m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : 0,
          url: v.itemURL.replace('{level}', '{z}').replace('{row}', '{y}').replace('{col}', '{x}'), meta: v.metadataLayerUrl };
      }).sort((a, b) => b.rdate - a.rdate)).then((list) => (relList = list));
      releases.catch(() => { releases = null; });
    }
    return releases;
  }

  function tileOf(lng, lat, z) {
    const n = 2 ** z, r = (lat * Math.PI) / 180;
    const x = Math.floor(((lng + 180) / 360) * n);
    const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
    return { x, y, z };
  }
  function tileBounds({ x, y, z }) {
    const n = 2 ** z;
    const lon = (i) => (i / n) * 360 - 180;
    const lat = (j) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * j) / n))) * 180) / Math.PI;
    return [lon(x), lat(y + 1), lon(x + 1), lat(y)];
  }

  function parseDate(a) {
    const t = String(a.SRC_DATE ?? '');
    if (/^\d{8}$/.test(t)) return new Date(Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8)));
    const d2 = a.SRC_DATE2;
    if (typeof d2 === 'number' && d2 > 1e11) return new Date(d2);
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(d2 ?? ''));   // m/d/aaaa
    if (m) return new Date(Date.UTC(+m[3], +m[1] - 1, +m[2]));
    return null;
  }

  async function metaOf(r, lng, lat, tile) {
    const q = new URLSearchParams({ f: 'json', geometry: `${lng},${lat}`, geometryType: 'esriGeometryPoint', sr: '4326',
      layers: 'visible', tolerance: '0', returnGeometry: 'false', mapExtent: tileBounds(tile).join(','), imageDisplay: '256,256,96' });
    try {
      const doc = await json(`${r.meta}/identify?${q}`);
      const a = (doc.results || []).map((x) => x.attributes).find((x) => x && parseDate(x));
      if (!a) return null;
      const res = parseFloat(a.SRC_RES);
      return { date: parseDate(a), who: [a.NICE_DESC, a.NICE_NAME].filter((v) => v && v !== 'Null').join(' '),
        res: Number.isFinite(res) ? res : null };
    } catch { return null; }
  }

  // capturas diferentes no ponto, da mais velha para a mais nova
  async function captures(lng, lat, z) {
    const tile = tileOf(lng, lat, z);
    const key = `${z}/${tile.y}/${tile.x}`;
    if (!cache.has(key)) {
      const job = (async () => {
        const rels = await config();
        // pede o tilemap de várias versões de uma vez (uma por uma demorava demais onde a
        // foto mudou muitas vezes); as que caem dentro de um pulo são descartadas
        const W = 10;
        const sel = new Map();   // índice -> índice da versão de onde vem o quadrado (-1: não tem)
        const ask = (k) => json(`${TILEMAP}/${rels[k].rel}/${z}/${tile.y}/${tile.x}`).then((tm) => {
          if (!tm?.data?.[0]) return -1;
          const s = tm.select?.[0];
          const j = s ? rels.findIndex((r) => r.rel === s) : k;
          return j < k ? k : j;
        }, () => -1);
        const found = [];
        let i = 0;
        while (i < rels.length && found.length < 80) {
          if (!sel.has(i)) {
            const ks = [];
            for (let k = i; k < Math.min(rels.length, i + W); k++) if (!sel.has(k)) ks.push(k);
            const js = await Promise.all(ks.map(ask));
            ks.forEach((k, n) => sel.set(k, js[n]));
          }
          const j = sel.get(i);
          if (j < 0) break;
          found.push(rels[j]);
          i = j + 1;
        }
        const metas = await Promise.all(found.map((r) => metaOf(r, lng, lat, tile)));
        const seen = new Set(), out = [];
        found.forEach((r, k) => {
          const m = metas[k];
          if (!m) return;
          const day = m.date.toISOString().slice(0, 10);
          if (seen.has(day)) return;          // mesma foto republicada: fica a versão mais nova
          seen.add(day);
          out.push({ ...r, ...m });
        });
        return out.sort((a, b) => a.date - b.date);
      })();
      cache.set(key, job);
      job.catch(() => cache.delete(key));
    }
    return cache.get(key);
  }

  // a versão mostra a foto da última mudança até ela
  function release(rel) {
    return relList.find((r) => r.rel === rel) || null;
  }

  return { config, captures, release, tileOf };
})();
