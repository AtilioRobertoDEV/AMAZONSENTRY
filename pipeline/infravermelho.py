"""Mosaicos da Amazônia Legal feitos de cenas Sentinel-2 L2A sem nuvem.

São as imagens de fundo do site. Em cor natural (B04, B03, B02) é a que abre o site e a que aparece de longe no mapa. A
outra, opcional, é em infravermelho (B08, B04, B03): folha viva sai vermelha, terra nua sai clara e azulada.

    python infravermelho.py cenas        # lista as cenas menos nubladas de cada quadrícula
    python infravermelho.py mosaico      # percentil sem nuvem de cada quadrícula (~160 m), em .npz
    python infravermelho.py completa     # fecha os buracos com cenas de outros meses
    python infravermelho.py tiles        # junta, colore e corta em site/img/cor/{z}/{x}/{y}.webp
    python infravermelho.py tiles ir     # o mesmo, em infravermelho, em site/img/ir
    python infravermelho.py quadros      # recortes de 10 m, ano a ano, dos lugares da abertura
    python infravermelho.py exporta      # colore os recortes em site/img/quadros/

Só precisa rodar de novo para trocar a imagem de fundo (uma vez por ano basta).
"""
from __future__ import annotations

import json
import math
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from sentinel2 import BUCKET, PREFIX, _s3_list, _session

RAIZ = Path(__file__).resolve().parent.parent
TRAB = Path(os.environ.get("IR_TRABALHO", "/tmp/ir"))
SAIDA = RAIZ / "site" / "img"
ESTADOS = RAIZ / "site" / "data" / "base" / "estados.geojson"
AMZ = {"AC", "AM", "AP", "MA", "MT", "PA", "RO", "RR", "TO"}
RUIM = (0, 1, 3, 8, 9, 10)        # SCL: sem dado, saturado, sombra, nuvem, cirrus
BANDAS = ("B08", "B04", "B03", "B02")
LADO = 687                        # pixels da quadrícula de 110 km no nível de 160 m
ANO = int(os.environ.get("IR_ANO", "2026"))


def contorno():
    from shapely.geometry import shape
    from shapely.ops import unary_union
    fs = json.loads(ESTADOS.read_text())["features"]
    return unary_union([shape(f["geometry"]).buffer(0) for f in fs if AMZ & set(map(str, f["properties"].values()))])


def quadriculas():
    import mgrs
    from shapely.geometry import Point
    from shapely.prepared import prep
    m, area = mgrs.MGRS(), prep(contorno().buffer(0.05))
    out = set()
    x0, y0, x1, y1 = contorno().bounds
    for lon in np.arange(x0 - 0.1, x1 + 0.1, 0.12):
        for lat in np.arange(y0 - 0.1, y1 + 0.1, 0.12):
            if area.contains(Point(lon, lat)):
                out.add(m.toMGRS(lat, lon, MGRSPrecision=0))
    return sorted(out)


def cenas_do_mes(q, ano, mes):
    out = []
    for pre in _s3_list(f"{PREFIX}/{q[:-3]}/{q[-3]}/{q[-2:]}/{ano}/{mes}/"):
        sid = pre.rstrip("/").split("/")[-1]
        try:
            p = _session().get(f"{BUCKET}/{pre}{sid}.json", timeout=60).json()["properties"]
        except Exception:  # noqa: BLE001
            continue
        desl = 0 if p.get("earthsearch:boa_offset_applied") or float(p.get("s2:processing_baseline", "2")) < 4 else 1000
        out.append({"pre": pre, "nuvem": round(p.get("eo:cloud_cover", 100), 2), "vazio": round(p.get("s2:nodata_pixel_percentage", 100), 1),
                    "data": p["datetime"][:10], "desl": desl})
    return out


