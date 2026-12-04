#!/usr/bin/env python3
"""从 scripts/data/observers_raw/ 构建观察者研究数据集。

产出：
    static/cmf/datasets/ciepo06-age-fov.json   公开（公式衍生）
    static/cmf/datasets/index.json             公开目录清单
    data/cmfDatasets.json                      公开目录清单（Hugo 模板读取）
    assets/js/local/cmf-datasets/asano-cat10.json        本机
    assets/js/local/cmf-datasets/asano-151.json          本机
    assets/js/local/cmf-datasets/stiles-burch-1959.json  本机
    assets/js/local/cmf-datasets/stiles-burch-1955.json  本机
    assets/js/local/cmf-datasets/index.json              本机目录清单

为什么分两级：Asano（Zenodo 3252742）与 CVRL 的个体实测数据都没有明确
再分发许可（见 fetch_cmf_datasets.py 头部），因此只落在 assets/js/local/
（被 .git/info/exclude 排除）；只有由公开公式计算的 CIE 2006 年龄×视场族
进公开构建。

网格与插值口径
--------------
* 存储网格：ciepo06 / asano-cat10 用 1 nm（401 点），asano-151 / SB 用 5 nm（81 点）。
* Asano 原表是 390–780 nm / 5 nm；390 nm 以下按 0 补齐（不外推）。
* Stiles & Burch 原表是**波数**等间隔（25500…14000 cm⁻¹），必须在波数域做
  PCHIP 插值再取波长网格，测量范围外补 0。RGB→XYZ 的 3×3 矩阵按“三个原色
  波长（15500/19000/22500 cm⁻¹，即 645.16/526.32/444.44 nm）处的目标标准观察者
  CMF 值”构造——10° 用 CIE 1964，2° 用 CIE 1931。这样构造出的矩阵与公开的
  CIE 1964 RGB→XYZ 矩阵逐元素相差 < 1e-4（见 _self_check）。

用法：
    python3 scripts/datasets/build_cmf_datasets.py
"""

from __future__ import annotations

import json
import math
import os
import sys
from datetime import date

import numpy as np
import xlrd
from scipy.interpolate import PchipInterpolator

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, 'scripts', 'data', 'observers_raw')

PUBLIC_DIR = os.path.join(ROOT, 'static', 'cmf', 'datasets')
LOCAL_DIR = os.path.join(ROOT, 'assets', 'js', 'local', 'cmf-datasets')
DATA_CMF = os.path.join(ROOT, 'data', 'cmf.json')
DATA_SPDS = os.path.join(ROOT, 'data', 'displaySpds.json')

GRID_1NM = (380, 780, 1)
GRID_5NM = (380, 780, 5)

# 原色波长（cm⁻¹ → nm），Stiles & Burch 的仪器原色
PRIMARIES_CM = (15500.0, 19000.0, 22500.0)

# 切换条上的短名（tab 栏用；完整名放 zh/en）
SHORT_NAMES = {
    'ciepo06-age-fov': {'zh': 'CIE 2006 年龄×视场', 'en': 'CIE 2006 age×field'},
    'asano-cat10': {'zh': 'Asano 10 分类', 'en': 'Asano cat-10'},
    'asano-151': {'zh': 'Asano 151 个体', 'en': 'Asano 151'},
    'stiles-burch-1959': {'zh': 'S&B 1959 49 人 (10°)', 'en': 'S&B 1959 49 (10°)'},
    'stiles-burch-1955': {'zh': 'S&B 1955 10 人 (2°)', 'en': 'S&B 1955 10 (2°)'},
}

# 公开再分发白名单：只有这些 id 会写进 static/
PUBLISHED = {'ciepo06-age-fov'}


# --------------------------------------------------------------------------
# 基础色度学
# --------------------------------------------------------------------------
def grid(start: int, end: int, step: int) -> np.ndarray:
    return np.arange(start, end + 0.5 * step, step, dtype=float)


def integrate(spd, obs: np.ndarray, step: float) -> np.ndarray:
    """obs 形状 (n, 3)，返回 (3,) 的三刺激值。与前端 cmf-math.js 同口径。"""
    spd = np.asarray(spd, dtype=float)
    return (spd[:, None] * obs).sum(axis=0) * step


def xy_of(xyz: np.ndarray) -> np.ndarray:
    s = float(xyz.sum())
    return np.array([0.0, 0.0]) if s <= 1e-12 else xyz[:2] / s


def uv76(xyz: np.ndarray) -> np.ndarray:
    d = xyz[0] + 15.0 * xyz[1] + 3.0 * xyz[2]
    if d <= 1e-12:
        return np.zeros(2)
    return np.array([4.0 * xyz[0] / d, 9.0 * xyz[1] / d])


def solve3x3(M: np.ndarray, b: np.ndarray):
    try:
        return np.linalg.solve(M, b)
    except np.linalg.LinAlgError:
        return None


def display_matrix(channels, obs: np.ndarray, step: float) -> np.ndarray:
    cols = [integrate(ch, obs, step) for ch in channels]
    return np.column_stack(cols)


def combine(channels, w) -> np.ndarray:
    chans = [np.asarray(c, dtype=float) for c in channels]
    return sum(wi * ch for wi, ch in zip(w, chans))


