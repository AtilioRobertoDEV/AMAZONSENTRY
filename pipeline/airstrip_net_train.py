"""Exemplos e treino da rede de pistas (airstrip_net.py).

Etapas:
  python airstrip_net_train.py varrer     # detector em janelas perto de garimpo e em volta de pistas conhecidas
  python airstrip_net_train.py exemplos   # junta exemplos (OSM, rótulos a olho, achados do detector)
  python airstrip_net_train.py recortes   # recorta cada exemplo no Sentinel-2
  python airstrip_net_train.py treino     # treina (precisa de jax e optax) e grava airstrip_net.npz

Rótulos:
  pista    pistas desenhadas no OSM/OurAirports, pistas do mapa, achados do detector que caem
           em cima de uma pista conhecida e faixas conferidas a olho (foto Esri ou Sentinel-2)
  não      trechos retos de estradas, ruas e rios do OSM; achados do detector longe de pista
           conhecida (a maioria é estrada, cava de garimpo ou rio; os que a rede acha parecidos
           com pista são conferidos a olho e corrigidos em airstrip_labels.json)

Validação separada: duas regiões inteiras ficam fora do treino (Kayapó e Yanomami) e a
precisão é medida nelas, com os achados conferidos a olho.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import random
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import common as C  # noqa: E402
import sentinel2 as S2  # noqa: E402
import airstrip_net as N  # noqa: E402

CACHE = C.DATA_DIR / "_cache" / "airstrips"
WORK = Path(os.environ.get("NET_WORK", CACHE / "net"))
LABELS = Path(__file__).parent / "airstrip_labels.json"
ESRI = Path(__file__).parent / "airstrip_esri.json"
VAL = {"kayapo": (-53.0, -50.0, -9.0, -6.0), "yanomami": (-65.5, -62.0, 1.0, 5.0)}


def region_of(lon, lat):
    for k, (a, b, c, d) in VAL.items():
        if a <= lon <= b and c <= lat <= d:
            return k
    return None


def mid(ends):
    (a, b), (c, d) = ends
    return (a + c) / 2, (b + d) / 2


def length_m(ends):
    (a, b), (c, d) = ends
    return float(np.hypot((c - a) * 111320 * np.cos(np.radians(b)), (d - b) * 110570))


# ------------------------------------------------------------------ detector

def scan_lines(lon, lat, years, n_lines=5, search=None):
    """Faixas retas que o detector acha numa janela de 2 km (as mesmas da busca do pipeline)."""
    import airstrips as A
    tile = S2.tile_of(lat, lon)
    epsg, x0, y1 = S2.window_origin(tile, lon, lat)
    for y in (years[-1], years[-2]):
        r = A.year_image(tile, y, x0, y1, tries=4)
        if r is not None:
            break
    else:
        return None
    v, water, date = r
    v = v.copy()
    fill = float(np.nanmedian(v))
    core = search or int(A.SCAN_STRIDE * 111000 / S2.PX / 2) + 8
    out = []
    for _ in range(n_lines):
        score, th, ry, rx, k = S2.line_response(v, search=core)
        if score < A.SCAN_SCORE:
            break
        con, cen, side = S2.axis_profile(v, th, ry, k)
        a, b = A._full_extent(con, rx)
        fp = S2.footprint(th, ry, a, b, pad=2)
        wat = float(water[fp].mean()) if fp.any() else 0.0
        v[S2.footprint(th, ry, max(0, a - 3), b + 3, pad=4)] = fill
        if not 300 <= (b - a + 1) * S2.PX <= 1800 or wat >= 0.2:
            continue
        ends = A._line_ends(epsg, x0, y1, th, ry, a, b)
        ends = A._refine(tile, y, ends, th) or ends
        out.append({"ends": ends, "score": round(score, 3), "k": k, "date": date})
    return out


def _scan_task(w):
    years = list(range(S2.FIRST_YEAR, dt.date.today().year + 1))
    try:
        return w["id"], scan_lines(w["lon"], w["lat"], years, search=w.get("search"))
    except Exception as e:  # noqa: BLE001
        return w["id"], {"error": str(e)[:200]}


def windows(n_train=3200, n_val=2600, n_known=1500, seed=5):
    """Janelas para varrer: perto de garimpo (treino e validação) e centradas em pistas conhecidas."""
    import airstrips as A
    rnd = random.Random(seed)
    cells = A.scan_cells()
    tr, va = [], []
    for i, j in cells:
        lon, lat = i * A.SCAN_STRIDE, j * A.SCAN_STRIDE
        (va if region_of(lon, lat) else tr).append((lon, lat))
    # treino: espalhado por quadros de 0,5° (o Tapajós não toma tudo)
    by = {}
    for p in tr:
        by.setdefault((int(np.floor(p[0] * 2)), int(np.floor(p[1] * 2))), []).append(p)
    for v in by.values():
        rnd.shuffle(v)
    pick, k = [], 0
    while len(pick) < n_train and any(len(v) > k for v in by.values()):
        for v in by.values():
            if len(v) > k:
                pick.append(v[k])
        k += 1
    rnd.shuffle(va)
    out = [{"id": f"g{lo:.4f},{la:.4f}", "lon": lo, "lat": la, "set": "garimpo"} for lo, la in pick[:n_train]]
    out += [{"id": f"g{lo:.4f},{la:.4f}", "lon": lo, "lat": la, "set": "garimpo_val"} for lo, la in va[:n_val]]
    segs, _ = known_strips()
    ks = [s for s in segs if region_of(*mid(s["ends"])) is None and 300 <= length_m(s["ends"]) <= 1800]
    # só pistas na floresta amazônica (onde a busca roda); pista de fazenda no Cerrado não ensina nada
    fo = A.in_forest([mid(s["ends"])[0] for s in ks], [mid(s["ends"])[1] for s in ks])
    ks = [s for s, f in zip(ks, fo) if f]
    rnd.shuffle(ks)
    seen = set()
    for s in ks:
        lo, la = mid(s["ends"])
        key = (round(lo, 2), round(la, 2))
        if key in seen:
            continue
        seen.add(key)
        # um pouco fora do centro (a pista não fica sempre no meio da janela de busca)
        lo += rnd.uniform(-0.004, 0.004)
        la += rnd.uniform(-0.004, 0.004)
        out.append({"id": f"k{lo:.4f},{la:.4f}", "lon": lo, "lat": la, "set": "conhecida"})
        if sum(1 for w in out if w["set"] == "conhecida") >= n_known:
            break
    return out


def scan(workers=12, budget_min=120):
    import airstrips as A
    p = WORK / "scan.json"
    doc = C.read_json(p, {}) or {}
    if not doc.get("windows"):
        doc = {"windows": windows(), "lines": {}}
        C.write_json(p, doc)
    done = doc["lines"]
    todo = [w for w in doc["windows"] if w["id"] not in done]
    print(f"Varrendo {len(todo)} janelas ({len(done)} feitas)", flush=True)
    t0 = time.time()
    with ProcessPoolExecutor(workers) as ex:
        futs = [ex.submit(_scan_task, w) for w in todo]
        for n, f in enumerate(as_completed(futs), 1):
            wid, r = f.result()
            done[wid] = r
            if n % 200 == 0:
                C.write_json(p, doc)
                nl = sum(len(v) for v in done.values() if isinstance(v, list))
                print(f"  {n}/{len(todo)} janelas, {nl} faixas ({(time.time() - t0) / 60:.0f} min)", flush=True)
            if time.time() - t0 > budget_min * 60:
                for g in futs:
                    g.cancel()
                break
    C.write_json(p, doc)


# ------------------------------------------------------------------ pistas conhecidas

def known_strips():
    """(segmentos [{ends, src}], pontos [(lon, lat, src)]) de pistas conhecidas."""
    segs, pts = [], []
    osm = C.read_json(CACHE / "osm.json") or {}
    for el in osm.get("elements", []):
        t = el.get("tags", {})
        if t.get("aeroway") == "runway" and el.get("geometry") and t.get("surface") != "water":
            g = el["geometry"]
            segs.append({"ends": [[g[0]["lon"], g[0]["lat"]], [g[-1]["lon"], g[-1]["lat"]]], "src": "osm"})
        elif t.get("aeroway") in ("aerodrome", "airstrip"):
            c = el.get("center") or el
            if "lon" in c:
                pts.append((c["lon"], c["lat"], "osm"))
    m = C.read_json(C.DATA_DIR / "airstrips" / "airstrips.json") or {}
    for r in m.get("data", []):
        segs.append({"ends": [[r[2], r[3]], [r[4], r[5]]], "src": "mapa"})
    for r in m.get("reg", []):
        if r[2] is not None:
            segs.append({"ends": [[r[2], r[3]], [r[4], r[5]]], "src": "anac"})
        pts.append((r[0], r[1], "anac"))
    oa = WORK / "ourairports.json"
    if oa.exists():
        d = json.loads(oa.read_text())
        segs += [{"ends": e, "src": "ourairports"} for e in d["ends"]]
        pts += [(a, b, "ourairports") for a, b in d["pts"]]
    for e in (json.loads(LABELS.read_text())["items"] if LABELS.exists() else []):
        if e["label"] == 1:
            segs.append({"ends": e["ends"], "src": "olho"})
    rep = json.loads((Path(__file__).parent / "airstrip_reports.json").read_text())
    pts += [(float(r["lon"]), float(r["lat"]), "apontada") for r in rep.get("items", [])]
    return segs, pts


def fetch_ourairports():
    import csv
    import io
    base = "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/"
    ap = [r for r in csv.DictReader(io.StringIO(C.get_text(base + "airports.csv", timeout=300))) if r["iso_country"] == "BR"]
    ids = {r["ident"] for r in ap if r["type"] in ("small_airport", "medium_airport", "large_airport", "closed")}
    ends = []
    for r in csv.DictReader(io.StringIO(C.get_text(base + "runways.csv", timeout=300))):
        if r["airport_ident"] in ids:
            try:
                ends.append([[float(r["le_longitude_deg"]), float(r["le_latitude_deg"])],
                             [float(r["he_longitude_deg"]), float(r["he_latitude_deg"])]])
            except ValueError:
                pass
    pts = [[float(r["longitude_deg"]), float(r["latitude_deg"])] for r in ap if r["ident"] in ids]
    C.write_json(WORK / "ourairports.json", {"ends": ends, "pts": pts})
    print(f"OurAirports: {len(ends)} pistas com cabeceiras, {len(pts)} pontos")


class Matcher:
    """Diz se uma faixa cai em cima de uma pista conhecida."""

    def __init__(self):
        from scipy.spatial import cKDTree
        self.segs, self.pts = known_strips()
        k = np.cos(np.radians(-5))
        self.k = k
        P = lambda lo, la: (lo * 111320 * k, la * 110570)  # noqa: E731
        self.A = np.array([P(*s["ends"][0]) for s in self.segs])
        self.B = np.array([P(*s["ends"][1]) for s in self.segs])
        self.tree = cKDTree((self.A + self.B) / 2)
        self.ptree = cKDTree(np.array([P(a, b) for a, b, _ in self.pts]))

    def __call__(self, ends, ang_tol=12, off_tol=70, overlap=0.5):
        k = self.k
        a = np.array([ends[0][0] * 111320 * k, ends[0][1] * 110570])
        b = np.array([ends[1][0] * 111320 * k, ends[1][1] * 110570])
        m = (a + b) / 2
        d = b - a
        L = max(np.hypot(*d), 1)
        for i in self.tree.query_ball_point(m, 2500):
            A, B = self.A[i], self.B[i]
            e = B - A
            Le = np.hypot(*e)
            if Le < 100:
                continue
            ang = np.degrees(np.arccos(min(1, abs(np.dot(d, e)) / (L * Le))))
            if ang > ang_tol:
                continue
            ue = e / Le
            off = abs(ue[0] * (m - A)[1] - ue[1] * (m - A)[0])
            if off > off_tol:
                continue
            ta, tb = sorted((np.dot(a - A, ue), np.dot(b - A, ue)))
            ov = min(tb, Le) - max(ta, 0)
            if ov >= overlap * min(L, Le):
                return 1, self.segs[i]["src"]
        if self.ptree.query_ball_point(m, 1200):
            return -1, "ponto"
        return 0, ""


# ------------------------------------------------------------------ exemplos

def examples():
    import airstrip_model as AM
    rnd = random.Random(3)
    ex = []
    # conferência na foto Esri: a do repositório (airstrip_esri.json) mais a da rodada de trabalho
    esri = {e["id"]: e for e in (C.read_json(ESRI) or {}).get("items", [])}
    esri.update(C.read_json(WORK / "esri.json") or {})
    # 1) OSM: pistas desenhadas e trechos retos de estradas/rios (o mesmo conjunto do modelo antigo)
    for e in AM.examples(max_neg_per_kind=900):
        if e["kind"].startswith("pista_") and e["kind"] not in ("pista_terra", "pista_asfalto"):
            continue   # rótulos a olho entram abaixo
        if e["kind"] in AM.HARD or e["kind"] == "garimpo":
            continue
        src = "osm"
        if e["id"] in esri:   # conferido na foto Esri: vale mais que o OSM
            if esri[e["id"]]["esri"] not in (0, 1):
                continue
            e, src = {**e, "label": esri[e["id"]]["esri"]}, "esri"
        ex.append({**e, "src": src})
    # 2) rótulos a olho (a conferência na foto Esri, quando há, vale mais que a do Sentinel-2)
    lab = json.loads(LABELS.read_text())["items"] if LABELS.exists() else []
    for e in lab:
        y = esri.get(e["id"], {}).get("esri", e.get("esri", e["label"]))
        if y not in (0, 1):
            continue
        ex.append({"id": e["id"], "ends": e["ends"], "label": y, "kind": e["kind"], "src": "olho"})
    # 3) achados do detector, rotulados pela pista conhecida embaixo (ou pelo olho)
    match = Matcher()
    doc = C.read_json(WORK / "scan.json") or {}
    wins = {w["id"]: w for w in doc.get("windows", [])}
    seen = []
    eye = [(np.array(mid(e["ends"])), {**e, "label": esri.get(e["id"], {}).get("esri", e["label"])}) for e in lab]
    eye = [t for t in eye if t[1]["label"] in (0, 1)]
    n = {"pista": 0, "nao": 0, "duvida": 0, "olho": 0}
    for wid, lines in doc.get("lines", {}).items():
        if not isinstance(lines, list):
            continue
        for j, ln in enumerate(lines):
            m_ = np.array(mid(ln["ends"]))
            if any(np.abs(m_ - s).max() < 0.0015 for s in seen):
                continue   # a mesma faixa achada por duas janelas vizinhas
            seen.append(m_)
            lab_, src = match(ln["ends"])
            kind = {1: "det_pista_conhecida", 0: "det_sem_pista", -1: "det_perto_de_ponto"}[lab_]
            eid = f"d{wid}_{j}"
            if eid in esri:
                # conferido na foto Esri (outro valor que 0/1: não dá para dizer; sai do treino e da conta)
                lab_ = esri[eid]["esri"] if esri[eid]["esri"] in (0, 1) else -1
                kind, src = "det_esri_" + kind[4:], "esri"
            # rótulo a olho da mesma faixa vale mais (menos que a conferência na foto Esri da própria faixa)
            for c_, e in ([] if eid in esri else eye):
                if np.abs(c_ - m_).max() < 0.0012:
                    lab_, kind, src = e["label"], "det_olho_" + e["kind"], "olho"
                    n["olho"] += 1
                    break
            n["pista" if lab_ == 1 else "nao" if lab_ == 0 else "duvida"] += 1
            ex.append({"id": eid, "ends": ln["ends"], "label": lab_, "kind": kind, "src": "detector",
                       "win": wins.get(wid, {}).get("set", ""), "score": ln["score"], "match": src})
    print("detector:", n)
    for e in ex:
        e["region"] = region_of(*mid(e["ends"])) or "treino"
    C.write_json(WORK / "examples.json", {"made": C.now_iso(), "items": ex})
    import collections
    print(collections.Counter((e["region"], e["kind"], e["label"]) for e in ex))
    return ex


# ------------------------------------------------------------------ recortes

def _chip_task(batch):
    out = []
    for e in batch:
        try:
            ch = N.chips_for(e["ends"], want=e.get("want", 2))
        except Exception as err:  # noqa: BLE001
            ch = []
            print("  !", e["id"], str(err)[:100], flush=True)
        out.append((e["id"], ch))
    return out


def chips(workers=12, budget_min=150, shard=500):
    """Recortes de todos os exemplos em arquivos .npz (retoma de onde parou)."""
    ex = (C.read_json(WORK / "examples.json") or {})["items"]
    d = WORK / "chips"
    d.mkdir(parents=True, exist_ok=True)
    have = set()
    for f in d.glob("*.json"):
        have |= set(json.loads(f.read_text())["ids"])
    todo = [e for e in ex if e["id"] not in have]
    for e in todo:
        e["want"] = 2
    print(f"Recortando {len(todo)} exemplos ({len(have)} já feitos)", flush=True)
    t0 = time.time()
    k = len(list(d.glob("*.json")))
    batches = [todo[i:i + 10] for i in range(0, len(todo), 10)]
    buf_ids, buf_raw, buf_meta = [], [], []

    def flush():
        nonlocal k, buf_ids, buf_raw, buf_meta
        if not buf_ids:
            return
        np.save(d / f"{k:04d}.npy", np.stack(buf_raw) if buf_raw else np.zeros((0, 6, N.CH, N.CW), "u2"))
        (d / f"{k:04d}.json").write_text(json.dumps({"ids": buf_ids, "meta": buf_meta}))
        k += 1
        buf_ids, buf_raw, buf_meta = [], [], []

    with ProcessPoolExecutor(workers) as exe:
        futs = [exe.submit(_chip_task, b) for b in batches]
        for n, f in enumerate(as_completed(futs), 1):
            for eid, ch in f.result():
                buf_ids.append(eid)
                for raw, L, date in ch:
                    buf_meta.append([eid, L, date, round(N.visibility(raw, L), 3)])
                    buf_raw.append(raw)
            if len(buf_raw) >= shard:
                flush()
            if n % 50 == 0:
                print(f"  {n * 10}/{len(todo)} ({(time.time() - t0) / 60:.0f} min)", flush=True)
            if time.time() - t0 > budget_min * 60:
                for g in futs:
                    g.cancel()
                break
    flush()


def load_chips():
    """(meta [(id, L, data, visibilidade)], recortes uint16 [n, 6, CH, CW])."""
    d = WORK / "chips"
    metas, arrs = [], []
    for f in sorted(d.glob("*.json")):
        m = json.loads(f.read_text())["meta"]
        a = np.load(f.with_suffix(".npy"), mmap_mode="r")
        assert len(m) == len(a), f
        metas += m
        arrs.append(a)
    return metas, (np.concatenate(arrs) if arrs else np.zeros((0, 6, N.CH, N.CW), "u2"))


# ------------------------------------------------------------------ treino

KIND_W = {"det_sem_pista": 1.0, "det_pista_conhecida": 2.0}   # demais: 1 (OSM) ou HARD_W (olho)
HARD_W = 3.0


def dataset(min_vis=0.05):
    """Recortes com rótulo: (raw uint16, L, rótulo, peso, índice do exemplo) + lista de exemplos."""
    ex = {e["id"]: e for e in (C.read_json(WORK / "examples.json") or {})["items"]}
    meta, raw = load_chips()
    keep, rows = [], []
    for i, (eid, L, date, vis) in enumerate(meta):
        e = ex.get(eid)
        if e is None or e["label"] not in (0, 1):
            continue
        # pista que não aparece nesta cena (fechada, nuvem fina): não ensina nada
        if e["label"] == 1 and vis < min_vis and e["src"] != "olho":
            continue
        keep.append(i)
        w = KIND_W.get(e["kind"], HARD_W if e["src"] in ("olho", "esri") or e["kind"].startswith("det_esri") else 1.0)
        rows.append((eid, L, e["label"], w))
    return keep, rows, raw, ex


def augment_batch(raw, idx, rows, rnd, train=True):
    X = np.empty((len(idx), N.N_IN, N.H, N.W), "f4")
    oy0, ox0 = (N.CH - N.H) // 2, (N.CW - N.W) // 2
    for n, (i, r) in enumerate(zip(idx, rows)):
        if train:
            x = N.inputs(raw[i], r[1], dy=oy0 + rnd.integers(-2, 3), dx=ox0 + rnd.integers(-10, 11),
                         gain=float(rnd.uniform(0.85, 1.15)))
            if rnd.random() < 0.5:
                x = x[:, ::-1]
            if rnd.random() < 0.5:
                x = x[:, :, ::-1]
        else:
            x = N.inputs(raw[i], r[1])
        X[n] = x
    return X


ZONES = os.environ.get("NET_ZONES", "1") == "1"   # pooling separado: faixa x além das pontas


def init_params(key, blocks=(12, 24, 32, 48), hidden=64):
    import jax
    p = {}
    cin = N.N_IN
    for i, c in enumerate(blocks):
        for j in (0, 1):
            key, k1 = jax.random.split(key)
            fan = cin * 9
            p[f"c{i}{j}_w"] = jax.random.normal(k1, (c, cin, 3, 3)) * np.sqrt(2 / fan)
            p[f"c{i}{j}_b"] = np.zeros(c, "f4")
            cin = c
    key, k1, k2 = jax.random.split(key, 3)
    nf = (6 if ZONES else 2) * cin
    p["f1_w"] = jax.random.normal(k1, (nf, hidden)) * np.sqrt(2 / nf)
    p["f1_b"] = np.zeros(hidden, "f4")
    p["f2_w"] = jax.random.normal(k2, (hidden, 1)) * np.sqrt(1 / hidden)
    p["f2_b"] = np.zeros(1, "f4")
    return {k: np.asarray(v, "f4") for k, v in p.items()}


def jax_forward(p, x, blocks, drop_key=None, drop=0.3):
    import jax
    import jax.numpy as jnp
    mark = x[:, -1].max(axis=1)
    for i in range(blocks):
        for j in (0, 1):
            k = f"c{i}{j}"
            x = jax.lax.conv_general_dilated(x, p[f"{k}_w"], (1, 1), "SAME", dimension_numbers=("NCHW", "OIHW", "NCHW"))
            x = jax.nn.relu(x + p[f"{k}_b"][None, :, None, None])
        if i < blocks - 1:
            x = jax.lax.reduce_window(x, -jnp.inf, jax.lax.max, (1, 1, 2, 2), (1, 1, 2, 2), "VALID")
    w = x.shape[3]
    m = (mark[:, :w * (mark.shape[1] // w)].reshape(mark.shape[0], w, -1).mean(-1) > 0.5).astype(x.dtype) if ZONES else None
    f = jnp.concatenate(N.features(x, m), axis=1)
    h = jax.nn.relu(f @ p["f1_w"] + p["f1_b"])
    if drop_key is not None:
        h = h * jax.random.bernoulli(drop_key, 1 - drop, h.shape) / (1 - drop)
    return (h @ p["f2_w"] + p["f2_b"])[:, 0]


def fit(raw, tr_idx, tr_rows, epochs=18, batch=64, lr=2e-3, seed=0, log=print, val=None):
    """Treina a rede; devolve os pesos (numpy) e a normalização (mu, sd)."""
    import jax
    import jax.numpy as jnp
    import optax
    rnd = np.random.default_rng(seed)
    blocks = 4
    # normalização dos canais pela média/desvio numa amostra
    smp = rnd.choice(len(tr_idx), min(2000, len(tr_idx)), replace=False)
    Xs = augment_batch(raw, [tr_idx[i] for i in smp], [tr_rows[i] for i in smp], rnd, train=False)
    mu = Xs.mean(axis=(0, 2, 3)).astype("f4")
    sd = (Xs.std(axis=(0, 2, 3)) + 1e-3).astype("f4")
    mu[-1], sd[-1] = 0.0, 1.0                      # canal da marca fica 0/1
    y = np.array([r[2] for r in tr_rows], "f4")
    w = np.array([r[3] for r in tr_rows], "f4")
    # metade do peso para cada classe
    w = np.where(y == 1, w * (0.5 * w.sum() / max(w[y == 1].sum(), 1)), w * (0.5 * w.sum() / max(w[y == 0].sum(), 1)))
    w = w / w.mean()
    params = {k: jnp.asarray(v) for k, v in init_params(jax.random.PRNGKey(seed)).items()}
    steps = epochs * (len(tr_idx) // batch)
    sched = optax.cosine_onecycle_schedule(steps, lr, pct_start=0.15)
    opt = optax.adamw(sched, weight_decay=1e-4)
    state = opt.init(params)

    def loss_fn(p, xb, yb, wb, key):
        z = jax_forward(p, xb, blocks, drop_key=key)
        l = optax.sigmoid_binary_cross_entropy(z, yb)
        return (l * wb).mean()

    @jax.jit
    def step(p, s, xb, yb, wb, key):
        l, g = jax.value_and_grad(loss_fn)(p, xb, yb, wb, key)
        u, s = opt.update(g, s, p)
        return optax.apply_updates(p, u), s, l

    key = jax.random.PRNGKey(seed + 1)
    t0 = time.time()
    for ep in range(epochs):
        order = rnd.permutation(len(tr_idx))
        tot = 0.0
        for b in range(len(order) // batch):
            sel = order[b * batch:(b + 1) * batch]
            xb = augment_batch(raw, [tr_idx[i] for i in sel], [tr_rows[i] for i in sel], rnd)
            xb = (xb - mu[None, :, None, None]) / sd[None, :, None, None]
            key, k1 = jax.random.split(key)
            params, state, l = step(params, state, jnp.asarray(xb), jnp.asarray(y[sel]), jnp.asarray(w[sel]), k1)
            tot += float(l)
        msg = f"  época {ep + 1}/{epochs}: perda {tot / max(1, len(order) // batch):.4f} ({(time.time() - t0) / 60:.1f} min)"
        if val is not None and (ep + 1) % 3 == 0:
            msg += " | " + val({k: np.asarray(v) for k, v in params.items()}, mu, sd)
        log(msg)
    p = {k: np.asarray(v, "f4") for k, v in params.items()}
    return p, mu, sd


def predict_np(p, mu, sd, raw, idx, rows, batch=128, tta=True):
    pp = dict(p)
    pp["blocks"] = np.array(4)
    pp["zones"] = np.array(int(ZONES))
    out = []
    for i in range(0, len(idx), batch):
        xb = augment_batch(raw, idx[i:i + batch], rows[i:i + batch], None, train=False)
        xb = (xb - mu[None, :, None, None]) / sd[None, :, None, None]
        vs = (xb, xb[:, :, ::-1], xb[:, :, :, ::-1], xb[:, :, ::-1, ::-1]) if tta else (xb,)
        z = np.mean([N.forward(pp, v) for v in vs], axis=0)
        out.append(1 / (1 + np.exp(-z)))
    return np.concatenate(out) if out else np.zeros(0)


def predict_jax(p, mu, sd, raw, idx, rows, batch=256, tta=True):
    import jax
    import jax.numpy as jnp
    pj = {k: jnp.asarray(v) for k, v in p.items()}
    f = jax.jit(lambda q, x: jax_forward(q, x, 4))
    out = []
    for i in range(0, len(idx), batch):
        xb = augment_batch(raw, idx[i:i + batch], rows[i:i + batch], None, train=False)
        xb = (xb - mu[None, :, None, None]) / sd[None, :, None, None]
        vs = (xb, xb[:, :, ::-1], xb[:, :, :, ::-1], xb[:, :, ::-1, ::-1]) if tta else (xb,)
        z = np.mean([np.asarray(f(pj, jnp.asarray(np.ascontiguousarray(v)))) for v in vs], axis=0)
        out.append(1 / (1 + np.exp(-z)))
    return np.concatenate(out) if out else np.zeros(0)


def per_example(rows, prob):
    """Média das cenas de cada exemplo."""
    acc = {}
    for r, p in zip(rows, prob):
        acc.setdefault(r[0], []).append(p)
    return {k: float(np.mean(v)) for k, v in acc.items()}


def report(ex, pe, ids=None, ts=(0.5, 0.7, 0.8, 0.9, 0.95)):
    ids = [i for i in (ids or pe) if i in pe and ex[i]["label"] in (0, 1)]
    y = np.array([ex[i]["label"] for i in ids])
    p = np.array([pe[i] for i in ids])
    out = {"n": len(ids), "pistas": int(y.sum())}
    if 0 < y.sum() < len(y):
        from sklearn.metrics import roc_auc_score, average_precision_score
        out["auc"] = round(float(roc_auc_score(y, p)), 3)
        out["ap"] = round(float(average_precision_score(y, p)), 3)
    for t in ts:
        sel = p >= t
        tp = int((sel & (y == 1)).sum())
        out[f"t{t}"] = {"chamadas": int(sel.sum()), "certas": tp, "precisao": round(tp / max(1, sel.sum()), 3),
                        "recall": round(tp / max(1, (y == 1).sum()), 3)}
    return out


def fold_of(ex, k):
    """Validação cruzada espacial (NET_FOLD=i/k): faixas de longitude da região de treino com o mesmo
    número de achados do detector. Devolve {id: dobra} (as regiões de validação ficam fora: -1)."""
    det = sorted(mid(e["ends"])[0] for e in ex.values() if e["region"] == "treino" and e["src"] == "detector")
    cuts = [det[int(len(det) * j / k)] for j in range(1, k)]
    return {i: (sum(mid(e["ends"])[0] >= c for c in cuts) if e["region"] == "treino" else -1) for i, e in ex.items()}


def train_cmd(epochs=18, final=False):
    keep, rows, raw, ex = dataset()
    print(f"{len(keep)} recortes com rótulo")
    fold = os.environ.get("NET_FOLD")
    if fold:
        fi, fk = map(int, fold.split("/"))
        fo = fold_of(ex, fk)
        tr = [(i, r) for i, r in zip(keep, rows) if fo[r[0]] != fi]
        va = [(i, r) for i, r in zip(keep, rows) if fo[r[0]] == fi]
    else:
        tr = [(i, r) for i, r in zip(keep, rows) if ex[r[0]]["region"] == "treino" or final]
        va = [(i, r) for i, r in zip(keep, rows) if ex[r[0]]["region"] != "treino"]
    print(f"treino {len(tr)} recortes ({sum(r[2] for _, r in tr)} de pista), validação {len(va)}")
    va_idx, va_rows = [i for i, _ in va], [r for _, r in va]
    det_val = [i for i in {r[0] for r in va_rows} if ex[i]["src"] == "detector"]

    def val(p, mu, sd):
        pe = per_example(va_rows, predict_jax(p, mu, sd, raw, va_idx, va_rows, tta=False))
        r1, r2 = report(ex, pe), report(ex, pe, det_val)
        return (f"val auc {r1.get('auc')} ap {r1.get('ap')} | detector: ap {r2.get('ap')} "
                f"p@0.8 {r2['t0.8']['precisao']} r@0.8 {r2['t0.8']['recall']}")
    p, mu, sd = fit(raw, [i for i, _ in tr], [r for _, r in tr], epochs=epochs, val=None if final else val)
    pe = per_example(va_rows, predict_jax(p, mu, sd, raw, va_idx, va_rows)) if va else {}
    rep = {"val_tudo": report(ex, pe), "val_detector": report(ex, pe, det_val),
           "val_por_tipo": {}}
    import collections
    kinds = collections.defaultdict(list)
    for i in pe:
        kinds[ex[i]["kind"]].append(pe[i] >= 0.5)
    rep["val_por_tipo"] = {k: {"n": len(v), "chamadas_de_pista": round(float(np.mean(v)), 3)} for k, v in sorted(kinds.items())}
    print(json.dumps(rep, indent=1, ensure_ascii=False))
    tag = "final" if final else "holdout"
    np.savez(WORK / f"net_{tag}{os.environ.get('NET_TAG', '')}.npz", **p, mu=mu, sd=sd, zones=np.array(int(ZONES)))
    C.write_json(WORK / f"pred_{tag}{os.environ.get('NET_TAG', '')}.json", pe)
    return p, mu, sd, rep


def export_cmd(report_path=None, tags=("",)):
    """Junta os pesos finais (uma rede por etiqueta NET_TAG) em pipeline/airstrip_net.npz, o que o
    pipeline diário usa, com a data do treino e o relatório da validação por região."""
    out = {"n_models": np.array(len(tags))}
    for i, t in enumerate(tags):
        z = dict(np.load(WORK / f"net_final{t}.npz"))
        z.update(blocks=np.array(4), zones=np.array(int(z.get("zones", 0))))
        out.update({f"m{i}_{k}": (v.astype("f4") if v.dtype.kind == "f" else v) for k, v in z.items()})
    rep = C.read_json(Path(report_path)) if report_path else {}
    out.update(trained=np.array(dt.date.today().isoformat()), report=np.array(json.dumps(rep, ensure_ascii=False)))
    np.savez_compressed(N.NET, **out)
    print(f"  -> {N.NET} ({N.NET.stat().st_size / 1e3:.0f} kB, {len(tags)} redes)")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("step", choices=["ourairports", "varrer", "exemplos", "recortes", "treino", "final", "exportar"])
    ap.add_argument("--relatorio", default=None)
    ap.add_argument("--redes", default="-", help="etiquetas NET_TAG das redes finais, separadas por vírgula")
    ap.add_argument("--epochs", type=int, default=18)
    ap.add_argument("--workers", type=int, default=12)
    ap.add_argument("--budget", type=float, default=150)
    a = ap.parse_args()
    WORK.mkdir(parents=True, exist_ok=True)
    if a.step == "ourairports":
        fetch_ourairports()
    elif a.step == "varrer":
        scan(a.workers, a.budget)
    elif a.step == "exemplos":
        examples()
    elif a.step == "recortes":
        chips(a.workers, a.budget)
    elif a.step == "exportar":
        export_cmd(a.relatorio, tuple(t if t != "-" else "" for t in a.redes.split(",")))
    else:
        train_cmd(a.epochs, final=a.step == "final")