def cenas():
    TRAB.mkdir(parents=True, exist_ok=True)
    qs = quadriculas()
    print(len(qs), "quadrículas", flush=True)

    def uma(q):
        # a estação seca muda de lado no Equador
        secos = [6, 7, 8, 9] if q[-3] <= "M" else [8, 9, 10, 11]
        L = []
        for ano, meses in ((ANO, secos), (ANO - 1, secos + [10, 11, 12, 1, 2, 3]), (ANO - 2, secos)):
            for mes in meses:
                L += cenas_do_mes(q, ano, mes)
            bons = [c for c in L if c["nuvem"] < 8 and c["vazio"] < 60]
            if len(bons) >= 5:
                break
        L.sort(key=lambda c: c["nuvem"] + c["vazio"] * 0.25)
        return q, L[:14]

    with ThreadPoolExecutor(64) as ex:
        res = dict(ex.map(uma, qs))
    (TRAB / "cenas.json").write_text(json.dumps(res))
    pior = sorted((r[0]["nuvem"] if r else 100, q) for q, r in res.items())[-8:]
    print("mais nubladas:", pior)


def percentil(pilha, p=0.4):
    """Percentil por pixel ignorando NaN (np.nanpercentile leva minutos num quadro)."""
    a = np.sort(np.stack(pilha), axis=0)            # os NaN vão para o fim
    n = np.isfinite(a).sum(axis=0)
    k = np.round((np.maximum(n, 1) - 1) * p).astype(int)
    v = np.take_along_axis(a, k[None], axis=0)[0]
    return np.nan_to_num(v, nan=0).clip(0, 12000).astype("u2")


def ler(pre, banda):
    import rasterio
    from rasterio.enums import Resampling
    for i in range(4):
        try:
            with rasterio.open(f"/vsicurl/{BUCKET}/{pre}{banda}.tif") as ds:
                a = ds.read(1, out_shape=(LADO, LADO), resampling=Resampling.nearest)
                return a, ds.crs.to_epsg(), ds.transform.c, ds.transform.f
        except Exception:  # noqa: BLE001
            if i == 3:
                raise
    return None


def mosaico():
    todas = json.loads((TRAB / "cenas.json").read_text())
    (TRAB / "q").mkdir(exist_ok=True)

    def uma(par):
        q, L = par
        fim = TRAB / "q" / f"{q}.npz"
        if fim.exists() or not L:
            return
        pilha, georef = [], None
        limpos = np.zeros((LADO, LADO), int)
        for c in L:
            try:
                scl, epsg, x, y = ler(c["pre"], "SCL")
                bom = ~np.isin(scl, RUIM)
                if bom.mean() < 0.05:
                    continue
                b = np.stack([ler(c["pre"], k)[0] for k in BANDAS]).astype("f4") - c["desl"]
            except Exception as e:  # noqa: BLE001
                print(q, c["pre"], e, flush=True)
                continue
            bom &= b[0] > 0
            b[:, ~bom] = np.nan
            pilha.append(b)
            georef = (epsg, x, y)
            limpos += bom
            if (limpos >= 3).mean() > 0.985 and len(pilha) >= 4:
                break
        if not pilha:
            return
        # mais para o lado escuro do que a mediana: tira a névoa que a SCL deixa passar
        np.savez_compressed(fim, b=percentil(pilha), g=np.array(georef))

    with ThreadPoolExecutor(20) as ex:
        for i, _ in enumerate(ex.map(uma, todas.items())):
            if i % 50 == 0:
                print(i, "de", len(todas), flush=True)