def calibrate_pair(ch_a, ch_b, cal: np.ndarray, target_xy, step: float):
    """把 A、B 都校准到 target_xy（等亮度 Y=1 的纯色度目标），与前端一致。"""
    tx, ty = target_xy
    target = np.array([tx / ty, 1.0, (1.0 - tx - ty) / ty])
    out = []
    for ch in (ch_a, ch_b):
        M = display_matrix(ch, cal, step)
        w = solve3x3(M, target)
        if w is None:
            w = np.zeros(3)
        if (w < -1e-6).any():
            w = np.maximum(w, 0.0)
        out.append(combine(ch, w))
    return out[0], out[1]


def resample_pchip(src_wl: np.ndarray, arr: np.ndarray, dst_wl: np.ndarray) -> np.ndarray:
    """arr 形状 (n, k)：逐列 PCHIP 重采样到 dst_wl，范围外补 0。"""
    out = np.zeros((len(dst_wl), arr.shape[1]))
    for j in range(arr.shape[1]):
        f = PchipInterpolator(src_wl, arr[:, j], extrapolate=False)
        v = f(dst_wl)
        out[:, j] = np.nan_to_num(v, nan=0.0)
    return out


def round_sig(arr: np.ndarray) -> list:
    """6 位小数，|v| < 1e-6 写 0（避免 -0.0 与噪声级负值）。"""
    out = []
    for v in arr:
        v = 0.0 if abs(v) < 1e-6 else round(float(v), 6)
        out.append(v)
    return out


AGE_BUCKET_ORDER = ['<20', '20-29', '30-39', '40-49', '50+', 'n/a']


def age_bucket(age) -> str:
    if age is None:
        return 'n/a'
    if age < 20:
        return '<20'
    if age < 30:
        return '20-29'
    if age < 40:
        return '30-39'
    if age < 50:
        return '40-49'
    return '50+'


def ordered_age_buckets(records) -> list[str]:
    present = {r['ageBucket'] for r in records}
    ordered = [b for b in AGE_BUCKET_ORDER if b in present]
    extras = sorted(b for b in present if b not in AGE_BUCKET_ORDER)
    return ordered + extras


# --------------------------------------------------------------------------
# 读取参考数据
# --------------------------------------------------------------------------
class Ref:
    def __init__(self):
        cmf = json.load(open(DATA_CMF, encoding='utf-8'))
        spds = json.load(open(DATA_SPDS, encoding='utf-8'))
        self.planckian = cmf['planckian']
        self.sets = {s['id']: s for s in cmf['sets']}
        self.grid = (spds['meta']['grid']['start'], spds['meta']['grid']['end'],
                     spds['meta']['grid']['step'])
        self.d65 = np.array(spds['d65'], dtype=float)
        self.displays = {d['id']: d for d in spds['displays']}
        self.target_xy = tuple(spds['meta']['whitePoint'])

    def obs(self, set_id: str) -> np.ndarray:
        s = self.sets[set_id]
        return np.column_stack([s['x'], s['y'], s['z']])


def _num(v) -> float:
    if isinstance(v, str):
        v = v.strip()
        if not v:
            return 0.0
        try:
            return float(v)
        except ValueError:
            return 0.0
    return float(v)


# --------------------------------------------------------------------------
# 指标
# --------------------------------------------------------------------------
def record_metrics(one_nm: np.ndarray, ref: Ref, mean_uv):
    """one_nm: (401,3) 该观察者 1 nm 曲线。返回 metrics 字典。"""
    step = ref.grid[2]
    xyz = integrate(ref.d65, one_nm, step)
    cxy = xy_of(xyz)
    cuv = uv76(xyz)

    # 窄带屏敏感度：HX3110 vs RGB 激光，用 CIE 1931 2° 校准到 D65 后按本观察者读
    cal = ref.obs('cie1931-2')
    a, b = ref.displays['sony-hx3110'], ref.displays['rgb-laser']
    spdA, spdB = calibrate_pair([a['r'], a['g'], a['b']], [b['r'], b['g'], b['b']],
                                cal, ref.target_xy, step)
    xa = integrate(spdA, one_nm, step)
    xb = integrate(spdB, one_nm, step)
    omf = float(np.linalg.norm(uv76(xb) - uv76(xa)))

    return {
        'd65Xy': [round(float(cxy[0]), 5), round(float(cxy[1]), 5)],
        'd65Duv': None,  # 由调用方在得到数据集均值后回填
        'omfLaser': round(omf, 6),
        'peakZNm': int(round(380 + 1.0 * int(np.argmax(one_nm[:, 2])))),
        'peakYNm': int(round(380 + 1.0 * int(np.argmax(one_nm[:, 1])))),
    }, cuv


def summarise(stack: np.ndarray):
    """stack: (n_records, n_wl, 3) → mean / p05 / p95 各 (n_wl,3)。"""
    mean = stack.mean(axis=0)
    p05 = np.percentile(stack, 5, axis=0)
    p95 = np.percentile(stack, 95, axis=0)
    return mean, p05, p95


def pack_curve(arr: np.ndarray):
    """(n_wl,3) → {'x':[],'y':[],'z':[]}"""
    return {'x': round_sig(arr[:, 0]), 'y': round_sig(arr[:, 1]), 'z': round_sig(arr[:, 2])}


