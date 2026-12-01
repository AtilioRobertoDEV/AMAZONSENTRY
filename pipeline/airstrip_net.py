"""Rede neural pequena que olha a "foto" inteira de uma faixa reta no Sentinel-2 e diz
se é pista de pouso.

A faixa (cabeceiras conhecidas ou achadas pelo detector) é recortada da cena girada,
deitada no meio do recorte: 64 linhas x 240 colunas de 10 m (640 m x 2,4 km), com as
6 bandas de 10-20 m. A rede vê a faixa inteira, as pontas, o que continua depois delas
e o entorno (cavas, água, estrada que segue). Um canal extra marca onde está a faixa.

O modelo treinado fica em airstrip_net.npz (pesos) e a conta é feita só com numpy,
então o pipeline diário não depende de bibliotecas de aprendizado de máquina.
O treino está em airstrip_net_train.py.
"""
from __future__ import annotations

import datetime as dt
import json
import sys
from pathlib import Path

import numpy as np
from scipy import ndimage as ndi

sys.path.insert(0, str(Path(__file__).parent))
import sentinel2 as S2  # noqa: E402

BANDS = ("B02", "B03", "B04", "B08", "B11", "B12")
WIN = 256                      # janela lida da cena (px de 10 m): 2,56 km
CH, CW = 64, 240               # recorte guardado (linhas x colunas)
H, W = 40, 192                 # entrada da rede: miolo do recorte (sobra para deslocar no treino)
CLOUDY = S2.CLOUDY
NET = Path(__file__).parent / "airstrip_net.npz"


# ------------------------------------------------------------------ recorte da faixa

def window_origin(tile, lon, lat):
    """Canto superior esquerdo (UTM) da janela de WIN px, alinhado à grade de 20 m."""
    epsg, x, y = S2.utm_xy(tile, lon, lat)
    half = WIN * S2.PX / 2
    return epsg, round((x - half) / 20) * 20, round((y + half) / 20) * 20


def read_band(pre, band, x0, y1):
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.windows import from_bounds
    with rasterio.open(f"/vsicurl/{S2.BUCKET}/{pre}{band}.tif") as ds:
        win = from_bounds(x0, y1 - WIN * S2.PX, x0 + WIN * S2.PX, y1, ds.transform)
        return ds.read(1, window=win, boundless=True, fill_value=0, out_shape=(WIN, WIN),
                       resampling=Resampling.nearest)


def grid(pa, pb, rows=CH, cols=CW):
    """Coordenadas (linha, coluna) na janela de cada pixel do recorte girado."""
    pa, pb = np.asarray(pa, float), np.asarray(pb, float)
    c = (pa + pb) / 2
    d = pb - pa
    L = max(np.hypot(*d), 1e-6)
    u = d / L                     # ao longo da faixa (coluna, linha)
    n = np.array([-u[1], u[0]])   # de lado
    j = np.arange(cols) - (cols - 1) / 2
    i = np.arange(rows) - (rows - 1) / 2
    col = c[0] + j[None, :] * u[0] + i[:, None] * n[0]
    row = c[1] + j[None, :] * u[1] + i[:, None] * n[1]
    return np.array([row, col]), L


def ends_px(tile, x0, y1, ends):
    out = []
    for lo, la in ends:
        _, x, y = S2.utm_xy(tile, lo, la)
        out.append(((x - x0) / S2.PX - .5, (y1 - y) / S2.PX - .5))
    return out


def cut(arrs, pa, pb, order=1):
    g, L = grid(pa, pb)
    return np.stack([ndi.map_coordinates(a.astype("f4"), g, order=order, mode="nearest") for a in arrs]), L