def completa():
    """Quadrícula com buraco (borda de órbita, nuvem teimosa): busca cenas de qualquer mês até fechar."""
    def uma(f):
        z = np.load(f)
        b, g = z["b"].copy(), z["g"]
        falta = b[0] == 0
        antes = falta.mean()
        if antes < 0.004:
            return None
        q = f.stem
        vistas = {c["pre"] for c in json.loads((TRAB / "cenas.json").read_text()).get(q, [])}
        L = [c for ano in (ANO, ANO - 1, ANO - 2) for m in range(1, 13) for c in cenas_do_mes(q, ano, m) if c["pre"] not in vistas]
        L.sort(key=lambda c: c["nuvem"])
        pilha = []
        for c in L[:45]:
            try:
                scl = ler(c["pre"], "SCL")[0]
                bom = ~np.isin(scl, RUIM) & falta
                if bom.sum() < 0.05 * falta.sum():
                    continue
                n = np.stack([ler(c["pre"], k)[0] for k in BANDAS]).astype("f4") - c["desl"]
            except Exception:  # noqa: BLE001
                continue
            n[:, ~bom | (n[0] <= 0)] = np.nan
            pilha.append(n)
            if (np.isfinite(np.stack(pilha)[:, 0]).sum(0)[falta] >= 2).mean() > 0.98:
                break
        if pilha:
            v = percentil(pilha)
            b[:, falta] = v[:, falta]
            np.savez_compressed(f, b=b, g=g)
        return q, round(float(antes), 3), round(float((b[0] == 0).mean()), 3)

    with ThreadPoolExecutor(24) as ex:
        r = [x for x in ex.map(uma, sorted((TRAB / "q").glob("*.npz"))) if x]
    print(len(r), "quadrículas completadas;", sum(x[2] > 0.02 for x in r), "ainda com buraco")


# lugares da abertura: centro, largura e altura em km, metros por pixel da saída
LUGARES = {
    "munduruku": (-57.505, -6.885, 27.0, 18.0, 15.0),
    "sarare": (-59.49, -14.905, 21.0, 14.0, 12.0),
    "pista": (-63.2507, 2.3483, 4.8, 3.2, 4.0),
}