# --------------------------------------------------------------------------
# 数据集 1/2：Asano 151 个体 与 Asano 10 分类
# --------------------------------------------------------------------------
def load_asano(path: str):
    """返回 {fov: (wl, xyz[n_wl, n_obs]), 'params': {...}}，原表就是 XYZ。"""
    wb = xlrd.open_workbook(path)
    out = {}
    for fov, sheet in ((2, 'xyz-02deg'), (10, 'xyz-10deg')):
        sh = wb.sheet_by_name(sheet)
        nband_rows = (sh.nrows - 2) // 3
        wl = np.array([_num(sh.cell_value(2 + i, 1)) for i in range(nband_rows)])
        bands = []
        for bi in range(3):
            base = 2 + bi * nband_rows
            vals = np.array([[_num(sh.cell_value(base + i, c)) for c in range(2, sh.ncols)]
                             for i in range(nband_rows)])
            bands.append(vals)
        xyz = np.stack(bands, axis=2)  # (n_wl, n_obs, 3)
        out[fov] = (wl, xyz)

    params = {}
    if 'parameters' in wb.sheet_names():
        sh = wb.sheet_by_name('parameters')
        keys = [sh.cell_value(r, 0) for r in range(sh.nrows)]
        for r, key in enumerate(keys):
            params[key] = [_num(sh.cell_value(r, c)) for c in range(1, sh.ncols)]
    other = {}
    if 'Other Info' in wb.sheet_names():
        sh = wb.sheet_by_name('Other Info')
        for r in range(sh.nrows):
            other[sh.cell_value(r, 0)] = [sh.cell_value(r, c) for c in range(1, sh.ncols)]
    return out, params, other


def build_asano_151(ref: Ref):
    (data, params, other) = load_asano(os.path.join(RAW, 'asano', 'Data_151Obs.xls'))
    wl5, xyz5 = data[2]                        # (79, 151, 3)
    n_obs = xyz5.shape[1]
    dst1 = grid(*GRID_1NM)
    dst5 = grid(*GRID_5NM)

    # 1 nm 用于指标计算，5 nm 用于存储
    one = np.zeros((len(dst1), n_obs, 3))
    five = np.zeros((len(dst5), n_obs, 3))
    for k in range(n_obs):
        one[:, k, :] = resample_pchip(wl5, xyz5[:, k, :], dst1)
        five[:, k, :] = resample_pchip(wl5, xyz5[:, k, :], dst5)

    ages = params.get('Age', [None] * n_obs)
    lens = params.get('Lens [%]', [0.0] * n_obs)
    mac = params.get('Macula [%]', [0.0] * n_obs)
    odL = params.get('OD in L [%]', [0.0] * n_obs)
    odM = params.get('OD in M [%]', [0.0] * n_obs)
    odS = params.get('OD in S [%]', [0.0] * n_obs)
    shL = params.get('Shift in L [nm]', [0.0] * n_obs)
    shM = params.get('Shift in M [nm]', [0.0] * n_obs)
    shS = params.get('Shift in S [nm]', [0.0] * n_obs)
    gender = other.get('Gender [Male/Female]', [''] * n_obs)

    records, cuvs = [], []
    for k in range(n_obs):
        age = int(round(ages[k])) if ages[k] is not None else None
        code = f'#{k + 1:03d}'
        m, cuv = record_metrics(one[:, k, :], ref, None)
        cuvs.append(cuv)
        records.append({
            'id': f'asano-151-{k + 1:03d}',
            'idx': k + 1,
            'code': code,
            'zh': f'Asano {code}（{age} 岁 · 2°）' if age else f'Asano {code}（2°）',
            'en': f'Asano {code} ({age}y · 2°)' if age else f'Asano {code} (2°)',
            'fov': '2°',
            'age': age,
            'ageBucket': age_bucket(age),
            'group': 'normal',
            'weight': None,
            'sex': gender[k] if k < len(gender) else '',
            'tokens': ' '.join(x for x in [
                code.strip('#'), f'obs{k + 1}', str(age), age_bucket(age), '2deg', 'normal',
                (gender[k] if k < len(gender) else ''),
            ] if x).lower(),
            'metrics': m,
            'phys': {
                'lens': round(float(lens[k]), 3), 'macular': round(float(mac[k]), 3),
                'dL': round(float(odL[k]), 3), 'dM': round(float(odM[k]), 3), 'dS': round(float(odS[k]), 3),
                'sL': round(float(shL[k]), 3), 'sM': round(float(shM[k]), 3), 'sS': round(float(shS[k]), 3),
            },
            **pack_curve(five[:, k, :]),
        })

    mean_uv = np.mean(cuvs, axis=0)
    for r, cuv in zip(records, cuvs):
        r['metrics']['d65Duv'] = round(float(np.linalg.norm(cuv - mean_uv)), 6)

    ages_valid = [r['age'] for r in records if r['age'] is not None]
    stack = np.stack([np.column_stack([r['x'], r['y'], r['z']]) for r in records], axis=0)
    mean, p05, p95 = summarise(stack)
    meta = {
        'id': 'asano-151',
        'zh': 'Asano 151 名色觉正常个体',
        'en': 'Asano 151 Individual Observers',
        'category': 'individual',
        'grid': {'start': int(GRID_5NM[0]), 'end': int(GRID_5NM[1]), 'step': int(GRID_5NM[2]),
                 'count': int(len(dst5))},
        'normalisation': 'equal-energy normalised XYZ (per observer, ∫x̄≈∫ȳ≈∫z̄); native 5 nm 390–780 nm, zero-padded below 390 nm',
        'refStandardId': 'cie2015-2',
        'license': 'License Not Specified (Zenodo 3252742) — local only, not redistributed',
        'doi': '10.5281/zenodo.3252742',
        'sourceZh': 'Asano & Fairchild (2016), PLOS ONE 11(3):e0145671 · RIT MCSL · Zenodo 3252742',
        'sourceEn': 'Asano & Fairchild (2016), PLOS ONE 11(3):e0145671 · RIT MCSL · Zenodo 3252742',
        'fovs': ['2°'],
    }
    summary = {
        'count': len(records),
        'mean': pack_curve(mean), 'p05': pack_curve(p05), 'p95': pack_curve(p95),
        'd65MeanUv': [round(float(mean_uv[0]), 5), round(float(mean_uv[1]), 5)],
        'facets': {
            'fov': ['2°'],
            'ageRange': [min(ages_valid), max(ages_valid)] if ages_valid else None,
            'ageBuckets': ordered_age_buckets(records),
            'groups': ['normal'],
        },
        'presets': _pick_presets(records),
    }
    return meta, summary, records