def chips_for(ends, years=None, want=2, tries=6, max_bad=0.05, scenes=None):
    """Recortes da faixa nas cenas boas mais recentes (até `want`).

    Devolve [(recorte uint16 [6, CH, CW], comprimento em px, data)], da cena mais nova para a mais velha.
    Cena boa: no máximo `max_bad` de nuvem/sombra/sem dado no miolo do recorte."""
    if scenes is None:
        from airstrips import scenes
    (lo1, la1), (lo2, la2) = ends
    lon, lat = (lo1 + lo2) / 2, (la1 + la2) / 2
    tile = S2.tile_of(lat, lon)
    epsg, x0, y1 = window_origin(tile, lon, lat)
    pa, pb = ends_px(tile, x0, y1, ends)
    this = dt.date.today().year
    out = []
    for year in years or (this, this - 1):
        cand = sorted(scenes(tile, year)[:tries], key=lambda s: s[2], reverse=True)   # mais nova primeiro
        for cc, nod, date, pre in cand:
            if len(out) >= want:
                return out
            try:
                scl = read_band(pre, "SCL", x0, y1)
                s, L = cut([scl], pa, pb, order=0)
                core = s[0, CH // 2 - 16:CH // 2 + 16]
                if np.isin(core, CLOUDY).mean() > max_bad:
                    continue
                arr = [read_band(pre, b, x0, y1) for b in BANDS]
                ch, L = cut(arr, pa, pb)
            except Exception:  # noqa: BLE001
                continue
            if (ch[:, CH // 2 - 16:CH // 2 + 16] <= 0).mean() > max_bad:
                continue
            out.append((np.clip(np.round(ch), 0, 65535).astype("u2"), float(L), date))
        if out and year != this:
            break
    return out


# ------------------------------------------------------------------ entrada da rede

def inputs(raw, L, dy=None, dx=None, gain=1.0):
    """Recorte bruto [6, CH, CW] -> canais da rede [C, H, W] (float32).

    Canais: 6 refletâncias, NDVI, MNDWI, umidade (NIR x SWIR) e a marca da faixa."""
    oy = (CH - H) // 2 if dy is None else dy
    ox = (CW - W) // 2 if dx is None else dx
    r = raw[:, oy:oy + H, ox:ox + W].astype("f4") * (gain / 10000)
    b2, b3, b4, b8, b11, b12 = r
    nd = lambda p, q: (p - q) / np.maximum(p + q, 1e-3)  # noqa: E731
    refl = np.clip(r, 0, 0.6) / 0.3 - 1
    mark = np.zeros((H, W), "f4")
    cy, cx = (CH - 1) / 2 - oy, (CW - 1) / 2 - ox
    rows = np.abs(np.arange(H) - cy) <= 1
    cols = np.abs(np.arange(W) - cx) <= L / 2
    mark[np.ix_(rows, cols)] = 1
    return np.concatenate([refl, np.stack([nd(b8, b4), nd(b3, b11), nd(b8, b11)]), mark[None]]).astype("f4")


N_IN = 10


def visibility(raw, L):
    """Contraste de NDVI (laterais - eixo) ao longo da faixa: a faixa aparece na cena?"""
    r = raw.astype("f4")
    v = (r[3] - r[2]) / np.maximum(r[3] + r[2], 1)
    c = (CH - 1) / 2
    cols = np.abs(np.arange(CW) - (CW - 1) / 2) <= max(L / 2 - 2, 2)
    ax = v[int(c) - 1:int(c) + 3][:, cols].mean(0)
    up = v[int(c) - 8:int(c) - 3][:, cols].mean(0)
    dn = v[int(c) + 4:int(c) + 9][:, cols].mean(0)
    return float(np.median(np.minimum(up, dn) - ax))


# ------------------------------------------------------------------ rede (numpy)

def _conv(x, w, b):
    """Convolução 3x3 com borda zero: x [N, C, H, W], w [O, C, 3, 3]."""
    n, c, h, wd = x.shape
    xp = np.pad(x, ((0, 0), (0, 0), (1, 1), (1, 1)))
    cols = np.lib.stride_tricks.sliding_window_view(xp, (3, 3), axis=(2, 3))   # N C H W 3 3
    y = np.einsum("nchwij,ocij->nohw", cols, w, optimize=True)
    return y + b[None, :, None, None]


def _pool(x):
    n, c, h, w = x.shape
    return x[:, :, :h // 2 * 2, :w // 2 * 2].reshape(n, c, h // 2, 2, w // 2, 2).max(axis=(3, 5))


def zone_mask(mark, w):
    """Colunas da faixa no mapa final de largura w (1 dentro, 0 além das pontas): [N, w]."""
    n, W = mark.shape
    k = W // w
    return (mark[:, :w * k].reshape(n, w, k).mean(-1) > 0.5).astype(mark.dtype)


def features(x, m):
    """Média e máximo no recorte inteiro, só na faixa e só além das pontas (m: [N, w] ou None)."""
    f = [x.mean(axis=(2, 3)), x.max(axis=(2, 3))]
    if m is not None:
        h = x.shape[2]
        for z in (m, 1 - m):
            zz = z[:, None, None, :]
            f += [(x * zz).sum(axis=(2, 3)) / (zz.sum(axis=(2, 3)) * h + 1e-3), (x * zz).max(axis=(2, 3))]
    return f


def forward(p, x):
    """Chance (logit) de pista para um lote x [N, C, H, W] já normalizado."""
    blocks = int(p["blocks"])
    mark = x[:, -1].max(axis=1)
    for i in range(blocks):
        for j in (0, 1):
            k = f"c{i}{j}"
            x = np.maximum(_conv(x, p[f"{k}_w"], p[f"{k}_b"]), 0)
        if i < blocks - 1:
            x = _pool(x)
    m = zone_mask(mark, x.shape[3]) if int(p.get("zones", 0)) else None
    f = np.concatenate(features(x, m), axis=1)
    h = np.maximum(f @ p["f1_w"] + p["f1_b"], 0)
    return (h @ p["f2_w"] + p["f2_b"])[:, 0]


_net = None


def load():
    """Arquivo de pesos: uma ou mais redes (prefixo m0_, m1_...); a nota final é a média delas."""
    global _net
    if _net is None:
        _net = dict(np.load(NET, allow_pickle=False)) if NET.exists() else False
    return _net or None


def models(z):
    n = int(z.get("n_models", 0))
    if not n:
        return [z]
    return [{k[len(f"m{i}_"):]: v for k, v in z.items() if k.startswith(f"m{i}_")} for i in range(n)]


def predict_raw(items, batch=32):
    """Chance (0-1) de pista para cada (recorte bruto, comprimento px), sem deslocar e com
    as quatro viradas (lado e sentido não importam): média das quatro e das redes."""
    z = load()
    if z is None or not items:
        return None
    X0 = np.stack([inputs(r, L) for r, L in items])
    logits = []
    for p in models(z):
        X = (X0 - p["mu"][None, :, None, None]) / p["sd"][None, :, None, None]
        out = []
        for i in range(0, len(X), batch):
            xb = X[i:i + batch]
            out.append(np.mean([forward(p, v) for v in (xb, xb[:, :, ::-1], xb[:, :, :, ::-1], xb[:, :, ::-1, ::-1])], axis=0))
        logits.append(np.concatenate(out))
    return 1 / (1 + np.exp(-np.mean(logits, axis=0)))


def chance(ends, years=None):
    """Chance de a faixa ser pista: média nas (até) duas cenas boas mais recentes. None sem imagem."""
    ch = chips_for(ends, years)
    if not ch:
        return None
    pr = predict_raw([(r, L) for r, L, d in ch])
    return None if pr is None else float(np.mean(pr))


def model_id():
    p = load()
    return None if p is None else str(p["trained"])


def info():
    p = load()
    return None if p is None else json.loads(str(p["report"]))