def quadros(so=None):
    """Um quadro por ano em cada lugar: percentil 40 das cenas mais limpas do ano na janela."""
    import rasterio
    from pyproj import Transformer
    from rasterio.enums import Resampling
    from rasterio.transform import from_bounds as tb
    from rasterio.vrt import WarpedVRT

    from sentinel2 import tile_of
    fim = TRAB / "quadros"
    fim.mkdir(parents=True, exist_ok=True)
    pra_merc = Transformer.from_crs(4326, 3857, always_xy=True)
    limites = {}

    def janela(pre, banda, b, w, h, res=Resampling.cubic):
        with rasterio.open(f"/vsicurl/{BUCKET}/{pre}{banda}.tif") as ds, \
                WarpedVRT(ds, crs="EPSG:3857", transform=tb(*b, w, h), width=w, height=h, resampling=res) as v:
            return v.read(1)

    def um(par):
        nome, ano = par
        lon, lat, lkm, akm, mpp = LUGARES[nome]
        destino = fim / f"{nome}-{ano}.npz"
        if destino.exists():
            return
        k = 1 / math.cos(math.radians(lat))        # metros no terreno -> metros no mercator
        cx, cy = pra_merc.transform(lon, lat)
        b = (cx - lkm * 500 * k, cy - akm * 500 * k, cx + lkm * 500 * k, cy + akm * 500 * k)
        w, h = round(lkm * 1000 / mpp), round(akm * 1000 / mpp)
        q = tile_of(lat, lon)
        L = [c for m in (range(5, 11) if lat < 0 else range(1, 13)) for c in cenas_do_mes(q, ano, m)]
        L = sorted((c for c in L if c["vazio"] < 70), key=lambda c: c["nuvem"])[:16]
        notas = []
        for c in L:
            try:
                scl = janela(c["pre"], "SCL", b, w // 4, h // 4, Resampling.nearest)
            except Exception:  # noqa: BLE001
                continue
            notas.append((float(np.isin(scl, RUIM).mean()), c))
        notas.sort(key=lambda t: t[0])
        pilha = []
        for ruim, c in notas[:4]:
            if ruim > 0.5 or (pilha and ruim > 0.12):
                continue
            scl = janela(c["pre"], "SCL", b, w, h, Resampling.nearest)
            a = np.stack([janela(c["pre"], k2, b, w, h) for k2 in BANDAS]).astype("f4") - c["desl"]
            a[:, np.isin(scl, RUIM)] = np.nan
            pilha.append(a)
        print(nome, ano, [(round(r, 3), c["data"]) for r, c in notas[:4]], flush=True)
        if not pilha:
            return
        np.savez_compressed(destino, b=percentil(pilha), lim=np.array(b),
                            data=notas[0][1]["data"])

    with ThreadPoolExecutor(8) as ex:
        list(ex.map(um, [(n, a) for n in LUGARES if not so or n == so for a in range(2017, ANO + 1)]))


# ------------------------------------------------------------------ cor e tiles
def _curva(x, pts):
    xs, ys = zip(*pts)
    return np.interp(x, xs, ys)


def cor(b, desl_nir=0.0):
    """Reflectância (NIR, vermelho, verde) x 10000 -> RGB. A copa fica vinho, a terra aberta azul-clara."""
    n, r, g = (b[i].astype("f4") / 10000 for i in range(3))
    n = n + desl_nir
    R = _curva(n, [(0, 0.05), (0.05, 0.10), (0.12, 0.19), (0.19, 0.29), (0.25, 0.44), (0.30, 0.60), (0.36, 0.79), (0.45, 0.93), (0.6, 1)])
    G = _curva(r, [(0, 0.02), (0.012, 0.03), (0.025, 0.075), (0.045, 0.17), (0.08, 0.38), (0.14, 0.66), (0.22, 0.86), (0.35, 1)])
    B = _curva(g, [(0, 0.05), (0.02, 0.10), (0.035, 0.19), (0.05, 0.28), (0.08, 0.48), (0.12, 0.72), (0.2, 0.90), (0.32, 1)])
    return np.stack([R, G, B], -1).clip(0, 1)


def natural(b):
    """Reflectância (NIR, vermelho, verde, azul) x 10000 -> RGB em cor natural, com a sombra da copa aberta."""
    r, g, a = (b[i].astype("f4") / 10000 for i in (1, 2, 3))
    R = _curva(r, [(0, 0.04), (0.015, 0.13), (0.03, 0.22), (0.05, 0.33), (0.09, 0.50), (0.15, 0.70), (0.24, 0.87), (0.4, 1)])
    G = _curva(g, [(0, 0.04), (0.02, 0.14), (0.035, 0.25), (0.05, 0.345), (0.09, 0.53), (0.14, 0.69), (0.22, 0.86), (0.36, 1)])
    B = _curva(a, [(0, 0.05), (0.012, 0.11), (0.025, 0.19), (0.04, 0.26), (0.07, 0.41), (0.12, 0.60), (0.2, 0.82), (0.32, 1)])
    return np.stack([R, G, B], -1).clip(0, 1)


def sem_faixas(img, dentro, res, fino=11, largo=210):
    """Tira as emendas: a mesma mata sai mais clara de um lado da passagem do satélite que do outro, e muda de mês em mês.

    Mede o tom da mata fechada em volta de cada ponto (~11 km) e o da região (~210 km), e subtrai a diferença. O que não é
    mata (rio, campo, terra aberta) só acompanha a mata vizinha; onde não há mata, nada muda."""
    from scipy import ndimage as ndi
    k = 8
    H, W = img.shape[1] // k * k, img.shape[2] // k * k
    red = img[:, :H, :W].reshape(len(img), H // k, k, W // k, k).mean((2, 4))
    ok = dentro[:H, :W].reshape(H // k, k, W // k, k).mean((1, 3)) > 0.95
    mata = (ok & (red[1] < 450) & (red[0] > 1700)).astype("f4")
    km = 1000 / (res * k)
    mf, ml = (ndi.gaussian_filter(mata, s * km, truncate=3) for s in (fino, largo))
    cx = (np.arange(W) + 0.5) / k - 0.5
    for i in range(len(img)):
        v = red[i] * mata
        d = ndi.gaussian_filter(v, fino * km, truncate=3) / np.maximum(mf, 1e-3) - ndi.gaussian_filter(v, largo * km, truncate=3) / np.maximum(ml, 1e-3)
        d *= np.clip((mf - 0.04) / 0.2, 0, 1)
        for j in range(0, H, 512):
            y = ((np.arange(j, min(j + 512, H)) + 0.5) / k - 0.5).clip(0, H // k - 1)
            y0 = np.minimum(y.astype(int), H // k - 2)
            t = (y - y0)[:, None]
            lin = d[y0] * (1 - t) + d[y0 + 1] * t
            for n in range(len(y)):
                img[i, j + n, :W] = np.maximum(img[i, j + n, :W] - np.interp(cx, np.arange(W // k), lin[n]), 1)
    return img


ZMAX = 8              # tiles de 512 px: mesmo detalhe do zoom 9 de 256 px (~300 m por pixel)
TILE = 512


def tiles(qual="natural"):
    pinta, saida = {"natural": (natural, SAIDA / "cor"), "ir": (cor, SAIDA / "ir")}[qual]
    from PIL import Image
    from rasterio.features import rasterize
    from rasterio.transform import Affine, from_origin
    from rasterio.warp import Resampling, reproject, transform_bounds, transform_geom
    area = contorno()
    x0, y0, x1, y1 = transform_bounds(4326, 3857, *area.bounds)
    M = 20037508.342789244
    res = 2 * M / (TILE * 2 ** ZMAX)
    lado = TILE * res
    tx0, tx1 = int((x0 + M) // lado), int((x1 + M) // lado)
    ty0, ty1 = int((M - y1) // lado), int((M - y0) // lado)
    base = 4               # a pirâmide encaixa até dois níveis acima; os outros ganham margem no fim
    tx0, ty0 = tx0 // base * base, ty0 // base * base
    tx1, ty1 = (tx1 // base + 1) * base - 1, (ty1 // base + 1) * base - 1
    W, H = (tx1 - tx0 + 1) * TILE, (ty1 - ty0 + 1) * TILE
    ox, oy = tx0 * lado - M, M - ty0 * lado
    print("grade", W, H, "tiles", tx0, tx1, ty0, ty1, flush=True)
    soma, peso = np.zeros((len(BANDAS), H, W), "f4"), np.zeros((H, W), "f4")
    rampa = np.minimum(np.arange(LADO) + 1, LADO - np.arange(LADO)).astype("f4").clip(0, 60) / 60
    pena = np.minimum.outer(rampa, rampa) ** 1.5
    for f in sorted((TRAB / "q").glob("*.npz")):
        z = np.load(f)
        epsg, x, y = (int(v) for v in z["g"])
        px = 109800 / LADO
        tr = Affine(px, 0, x, 0, -px, y)
        b = z["b"].astype("f4")
        w = pena * (b[0] > 0)
        l, bt, r, t = transform_bounds(epsg, 3857, x, y - 109800, x + 109800, y)
        c0, c1 = max(0, int((l - ox) / res)), min(W, int((r - ox) / res) + 2)
        l0, l1 = max(0, int((oy - t) / res)), min(H, int((oy - bt) / res) + 2)
        if c1 <= c0 or l1 <= l0:
            continue
        dt = from_origin(ox + c0 * res, oy - l0 * res, res, res)
        alvo = np.zeros((len(BANDAS) + 1, l1 - l0, c1 - c0), "f4")
        reproject(np.concatenate([b * w, w[None]]), alvo, src_transform=tr, src_crs=epsg, dst_transform=dt, dst_crs=3857,
                  resampling=Resampling.bilinear)
        soma[:, l0:l1, c0:c1] += alvo[:-1]
        peso[l0:l1, c0:c1] += alvo[-1]
    soma /= np.maximum(peso, 1e-4)
    geom = transform_geom(4326, 3857, area.__geo_interface__)
    dentro = rasterize([geom], (H, W), transform=from_origin(ox, oy, res, res), dtype="uint8")
    soma = sem_faixas(soma, dentro, res)
    img = np.zeros((H, W, 4), "u1")
    for i in range(0, H, 1024):
        img[i:i + 1024, :, :3] = (pinta(soma[:, i:i + 1024]) * 255).astype("u1")
    img[..., 3] = 255 * ((dentro > 0) & (peso > 1e-3))
    del soma, peso
    img[img[..., 3] == 0] = 0
    pil = Image.fromarray(img, "RGBA")
    del img
    total = 0
    for z in range(ZMAX, 2, -1):
        if z < ZMAX:
            # margem para começar e terminar em tile par, depois metade do tamanho
            mx, my = tx0 % 2, ty0 % 2
            nx, ny = pil.width // TILE + mx, pil.height // TILE + my
            if mx or my or nx % 2 or ny % 2:
                cheio = Image.new("RGBA", ((nx + nx % 2) * TILE, (ny + ny % 2) * TILE))
                cheio.paste(pil, (mx * TILE, my * TILE))
                pil = cheio
            tx0, ty0 = tx0 // 2, ty0 // 2
            pil = pil.resize((pil.width // 2, pil.height // 2), Image.BOX)
        for i in range(pil.width // TILE):
            for j in range(pil.height // TILE):
                t = pil.crop((i * TILE, j * TILE, (i + 1) * TILE, (j + 1) * TILE))
                p = saida / str(z) / str(tx0 + i) / f"{ty0 + j}.webp"
                p.parent.mkdir(parents=True, exist_ok=True)
                if t.getextrema()[3][1] == 0:
                    t = Image.new("RGBA", (1, 1))       # fora da Amazônia: evita um 404 por tile
                    t.save(p, lossless=True)
                else:
                    t.save(p, quality=74 if z == ZMAX else 82, method=4)
                total += p.stat().st_size
        print("nível", z, round(total / 1e6, 1), "MB", flush=True)


def exporta():
    """Quadros coloridos em site/img/quadros, com a borda desfeita para casar com o mosaico."""
    from PIL import Image
    from pyproj import Transformer
    fim = RAIZ / "site" / "img" / "quadros"
    fim.mkdir(parents=True, exist_ok=True)
    volta = Transformer.from_crs(3857, 4326, always_xy=True)
    doc = {}
    for nome in LUGARES:
        zs = {int(f.stem.split("-")[-1]): np.load(f) for f in sorted((TRAB / "quadros").glob(f"{nome}-*.npz"))}
        # iguala a mata de um ano para o outro (sol e ar mudam), senão a sequência pisca
        med = {a: [np.median(z["b"][i][z["b"][i] > 0]) for i in range(len(BANDAS))] for a, z in zs.items()}
        alvo = [np.median([m[i] for m in med.values()]) for i in range(len(BANDAS))]
        anos = []
        for a, z in zs.items():
            b = z["b"].astype("f4")
            falta = b[0] == 0
            for i in range(len(BANDAS)):
                b[i] = b[i] * (alvo[i] / med[a][i]) if i == 0 else b[i] + (alvo[i] - med[a][i])
            rgb = (natural(b) * 255).astype("u1")
            h, w = falta.shape
            e = 0.10
            rx = np.minimum(np.arange(w) + 0.5, w - np.arange(w) - 0.5) / (w * e)
            ry = np.minimum(np.arange(h) + 0.5, h - np.arange(h) - 0.5) / (h * e * w / h)
            m = np.minimum.outer(ry, rx).clip(0, 1)
            m = m * m * (3 - 2 * m) * ~falta
            im = Image.fromarray(np.dstack([rgb, (m * 255).astype("u1")]), "RGBA")
            im.save(fim / f"{nome}-{a}.webp", quality=76, method=5)
            anos.append({"ano": a, "data": str(z["data"])})
        x0, y0, x1, y1 = zs[min(zs)]["lim"]
        l, bt = volta.transform(x0, y0)
        r, t = volta.transform(x1, y1)
        doc[nome] = {"lim": [round(v, 5) for v in (l, bt, r, t)], "anos": anos}
    (fim / "quadros.json").write_text(json.dumps(doc))


if __name__ == "__main__":
    {"cenas": cenas, "mosaico": mosaico, "completa": completa, "tiles": tiles, "quadros": quadros, "exporta": exporta}[sys.argv[1]](*sys.argv[2:])