def build_asano_cat10(ref: Ref):
    data, params, _ = load_asano(os.path.join(RAW, 'asano', 'Data_10CatObs.xls'))
    dst1 = grid(*GRID_1NM)
    records, cuvs = [], []
    for fov in (2, 10):
        wl5, xyz5 = data[fov]
        n_obs = xyz5.shape[1]
        ages = params.get('Age', [None] * n_obs)
        for k in range(n_obs):
            one = resample_pchip(wl5, xyz5[:, k, :], dst1)
            age = int(round(ages[k])) if ages[k] is not None else None
            code = f'Cat{k + 1:02d}'
            m, cuv = record_metrics(one, ref, None)
            cuvs.append(cuv)
            records.append({
                'id': f'asano-cat10-{fov}-{k + 1:02d}',
                'idx': len(records) + 1,
                'code': code,
                'zh': f'Asano {code}（{age} 岁 · {fov}°）',
                'en': f'Asano {code} ({age}y · {fov}°)',
                'fov': f'{fov}°',
                'age': age,
                'ageBucket': age_bucket(age),
                'group': 'categorical',
                'weight': None,
                'sex': '',
                'tokens': ' '.join([code.lower(), f'cat{k + 1}', str(age), age_bucket(age),
                                    f'{fov}deg', 'categorical']).lower(),
                'metrics': m,
                'phys': {
                    'lens': round(float(params.get('Lens [%]', [0] * n_obs)[k]), 3),
                    'macular': round(float(params.get('Macula [%]', [0] * n_obs)[k]), 3),
                    'dL': round(float(params.get('OD in L [%]', [0] * n_obs)[k]), 3),
                    'dM': round(float(params.get('OD in M [%]', [0] * n_obs)[k]), 3),
                    'dS': round(float(params.get('OD in S [%]', [0] * n_obs)[k]), 3),
                    'sL': round(float(params.get('Shift in L [nm]', [0] * n_obs)[k]), 3),
                    'sM': round(float(params.get('Shift in M [nm]', [0] * n_obs)[k]), 3),
                    'sS': round(float(params.get('Shift in S [nm]', [0] * n_obs)[k]), 3),
                },
                **pack_curve(one),
            })
    mean_uv = np.mean(cuvs, axis=0)
    for r, cuv in zip(records, cuvs):
        r['metrics']['d65Duv'] = round(float(np.linalg.norm(cuv - mean_uv)), 6)

    stack = np.stack([np.column_stack([r['x'], r['y'], r['z']]) for r in records], axis=0)
    mean, p05, p95 = summarise(stack)
    meta = {
        'id': 'asano-cat10',
        'zh': 'Asano 10 分类观察者',
        'en': 'Asano 10 Categorical Observers',
        'category': 'categorical',
        'grid': {'start': 380, 'end': 780, 'step': 1, 'count': len(dst1)},
        'normalisation': 'equal-energy normalised XYZ; derived at 1 nm by PCHIP from native 5 nm 390–780 nm, zero-padded below 390 nm',
        'refStandardId': 'cie2015-2',
        'license': 'License Not Specified (Zenodo 3252742) — local only, not redistributed',
        'doi': '10.5281/zenodo.3252742',
        'sourceZh': 'Asano & Fairchild (2020), RIT MCSL · Zenodo 3252742（2°/10° 各 10 套 k-medoids 聚类代表观察者）',
        'sourceEn': 'Asano & Fairchild (2020), RIT MCSL · Zenodo 3252742 (10 k-medoids categorical observers each for 2° and 10°)',
        'fovs': ['2°', '10°'],
    }
    summary = {
        'count': len(records),
        'mean': pack_curve(mean), 'p05': pack_curve(p05), 'p95': pack_curve(p95),
        'd65MeanUv': [round(float(mean_uv[0]), 5), round(float(mean_uv[1]), 5)],
        'facets': {
            'fov': ['2°', '10°'],
            'ageRange': [min(r['age'] for r in records), max(r['age'] for r in records)],
            'ageBuckets': ordered_age_buckets(records),
            'groups': ['categorical'],
        },
        'presets': {
            'representative': [r['id'] for r in records[:3]],
            'extremes': [r['id'] for r in sorted(records, key=lambda r: -r['metrics']['d65Duv'])[:3]],
        },
    }
    return meta, summary, records


