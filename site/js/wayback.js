/* Fotos antigas da imagem nítida (Esri World Imagery Wayback).
 *
 * A Esri guarda cada versão do World Imagery desde 2014. Num lugar, a foto só muda de vez em quando; o "tilemap" de cada
 * versão diz de qual versão vem o quadrado daquele lugar, e o tamanho dele em bytes. Andando da mais nova para trás, pulando
 * direto para a versão de onde o quadrado vem, sai a lista das versões em que a foto mudou. Versões seguidas com o mesmo
 * tamanho são a mesma foto republicada e viram um grupo só. O serviço de metadados diz a data da foto, quem fez e a
 * resolução. Ele às vezes leva meio minuto para responder: a lista sai com o que já chegou e cresce depois. */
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
const pausa = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
async function metaDe(r, lng, lat, tile) {
  const q = new URLSearchParams({ f: 'json', geometry: `${lng},${lat}`, geometryType: 'esriGeometryPoint', sr: '4326',
    layers: 'visible', tolerance: '0', returnGeometry: 'false', mapExtent: limites(tile).join(','), imageDisplay: '256,256,96' });
  try {
    const a = ((await pega(`${r.meta}/identify?${q}`)).results || []).map((x) => x.attributes).find((x) => x && leData(x));
    return a ? ficha(a) : null;
  } catch { return null; }
}
/** Data de um grupo: pergunta à versão mais nova; se ela não sabe ou demora, pergunta também às outras. */
function metaDoGrupo(G, lng, lat, tile) {
  return new Promise((ok) => {
    let faltam = 0, k = 0;
    const proxima = () => {
      const r = G[k++];
      if (!r) return;
      faltam += 1;
      let andou = k >= 4;
      const adiante = () => { if (!andou) { andou = true; proxima(); } };
      metaDe(r, lng, lat, tile).then((m) => { faltam -= 1; if (m) { ok(m); andou = true; k = G.length; return; } adiante(); if (!faltam) ok(null); });
      pausa(1200).then(adiante);
    };
    proxima();
  });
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

/** Assinatura do quadrado do lugar: o relevo fino da imagem em 64 x 64, sem brilho nem cor;
 * mais a parte coberta de nuvem e se a foto é em preto e branco. */
async function olha(r, tile) {
  try {
    const q = await fetch(r.url.replace('{z}', tile.z).replace('{y}', tile.y).replace('{x}', tile.x));
    if (!q.ok) return null;
    const n = 64, g = new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(await createImageBitmap(await q.blob()), 0, 0, n, n);
    const d = g.getImageData(0, 0, n, n).data, v = new Float32Array(n * n), bloco = new Float32Array(64);
    let nuvem = 0, cor = 0;
    for (let i = 0; i < v.length; i++) {
      const [a, b, c] = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
      v[i] = 0.3 * a + 0.59 * b + 0.11 * c;
      if (Math.min(a, b, c) > 170 && Math.max(a, b, c) - Math.min(a, b, c) < 40) nuvem += 1;
      cor += Math.max(a, b, c) - Math.min(a, b, c);
      bloco[((i / n) >> 3) * 8 + ((i % n) >> 3)] += v[i] / 64;
    }
    let s2 = 0;
    for (let i = 0; i < v.length; i++) { v[i] -= bloco[((i / n) >> 3) * 8 + ((i % n) >> 3)]; s2 += v[i] * v[i]; }
    const k = 1 / Math.sqrt(s2 || 1);
    return { v: v.map((x) => x * k), nuvem: nuvem / v.length, cinza: cor / v.length < 5 };
  } catch { return null; }
}
const IGUAL = 0.95;      // a mesma foto com outra compressão dá 0,97; fotos do mesmo ano, até 0,94
const igual = (a, b) => { if (!a || !b) return false; let s = 0; for (let i = 0; i < a.v.length; i++) s += a.v[i] * b.v[i]; return s > IGUAL; };

/** Fotos diferentes no ponto, da mais velha para a mais nova. Data que chega atrasada entra na lista depois, e aoMudar() é
 * chamada; L.todas é a promessa de que não falta mais nenhuma. Foto que a Esri não sabe datar entra com a data em que foi
 * publicada (aprox), a não ser que seja repetição de outra. */
export function capturas(lng, lat, z, aoMudar) {
  // perto: o quadrado que o mapa desenha neste zoom; um nível acima, a Esri às vezes ainda mostra outra foto
  const tile = tileDe(lng, lat, z), perto = tileDe(lng, lat, Math.min(16, z + 1)), chave = `${z}/${tile.y}/${tile.x}`;
  if (!cache.has(chave)) {
    const job = (async () => {
      const V = await config();
      // pede o tilemap de várias versões de uma vez; as que caem dentro de um pulo são descartadas
      const sel = new Map(), bytes = new Map();
      const pergunta = (k) => pega(`${TILEMAP}/${V[k].rel}/${z}/${tile.y}/${tile.x}`).then((tm) => {
        if (!tm?.data?.[0]) return -1;
        const s = tm.select?.[0], j = Math.max(s ? V.findIndex((r) => r.rel === s) : k, k);
        bytes.set(j, tm.size?.[0]);
        return j;
      }, () => -1);
      const grupos = [];
      let i = 0, ultimo = null;
      while (i < V.length && grupos.length < 80) {
        if (!sel.has(i)) {
          const ks = [];
          for (let k = i; k < Math.min(V.length, i + 24); k++) if (!sel.has(k)) ks.push(k);
          (await Promise.all(ks.map(pergunta))).forEach((j, n) => sel.set(ks[n], j));
        }
        const j = sel.get(i);
        if (j < 0) break;
        const b = bytes.get(j);
        if (b && b === ultimo) grupos[grupos.length - 1].push(V[j]); else grupos.push([V[j]]);
        ultimo = b;
        i = j + 1;
      }
      const metas = grupos.map(() => undefined), vis = grupos.map(() => null), out = [];
      const monta = () => {
        const vistas = new Set(), L = [];
        const poe = (k, c) => {
          const d = c.date.toISOString().slice(0, 10);
          if (vistas.has(d)) return;            // mesma foto com outra compressão: fica a versão mais nova
          vistas.add(d);
          L.push({ ...grupos[k][0], ...c, nuvem: vis[k]?.nuvem || 0, cinza: !!vis[k]?.cinza, k });
        };
        metas.forEach((m, k) => { if (m) poe(k, m); });
        metas.forEach((m, k) => {
          if (m !== null || L.some((c) => igual(vis[k], vis[c.k]))) return;
          poe(k, { date: new Date(grupos[k][grupos[k].length - 1].rdate), who: '', res: null, aprox: true });
        });
        out.splice(0, out.length, ...L.sort((a, b) => a.date - b.date));
      };
      let entregue = false;
      out.todas = Promise.all(grupos.map(async (G, k) => {
        const [m, v] = await Promise.all([metaDoGrupo(G, lng, lat, tile), olha(G[0], perto)]);
        metas[k] = m; vis[k] = v;
        if (entregue) { monta(); aoMudar?.(); }
      }));
      out.pendente = true;
      out.todas.then(() => { out.pendente = false; if (entregue) aoMudar?.(); });
      await Promise.race([out.todas, pausa(3500)]);
      monta(); entregue = true;
      return out;
    })();
    cache.set(chave, job);
    job.catch(() => cache.delete(chave));
  }
  return cache.get(chave);
}