# --------------------------------------------------------------------------
# 数据集 3/4：Stiles & Burch 个体实测（RGB → XYZ）
# --------------------------------------------------------------------------
def _sb_matrix(ref: Ref, target_id: str) -> np.ndarray:
    """按三个原色波长处的目标标准观察者 CMF 值构造 RGB→XYZ 的列。"""
    obs = ref.obs(target_id)
    wl = grid(*ref.grid)
    cols = []
    for cm in PRIMARIES_CM:
        lam = 1e7 / cm
        c = np.array([np.interp(lam, wl, obs[:, i]) for i in range(3)])
        cols.append(c)
    return np.column_stack(cols)   # M[xyz][channel]


def _sb_to_xyz(wn: np.ndarray, rgb: np.ndarray, M: np.ndarray, dst: np.ndarray) -> np.ndarray:
    """rgb: (n_wn, n_obs, 3) 按波数等间隔。在波数域 PCHIP 后左乘 M。"""
    wn_dst = 1e7 / dst
    order = np.argsort(wn)
    ws = wn[order]
    n_obs = rgb.shape[1]
    out = np.zeros((len(dst), n_obs, 3))
    for k in range(n_obs):
        interp = np.zeros((len(dst), 3))
        for c in range(3):
            f = PchipInterpolator(ws, rgb[order, k, c], extrapolate=False)
            interp[:, c] = np.nan_to_num(f(wn_dst), nan=0.0)
        out[:, k, :] = interp @ M.T
    return out


def _self_check_sb_matrix(M: np.ndarray, ref: Ref) -> None:
    """10° 的构造矩阵应与公开 CIE 1964 RGB→XYZ 矩阵一致。

    公开矩阵本身是 6 位小数，且由 0.1 nm 表积分而来；我们用 data/cmf.json 的
    1 nm 表做线性插值取原色波长处的值，逐元素差异约 5e-4，属于插值/舍入口径
    差异，不是构造错误。这里只在超过 1e-3 时报错，并把实测值打印出来留痕。
    真正有意义的验证是“重建均值 vs 公开 S&B 1959 均值”，见 tests/cmf-datasets.test.mjs。
    """
    ref_m = np.array([[0.341080, 0.189145, 0.387529],
                      [0.139058, 0.837460, 0.073316],
                      [0.0, 0.039553, 2.026200]])
    err = float(np.abs(M - ref_m).max())
    print(f'  · 10° RGB→XYZ 构造矩阵 vs 公开 CIE 1964 矩阵：max|Δ| = {err:.6f}')
    if err > 1e-3:
        raise SystemExit(f'RGB→XYZ 矩阵构造偏离公开矩阵过大（{err}），请检查原色波长或目标观察者')


def build_sb1959(ref: Ref):
    path = os.path.join(RAW, 'cvrl', 'SB10_corrected_indiv_CMFs.xls')
    wb = xlrd.open_workbook(path)
    sh = wb.sheet_by_index(0)
    n_blocks = (sh.ncols - 2) // 3
    wn = np.array([_num(sh.cell_value(r, 0)) for r in range(7, 42)])
    rgb = np.array([[[_num(sh.cell_value(r, 2 + 3 * k + c)) for c in range(3)]
                     for k in range(n_blocks)] for r in range(7, 42)], dtype=float)
    ids = [sh.cell_value(1, 2 + 3 * k) for k in range(n_blocks)]
    ages = [sh.cell_value(3, 2 + 3 * k) for k in range(n_blocks)]
    sexes = [sh.cell_value(2, 2 + 3 * k) for k in range(n_blocks)]
    conds = [sh.cell_value(4, 2 + 3 * k) for k in range(n_blocks)]
    names = [sh.cell_value(5, 2 + 3 * k) for k in range(n_blocks)]

    M = _sb_matrix(ref, 'cie1964-10')
    _self_check_sb_matrix(M, ref)

    dst1, dst5 = grid(*GRID_1NM), grid(*GRID_5NM)
    one = _sb_to_xyz(wn, rgb, M, dst1)
    five = _sb_to_xyz(wn, rgb, M, dst5)

    records, cuvs = [], []
    for k in range(n_blocks):
        age = int(round(float(ages[k])))
        is_repeat = names.count(names[k]) > 1
        uid = names[k].replace('Dr. ', '').replace('Miss ', '').strip()
        m, cuv = record_metrics(one[:, k, :], ref, None)
        cuvs.append(cuv)
        records.append({
            'id': f'sb1959-{k + 1:02d}',
            'idx': k + 1,
            'code': str(ids[k]),
            'zh': f'S&B {ids[k]}（{age} 岁 · 10° · 条件 {conds[k]}）',
            'en': f'S&B {ids[k]} ({age}y · 10° · cond {conds[k]})',
            'fov': '10°',
            'age': age,
            'ageBucket': age_bucket(age),
            'group': f'cond-{conds[k]}',
            'weight': None,
            'sex': sexes[k],
            'repeat': is_repeat,
            'individual': uid,
            'tokens': ' '.join([str(ids[k]).replace('/', ' '), uid.lower(), str(age),
                                age_bucket(age), '10deg', f'cond{conds[k]}']).lower(),
            'metrics': m,
            'phys': None,
            **pack_curve(five[:, k, :]),
        })
    mean_uv = np.mean(cuvs, axis=0)
    for r, cuv in zip(records, cuvs):
        r['metrics']['d65Duv'] = round(float(np.linalg.norm(cuv - mean_uv)), 6)

    stack = np.stack([np.column_stack([r['x'], r['y'], r['z']]) for r in records], axis=0)
    mean, p05, p95 = summarise(stack)
    meta = {
        'id': 'stiles-burch-1959',
        'zh': 'Stiles & Burch 1959 实测 49 人（10°）',
        'en': 'Stiles & Burch 1959 49 Individual Observers (10°)',
        'category': 'individual',
        'grid': {'start': 380, 'end': 780, 'step': 5, 'count': int(len(dst5))},
        'normalisation': 'RGB CMFs (primaries 15500/19000/22500 cm⁻¹) converted to CIE XYZ via the CIE 1964 RGB→XYZ matrix; wavenumber-domain PCHIP, zero outside 392–714 nm',
        'refStandardId': 'cie1964-10',
        'license': 'CVRL academic archive — no explicit redistribution licence; local only',
        'doi': None,
        'sourceZh': 'Stiles & Burch (1959), Optica Acta 6(1) · 个体数据由 CVRL 整理（53 组实测 / 49 位观察者，4 人重复测量）',
        'sourceEn': 'Stiles & Burch (1959), Optica Acta 6(1) · individual data transcribed by CVRL (53 measurement sets / 49 observers; 4 observers measured twice)',
        'fovs': ['10°'],
        'uniqueIndividuals': len(set(names)),
    }
    summary = {
        'count': len(records),
        'uniqueIndividuals': len(set(names)),
        'mean': pack_curve(mean), 'p05': pack_curve(p05), 'p95': pack_curve(p95),
        'd65MeanUv': [round(float(mean_uv[0]), 5), round(float(mean_uv[1]), 5)],
        'facets': {
            'fov': ['10°'],
            'ageRange': [min(r['age'] for r in records), max(r['age'] for r in records)],
            'ageBuckets': ordered_age_buckets(records),
            'groups': sorted({r['group'] for r in records}),
        },
        'presets': {
            'representative': [r['id'] for r in records[:3]],
            'extremes': [r['id'] for r in sorted(records, key=lambda r: -r['metrics']['d65Duv'])[:3]],
        },
    }
    return meta, summary, records


def build_sb1955(ref: Ref):
    path = os.path.join(RAW, 'cvrl', 'SB2_individual_CMF.xls')
    wb = xlrd.open_workbook(path)
    sh = wb.sheet_by_name('Sheet1')
    n_cols = (sh.ncols - 2) // 3
    n_obs = n_cols - 1                       # 最后一列是 MEAN，不是个体
    wn = np.array([_num(sh.cell_value(r, 1)) for r in range(2, sh.nrows)])
    rgb = np.array([[[_num(sh.cell_value(r, 2 + 3 * k + c)) for c in range(3)]
                     for k in range(n_obs)] for r in range(2, sh.nrows)], dtype=float)
    sexes = [str(sh.cell_value(0, 3 + 3 * k)) for k in range(n_obs)]
    ages = [float(str(sh.cell_value(0, 4 + 3 * k)).replace('Age', '').strip()) for k in range(n_obs)]

    M = _sb_matrix(ref, 'cie1931-2')
    dst1, dst5 = grid(*GRID_1NM), grid(*GRID_5NM)
    one = _sb_to_xyz(wn, rgb, M, dst1)
    five = _sb_to_xyz(wn, rgb, M, dst5)

    records, cuvs = [], []
    for k in range(n_obs):
        age = int(round(ages[k]))
        m, cuv = record_metrics(one[:, k, :], ref, None)
        cuvs.append(cuv)
        records.append({
            'id': f'sb1955-{k + 1:02d}',
            'idx': k + 1,
            'code': f'#{k + 1}',
            'zh': f'S&B 1955 #{k + 1}（{age} 岁 · 2°）',
            'en': f'S&B 1955 #{k + 1} ({age}y · 2°)',
            'fov': '2°',
            'age': age,
            'ageBucket': age_bucket(age),
            'group': 'normal',
            'weight': None,
            'sex': sexes[k],
            'tokens': ' '.join([f'obs{k + 1}', str(age), age_bucket(age), '2deg', 'normal',
                                sexes[k]]).lower(),
            'metrics': m,
            'phys': None,
            **pack_curve(five[:, k, :]),
        })
    mean_uv = np.mean(cuvs, axis=0)
    for r, cuv in zip(records, cuvs):
        r['metrics']['d65Duv'] = round(float(np.linalg.norm(cuv - mean_uv)), 6)

    stack = np.stack([np.column_stack([r['x'], r['y'], r['z']]) for r in records], axis=0)
    mean, p05, p95 = summarise(stack)
    meta = {
        'id': 'stiles-burch-1955',
        'zh': 'Stiles & Burch 1955 实测 10 人（2°）',
        'en': 'Stiles & Burch 1955 10 Individual Observers (2°)',
        'category': 'individual',
        'grid': {'start': 380, 'end': 780, 'step': 5, 'count': int(len(dst5))},
        'normalisation': 'RGB CMFs (primaries 15500/19000/22500 cm⁻¹) converted to CIE XYZ via the CIE 1931 RGB→XYZ matrix; wavenumber-domain PCHIP, zero outside 392–727 nm',
        'refStandardId': 'cie1931-2',
        'license': 'CVRL academic archive — no explicit redistribution licence; local only',
        'doi': None,
        'sourceZh': 'Stiles & Burch (1955), Optica Acta 2(4) · 个体数据经 Trezona (1987) 整理、CVRL 转录',
        'sourceEn': 'Stiles & Burch (1955), Optica Acta 2(4) · individual data tabulated by Trezona (1987), transcribed by CVRL',
        'fovs': ['2°'],
    }
    summary = {
        'count': len(records),
        'mean': pack_curve(mean), 'p05': pack_curve(p05), 'p95': pack_curve(p95),
        'd65MeanUv': [round(float(mean_uv[0]), 5), round(float(mean_uv[1]), 5)],
        'facets': {
            'fov': ['2°'],
            'ageRange': [min(r['age'] for r in records), max(r['age'] for r in records)],
            'ageBuckets': ordered_age_buckets(records),
            'groups': ['normal'],
        },
        'presets': {
            'representative': [r['id'] for r in records[:3]],
            'extremes': [r['id'] for r in sorted(records, key=lambda r: -r['metrics']['d65Duv'])[:3]],
        },
    }
    return meta, summary, records


# --------------------------------------------------------------------------
# 数据集 5：CIE 2006 年龄 × 视场（公开）
# --------------------------------------------------------------------------
def build_ciepo06(ref: Ref):
    path = os.path.join(RAW, 'cie2006_grid.json')
    if not os.path.exists(path):
        raise SystemExit('缺少 scripts/data/observers_raw/cie2006_grid.json，'
                         '请先运行 python3 scripts/datasets/fetch_cmf_datasets.py --cie2006')
    raw = json.load(open(path, encoding='utf-8'))
    dst1 = grid(*GRID_1NM)

    records, cuvs = [], []
    for key, c in raw['curves'].items():
        wl = np.array(c['wl'], dtype=float)
        arr = np.stack([np.array(c['x']), np.array(c['y']), np.array(c['z'])], axis=1)
        one = resample_pchip(wl, arr, dst1)
        age, fov = c['age'], c['fov']
        m, cuv = record_metrics(one, ref, None)
        cuvs.append(cuv)
        records.append({
            'id': f'ciepo06-{age}-{fov}',
            'idx': len(records) + 1,
            'code': f'{age}y/{fov}°',
            'zh': f'CIE 2006 {age} 岁 · {fov}°',
            'en': f'CIE 2006 age {age} · {fov}°',
            'fov': f'{fov}°',
            'age': age,
            'ageBucket': age_bucket(age),
            'group': 'cie2006',
            'weight': None,
            'sex': '',
            'tokens': ' '.join([f'age{age}', str(age), age_bucket(age), f'{fov}deg']).lower(),
            'metrics': m,
            'phys': None,
            **pack_curve(one),
        })
    records.sort(key=lambda r: (r['age'], int(r['fov'][:-1])))
    for i, r in enumerate(records):
        r['idx'] = i + 1

    # 记录顺序已按 (age, fov) 重排，cuvs 需同步重排
    by_key = {f"ciepo06-{c['age']}-{c['fov']}": cuv for (c, cuv) in zip(raw['curves'].values(), cuvs)}
    cuvs = [by_key[r['id']] for r in records]
    mean_uv = np.mean(cuvs, axis=0)
    for r, cuv in zip(records, cuvs):
        r['metrics']['d65Duv'] = round(float(np.linalg.norm(cuv - mean_uv)), 6)

    stack = np.stack([np.column_stack([r['x'], r['y'], r['z']]) for r in records], axis=0)
    mean, p05, p95 = summarise(stack)
    meta = {
        'id': 'ciepo06-age-fov',
        'zh': 'CIE 2006 年龄 × 视场生理模型',
        'en': 'CIE 2006 (CIE 170-1/170-2) Age × Field-size Grid',
        'category': 'physiological',
        'grid': {'start': 380, 'end': 780, 'step': 1, 'count': int(len(dst1))},
        'normalisation': 'equal-energy normalised XYZ from CIE 2006 LMS fundamentals; individual deviation = 0 (age-32 / 2° and 10° cases reproduce the CIE 2015 standard observers)',
        'refStandardId': 'cie2015-2',
        'license': 'computed from published CIE 170-1:2006 / 170-2:2015 model equations',
        'doi': '10.25039/TR.170-1.2006',
        'sourceZh': 'CIE 170-1:2006 与 170-2:2015 的晶状体年龄项与视场项；按 Asano, Fairchild & Blondé (2016, PLOS ONE) 的公开模型在“个体偏差 = 0”处求值',
        'sourceEn': 'CIE 170-1:2006 / 170-2:2015 age and field-size terms evaluated at zero individual deviation, following the published Asano, Fairchild & Blondé (2016, PLOS ONE) model',
        'fovs': ['2°', '4°', '6°', '10°'],
    }
    summary = {
        'count': len(records),
        'mean': pack_curve(mean), 'p05': pack_curve(p05), 'p95': pack_curve(p95),
        'd65MeanUv': [round(float(mean_uv[0]), 5), round(float(mean_uv[1]), 5)],
        'facets': {
            'fov': ['2°', '4°', '6°', '10°'],
            'ageRange': [min(r['age'] for r in records), max(r['age'] for r in records)],
            'ageBuckets': ordered_age_buckets(records),
            'groups': ['cie2006'],
        },
        'presets': {
            'representative': ['ciepo06-20-2', 'ciepo06-50-2', 'ciepo06-80-2'],
            'extremes': [r['id'] for r in sorted(records, key=lambda r: -r['metrics']['d65Duv'])[:3]],
        },
    }
    return meta, summary, records


def _pick_presets(records):
    """代表样本：中位离群度附近 3 条，保证默认勾选有可见差异。"""
    ordered = sorted(records, key=lambda r: r['metrics']['d65Duv'])
    mid = ordered[len(ordered) // 2]
    picked = [mid]
    for r in ordered:
        if len(picked) >= 3:
            break
        if r['id'] not in {p['id'] for p in picked}:
            picked.append(r)
    return {
        'representative': [r['id'] for r in picked],
        'extremes': [r['id'] for r in ordered[-3:]],
    }


# --------------------------------------------------------------------------
# 写盘
# --------------------------------------------------------------------------
def catalog_entry(meta, summary, records, file_path, size_bytes, fovs, count, **extra):
    entry = {
        'id': meta['id'],
        'zh': meta['zh'],
        'en': meta['en'],
        'category': meta['category'],
        'fovs': fovs,
        'count': count,
        'grid': meta['grid'],
        'license': meta['license'],
        'doi': meta.get('doi'),
        'sourceZh': meta['sourceZh'],
        'sourceEn': meta['sourceEn'],
        'file': file_path,
        'bytes': size_bytes,
        'defaultPicks': summary['presets']['representative'],
        'facets': summary['facets'],
    }
    entry.update(extra)
    return entry


def write_json(path: str, obj, pretty: bool = False) -> int:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        if pretty:
            json.dump(obj, f, ensure_ascii=False, indent=2)
            f.write('\n')
        else:
            json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
    return os.path.getsize(path)


def main() -> int:
    ref = Ref()
    print('构建观察者研究数据集…')

    builders = [
        ('ciepo06-age-fov', build_ciepo06),
        ('asano-cat10', build_asano_cat10),
        ('asano-151', build_asano_151),
        ('stiles-burch-1959', build_sb1959),
        ('stiles-burch-1955', build_sb1955),
    ]

    public_entries, local_entries = [], []
    for ds_id, fn in builders:
        print(f'\n== {ds_id} ==')
        meta, summary, records = fn(ref)
        payload = {'meta': meta, 'summary': summary, 'records': records}
        published = ds_id in PUBLISHED
        out_dir = PUBLIC_DIR if published else LOCAL_DIR
        out_path = os.path.join(out_dir, f'{ds_id}.json')
        size = write_json(out_path, payload)
        print(f'  · {len(records)} 条记录 → {os.path.relpath(out_path, ROOT)} ({size / 1024:.0f} KB)')
        short = SHORT_NAMES.get(ds_id, {})
        entry = catalog_entry(meta, summary, records,
                              file_path=f"{'cmf/datasets' if published else 'assets/js/local/cmf-datasets'}/{ds_id}.json",
                              size_bytes=size, fovs=meta['fovs'], count=len(records),
                              published=published,
                              uniqueIndividuals=meta.get('uniqueIndividuals'),
                              shortZh=short.get('zh'), shortEn=short.get('en'))
        (public_entries if published else local_entries).append(entry)

    today = date.today().isoformat()
    public_catalog = {'version': 1, 'generatedAt': today, 'datasets': public_entries}
    local_catalog = {'version': 1, 'generatedAt': today, 'datasets': local_entries}

    p_index = write_json(os.path.join(PUBLIC_DIR, 'index.json'), public_catalog, pretty=True)
    p_data = write_json(os.path.join(ROOT, 'data', 'cmfDatasets.json'), public_catalog, pretty=True)
    l_index = write_json(os.path.join(LOCAL_DIR, 'index.json'), local_catalog, pretty=True)

    print(f'\n公开目录：static/cmf/datasets/index.json ({p_index} B) · data/cmfDatasets.json ({p_data} B)')
    print(f'本机目录：assets/js/local/cmf-datasets/index.json ({l_index} B) — 不入库')
    print(f'公开 {len(public_entries)} 个 / 本机 {len(local_entries)} 个')
    return 0


if __name__ == '__main__':
    sys.exit(main())
