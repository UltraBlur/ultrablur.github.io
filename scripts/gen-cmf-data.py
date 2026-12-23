#!/usr/bin/env python3
"""生成 CMF 预览器与 OMF 模拟器的数据文件（与 tool-cmf.js / cmf-math.js / sync_check.mjs 口径一致）：
  - data/cmf.json          (6 套观察者: CIE 1931 2°, 1964 10°, 2015 2°/10°, Judd-Vos 1978 2°, Potera 10° + Planckian 表)
  - data/displaySpds.json  (4 套自测显示基材: Sony BVM-HX3110, CINITY X LED, ASUS PG32UCDM, Christie CP4455-RGB + 4 套公开实测 + 2 套参考模型 + D65 光谱)

用法：uv run --with colour-science --with numpy python scripts/gen-cmf-data.py
（实测光谱的源文件已随仓库放在 scripts/data/captured/，默认参数直接读它们；
 只有换新测量时才需要 --hx3110 / --cinity / --pg32ucdm / --cp4455 指向其它目录。）

网格口径：380–780 nm，1 nm 步进（401 点）。
显示基材归一化口径：R/G/B 各自乘以常系数，使等驱动 (1, 1, 1) 在 CIE 1931 2° 下精确给出 D65 白点 (0.3127, 0.3290, Y=1)。
"""
import argparse
import csv
import json
import math
import os

import numpy as np
import scipy.io
from scipy.interpolate import PchipInterpolator
import colour

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(HERE, "data")
SCRIPT_DATA = os.path.join(HERE, "scripts", "data")
WL = np.arange(380, 781, 1, dtype=float)  # 401 points
GRID = {"start": 380, "end": 780, "step": 1, "count": 401}
D65_XY = [0.3127, 0.3290]


def round_list(arr, digits=6):
    out = []
    for v in arr:
        f = float(v)
        out.append(0 if abs(f) < 10 ** (-digits) else round(f, digits))
    return out


def sample_cmf_from_colour(key):
    msds = colour.MSDS_CMFS[key]
    src_wl = np.asarray(msds.wavelengths, dtype=float)
    src_val = np.asarray(msds.values, dtype=float)
    wmin, wmax = float(src_wl[0]), float(src_wl[-1])
    out = np.zeros((len(WL), 3), dtype=float)
    mask = (WL >= wmin) & (WL <= wmax)
    for ch in range(3):
        out[mask, ch] = np.interp(WL[mask], src_wl, src_val[:, ch])
    return out


def load_xyz_csv(path):
    wls, vals = [], []
    with open(path, "r", encoding="utf-8") as fh:
        for row in csv.reader(fh):
            if len(row) < 4:
                continue
            try:
                w = float(row[0])
                x, y, z = float(row[1]), float(row[2]), float(row[3])
            except ValueError:
                continue
            wls.append(w)
            vals.append([x, y, z])
    src_wl = np.asarray(wls, dtype=float)
    src_val = np.asarray(vals, dtype=float)
    wmin, wmax = float(src_wl[0]), float(src_wl[-1])
    out = np.zeros((len(WL), 3), dtype=float)
    mask = (WL >= wmin) & (WL <= wmax)
    for ch in range(3):
        out[mask, ch] = np.interp(WL[mask], src_wl, src_val[:, ch])
    return out


def sample_illuminant(name):
    sd = colour.SDS_ILLUMINANTS[name]
    src_wl = np.asarray(sd.wavelengths, dtype=float)
    src_val = np.asarray(sd.values, dtype=float)
    out = np.interp(WL, src_wl, src_val, left=0.0, right=0.0)
    idx560 = int(560 - 380)
    if out[idx560] > 0:
        out = out / out[idx560]
    return out


def read_spd_csv(path):
    wls, vals = [], []
    with open(path, "r", encoding="utf-8") as fh:
        for row in csv.reader(fh):
            if len(row) < 2:
                continue
            try:
                w = float(row[0])
                v = float(row[1])
            except ValueError:
                continue
            wls.append(w)
            vals.append(max(0.0, v))
    src_wl = np.asarray(wls, dtype=float)
    src_val = np.asarray(vals, dtype=float)
    return np.interp(WL, src_wl, src_val, left=0.0, right=0.0)


def load_iset_mat(path):
    """读取 Stanford ISETCam Display .mat 文件（MIT 开源），单调三次插值到 380–780 nm 1 nm。"""
    m = scipy.io.loadmat(path, simplify_cells=True)
    d = m.get("d", m)
    wl = np.asarray(d["wave"], dtype=float)
    spd = np.asarray(d["spd"], dtype=float)
    out = []
    for ch in range(3):
        vals = np.maximum(0.0, spd[:, ch])
        interp = PchipInterpolator(wl, vals, extrapolate=False)
        arr = interp(WL)
        arr = np.where(np.isfinite(arr), np.maximum(0.0, arr), 0.0)
        out.append(arr)
    return out[0], out[1], out[2]


def load_jov_woled_csv(path):
    """读取 Abu Haila et al. (2025) Zenodo 13970348 ASUS ROG Swift OLED (LG WOLED) 实测 CSV。"""
    with open(path, "r", encoding="utf-8") as fh:
        rows = list(csv.reader(fh))
    wl = np.array([float(x) for x in rows[1][1:]], dtype=float)
    out = []
    for r_idx in (2, 3, 4):  # R, G, B
        vals = np.maximum(0.0, np.array([float(x) for x in rows[r_idx][1:]], dtype=float))
        interp = PchipInterpolator(wl, vals, extrapolate=False)
        arr = interp(WL)
        arr = np.where(np.isfinite(arr), np.maximum(0.0, arr), 0.0)
        out.append(arr)
    return out[0], out[1], out[2]


def gauss(mu, fwhm, amp=1.0):
    sigma = fwhm / (2.0 * math.sqrt(2.0 * math.log(2.0)))
    return amp * np.exp(-0.5 * ((WL - mu) / sigma) ** 2)


def normalise_display_to_d65(r, g, b, cmf31):
    """缩放 R/G/B 通道使等驱动 (1,1,1) 在 CIE 1931 2° 下给出 D65 (0.3127, 0.3290, Y=1)。"""
    x, y = D65_XY
    target = np.array([x / y, 1.0, (1.0 - x - y) / y], dtype=float)
    M = np.column_stack([np.dot(r, cmf31), np.dot(g, cmf31), np.dot(b, cmf31)])
    w = np.linalg.solve(M, target)
    return r * w[0], g * w[1], b * w[2]


def build_planckian_table(cmf31):
    """按 mired 均匀生成 1500K–25000K 的普朗克轨迹表 [T, u1960, v1960]（CIE 1931 2°）。"""
    c2 = 1.4388e-2  # ITS-90 m·K
    wl_m = WL * 1e-9
    wl_um5 = (WL * 1e-3) ** 5
    rows = []
    # 从 40 mired (25000 K) 到 660 mired (~1515 K)，每 2 mired 一点（311 点）
    for mired in range(40, 662, 2):
        T = 1e6 / mired
        rad = 1.0 / (wl_um5 * (np.exp(c2 / (wl_m * T)) - 1.0))
        xyz = np.dot(rad, cmf31)
        d = xyz[0] + 15.0 * xyz[1] + 3.0 * xyz[2]
        u = float(4.0 * xyz[0] / d)
        v = float(6.0 * xyz[1] / d)
        rows.append([round(T, 2), round(u, 7), round(v, 7)])
    return rows


def gen_cmf_json(judd_vos_path, potera_path):
    cmf_specs = [
        (
            "cie1931-2",
            "CIE 1931 2°",
            "CIE 1931 2°",
            "2°",
            1931,
            "CIE 1931 2 Degree Standard Observer",
            "CIE 1931 Standard Colorimetric Observer (doi:10.25039/CIE.DS.xvudnb9b)",
            "行业默认标定基准；绝大多数传统色度计与显示校准规范的目标观察者。",
            "Industry baseline for display calibration and colorimetric instrumentation.",
        ),
        (
            "cie1964-10",
            "CIE 1964 10°",
            "CIE 1964 10°",
            "10°",
            1964,
            "CIE 1964 10 Degree Standard Observer",
            "CIE 1964 Supplementary Standard Colorimetric Observer (doi:10.25039/CIE.DS.sqksu2n5)",
            "传统大视场标准观察者（>4° 视场），常用于工业表面色与大面积评估。",
            "Classical large-field (>4°) observer widely used in surface colourimetry.",
        ),
        (
            "cie2015-2",
            "CIE 2015 2° (170-2)",
            "CIE 2015 2° (170-2)",
            "2°",
            2015,
            "CIE 2015 2 Degree Standard Observer",
            "CIE 170-2:2015 Cone-Fundamental-Based 2° XYZ (doi:10.25039/CIE.DS.548rw69q)",
            "基于 Stockman & Sharpe 锥体响应的现代 2° 生理学观察者，修正 1931 短波蓝紫区低估。",
            "Modern 2° cone-fundamental-based observer correcting CIE 1931 short-wavelength underestimation.",
        ),
        (
            "cie2015-10",
            "CIE 2015 10° (170-2)",
            "CIE 2015 10° (170-2)",
            "10°",
            2015,
            "CIE 2015 10 Degree Standard Observer",
            "CIE 170-2:2015 Cone-Fundamental-Based 10° XYZ (doi:10.25039/CIE.DS.dm6qiig7)",
            "现代 10° 生理学观察者，广色域监视器与近距离大屏视觉匹配的常用参考。",
            "Modern 10° physiological observer commonly used for wide-gamut display visual matching.",
        ),
    ]

    sets = []
    cmf31 = None
    for cid, zh, en, fov, year, col_key, source, note, note_en in cmf_specs:
        arr = sample_cmf_from_colour(col_key)
        if cid == "cie1931-2":
            cmf31 = arr
        sets.append(
            {
                "id": cid,
                "zh": zh,
                "en": en,
                "fov": fov,
                "year": year,
                "source": source,
                "note": note,
                "note_en": note_en,
                "x": round_list(arr[:, 0], 6),
                "y": round_list(arr[:, 1], 6),
                "z": round_list(arr[:, 2], 6),
            }
        )

    # Judd-Vos 1978 2° (CVRL)
    jv_arr = load_xyz_csv(judd_vos_path)
    sets.append(
        {
            "id": "judd-voss-2",
            "zh": "Judd-Vos 1978 2°",
            "en": "Judd-Vos 1978 2°",
            "fov": "2°",
            "year": 1978,
            "source": "Judd (1951) / Vos (1978) modified CIE 1931 2° observer (CVRL ciexyzjv.csv)",
            "note": "CIE 1931 的经典短波修正版，长期用于广播级 OLED 参考监视器的替代白点匹配。",
            "note_en": "Classic short-wavelength revision of CIE 1931 2°, historically used for OLED reference white matching.",
            "x": round_list(jv_arr[:, 0], 6),
            "y": round_list(jv_arr[:, 1], 6),
            "z": round_list(jv_arr[:, 2], 6),
        }
    )

    # Potera 10° CMF (Dynamico, 2026, Apache-2.0)
    pot_arr = load_xyz_csv(potera_path)
    sets.append(
        {
            "id": "potera-10",
            "zh": "Potera 10° (2026)",
            "en": "Potera 10° (2026)",
            "fov": "10°",
            "year": 2026,
            "source": "Dynamico (2026) Potera CMF v1.0.0, Apache-2.0 (doi:10.5281/zenodo.21446604)",
            "note": "面向现代窄带显示与跨屏匹配优化的 10° 锥体基本函数衍生 XYZ（以个体观察者覆盖率为目标构建）。",
            "note_en": "10° cone-fundamental-based XYZ optimised for modern narrow-band displays and individual observer coverage.",
            "x": round_list(pot_arr[:, 0], 6),
            "y": round_list(pot_arr[:, 1], 6),
            "z": round_list(pot_arr[:, 2], 6),
        }
    )

    out = {
        "meta": {"grid": GRID},
        "planckian": build_planckian_table(cmf31),
        "sets": sets,
    }
    path = os.path.join(DATA, "cmf.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    return path, out, cmf31


def gen_display_spds_json(cmf31, hx3110_dir, cinity_dir, pg32ucdm_dir, cp4455_dir):
    d65 = sample_illuminant("D65")
    displays = []

    def add_disp(did, kind, zh, en, source, source_en, r, g, b):
        rn, gn, bn = normalise_display_to_d65(r, g, b, cmf31)
        displays.append(
            {
                "id": did,
                "kind": kind,
                "zh": zh,
                "en": en,
                "source": source,
                "source_en": source_en,
                "r": round_list(rn, 6),
                "g": round_list(gn, 6),
                "b": round_list(bn, 6),
            }
        )

    # 1. 实测：Sony BVM-HX3110
    hx_r = read_spd_csv(os.path.join(hx3110_dir, "HX3110_SPD_RED_Rec.2020-D65-Gamma26.csv"))
    hx_g = read_spd_csv(os.path.join(hx3110_dir, "HX3110_SPD_Green_Rec.2020-D65-Gamma26.csv"))
    hx_b = read_spd_csv(os.path.join(hx3110_dir, "HX3110_SPD_BLUE_Rec.2020-D65-Gamma26.csv"))
    add_disp(
        "sony-hx3110",
        "measured",
        "Sony BVM-HX3110（实测 · 双层 LCD）",
        "Sony BVM-HX3110 (Measured · Dual-cell LCD)",
        "实测光谱（261009_HX3110_SPD，Rec.2020-D65-Gamma26 R/G/B，R 632 nm / G 528 nm / B 453 nm）",
        "Measured SPD (261009_HX3110_SPD, Rec.2020-D65-Gamma26 R/G/B, peaks 632 / 528 / 453 nm)",
        hx_r, hx_g, hx_b,
    )

    # 2. 实测：CINITY X LED 影院屏（两轮 Native RGB 均值，校验 White 加性）
    cin_r = 0.5 * (
        read_spd_csv(os.path.join(cinity_dir, "RGB_MCGD_2026-08-28_14.16.22.351444.csv"))
        + read_spd_csv(os.path.join(cinity_dir, "RGB_MCGD_2026-08-28_14.19.43.871906.csv"))
    )
    cin_g = 0.5 * (
        read_spd_csv(os.path.join(cinity_dir, "RGB_MCGD_2026-08-28_14.17.14.090178.csv"))
        + read_spd_csv(os.path.join(cinity_dir, "RGB_MCGD_2026-08-28_14.20.16.902872.csv"))
    )
    cin_b = 0.5 * (
        read_spd_csv(os.path.join(cinity_dir, "RGB_MCGD_2026-08-28_14.17.33.381060.csv"))
        + read_spd_csv(os.path.join(cinity_dir, "RGB_MCGD_2026-08-28_14.20.49.257530.csv"))
    )
    cin_w = read_spd_csv(os.path.join(cinity_dir, "RGB_MCGD_2026-08-28_14.17.54.317325.csv"))
    add_err = abs(float(np.sum(cin_r + cin_g + cin_b)) - float(np.sum(cin_w))) / float(np.sum(cin_w))
    print(f"CINITY X LED additivity error vs measured White: {add_err * 100:.3f}%")
    add_disp(
        "cinity-x-led",
        "measured",
        "CINITY X LED 影院屏（实测 · 直显 LED）",
        "CINITY X LED Cinema (Measured · Direct-view LED)",
        "实测光谱（260828_CINITY-X-DFD/NativeRGB 两轮均值，加性误差约 0.21%，R 633 nm / G 528 nm / B 462 nm）",
        "Measured SPD (260828_CINITY-X-DFD/NativeRGB 2-sweep average, additivity error ~0.21%, peaks 633 / 528 / 462 nm)",
        cin_r, cin_g, cin_b,
    )

    # 3. 实测：ASUS PG32UCDM（QD-OLED 显示器，JETI specbos 2501 原生 RGB，校验 White 加性）
    pg_r = read_spd_csv(os.path.join(pg32ucdm_dir, "PG32UCDM_RED_2026-12-24.csv"))
    pg_g = read_spd_csv(os.path.join(pg32ucdm_dir, "PG32UCDM_GREEN_2026-12-24.csv"))
    pg_b = read_spd_csv(os.path.join(pg32ucdm_dir, "PG32UCDM_BLUE_2026-12-24.csv"))
    pg_w = read_spd_csv(os.path.join(pg32ucdm_dir, "PG32UCDM_WHITE_2026-12-24.csv"))
    pg_add_err = abs(float(np.sum(pg_r + pg_g + pg_b)) - float(np.sum(pg_w))) / float(np.sum(pg_w))
    print(f"ASUS PG32UCDM additivity error vs measured White: {pg_add_err * 100:.3f}%")
    add_disp(
        "asus-pg32ucdm",
        "measured",
        "ASUS PG32UCDM（实测 · QD-OLED）",
        "ASUS PG32UCDM (Measured · QD-OLED)",
        "实测光谱（JETI specbos 2501，2026-12-24 原生 R/G/B，加性误差约 1.14%，R 638 nm / G 532 nm / B 452 nm）",
        "Measured SPD (JETI specbos 2501, 2026-12-24 native R/G/B, additivity error ~1.14%, peaks 638 / 532 / 452 nm)",
        pg_r, pg_g, pg_b,
    )

    # 4. 实测：Christie CP4455-RGB（RGB 激光电影放映机，JETI specbos 2501 原生 RGB，校验 White 加性）
    cp_r = read_spd_csv(os.path.join(cp4455_dir, "CP4455-F-108nit_RED_2026-12-24.csv"))
    cp_g = read_spd_csv(os.path.join(cp4455_dir, "CP4455-F-108nit_GREEN_2026-12-24.csv"))
    cp_b = read_spd_csv(os.path.join(cp4455_dir, "CP4455-F-108nit_BLUE_2026-12-24.csv"))
    cp_w = read_spd_csv(os.path.join(cp4455_dir, "CP4455-F-108nit_WHITE_2026-12-24.csv"))
    cp_add_err = abs(float(np.sum(cp_r + cp_g + cp_b)) - float(np.sum(cp_w))) / float(np.sum(cp_w))
    print(f"Christie CP4455-RGB additivity error vs measured White: {cp_add_err * 100:.3f}%")
    add_disp(
        "christie-cp4455",
        "measured",
        "Christie CP4455-RGB（实测 · RGB 激光放映）",
        "Christie CP4455-RGB (Measured · RGB Laser)",
        "实测光谱（JETI specbos 2501，2026-12-24 CP4455-F-108nit 原生 R/G/B，加性误差约 0.08%，R 636 nm / G 532 nm / B 459 nm）",
        "Measured SPD (JETI specbos 2501, 2026-12-24 CP4455-F-108nit native R/G/B, additivity error ~0.08%, peaks 636 / 532 / 459 nm)",
        cp_r, cp_g, cp_b,
    )

    # 3. 公开实测：Sony Trinitron CRT（Stanford ISETCam / UW Horwitz Lab, MIT, 5 nm）
    crt_r, crt_g, crt_b = load_iset_mat(os.path.join(SCRIPT_DATA, "CRT-Sony-HorwitzLab.mat"))
    add_disp(
        "crt", "measured", "Sony Trinitron CRT（公开实测）", "Sony Trinitron CRT (Public Measured)",
        "公开实测光谱（Stanford ISETCam / UW Horwitz Lab CRT-Sony-HorwitzLab.mat，MIT 许可，5 nm 实测 PCHIP 重采样）",
        "Public measured SPD (Stanford ISETCam / UW Horwitz Lab CRT-Sony-HorwitzLab.mat, MIT license, 5 nm PCHIP resampled)",
        crt_r, crt_g, crt_b,
    )

    # 4. 公开实测：Apple W-LED LCD（Stanford ISETCam LCD-Apple.mat, MIT, 4 nm）
    wled_r, wled_g, wled_b = load_iset_mat(os.path.join(SCRIPT_DATA, "LCD-Apple.mat"))
    add_disp(
        "wled", "measured", "Apple W-LED LCD（公开实测）", "Apple W-LED LCD (Public Measured)",
        "公开实测光谱（Stanford ISETCam LCD-Apple.mat，MIT 许可，4 nm 实测 PCHIP 重采样）",
        "Public measured SPD (Stanford ISETCam LCD-Apple.mat, MIT license, 4 nm PCHIP resampled)",
        wled_r, wled_g, wled_b,
    )

    # 5. 公开实测：Sony RGB OLED（Stanford ISETCam OLED-Sony.mat, MIT, 4 nm）
    roled_r, roled_g, roled_b = load_iset_mat(os.path.join(SCRIPT_DATA, "OLED-Sony.mat"))
    add_disp(
        "rgb-oled", "measured", "Sony RGB OLED（公开实测）", "Sony RGB OLED (Public Measured)",
        "公开实测光谱（Stanford ISETCam OLED-Sony.mat，MIT 许可，4 nm 实测 PCHIP 重采样）",
        "Public measured SPD (Stanford ISETCam OLED-Sony.mat, MIT license, 4 nm PCHIP resampled)",
        roled_r, roled_g, roled_b,
    )

    # 6. 公开实测：ASUS ROG Swift OLED / LG WOLED（Abu Haila et al. 2025, JOV / Zenodo 13970348, CC-BY-4.0）
    woled_r, woled_g, woled_b = load_jov_woled_csv(os.path.join(SCRIPT_DATA, "ASUS_WOLED_Zenodo13970348.csv"))
    add_disp(
        "woled", "measured", "LG WOLED / ASUS OLED（公开实测）", "LG WOLED / ASUS OLED (Public Measured)",
        "公开实测光谱（Abu Haila et al. 2025, Journal of Vision, doi:10.5281/zenodo.13970348, CC-BY-4.0，i1Pro 实测）",
        "Public measured SPD (Abu Haila et al. 2025, Journal of Vision, doi:10.5281/zenodo.13970348, CC-BY-4.0, i1Pro)",
        woled_r, woled_g, woled_b,
    )

    # 7. 公开文献参数校准模型：QD-OLED（DisplayDaily / RTINGS 实测峰值 455 / 530 / 636 nm，FWHM 22 / 29 / 32 nm）
    qd_r = gauss(636, 32.0, 1.0)
    qd_g = gauss(530, 29.0, 1.0)
    qd_b = gauss(455, 22.0, 1.0) + gauss(478, 22.0, 0.22)
    add_disp(
        "qd-oled", "modelled", "QD-OLED（公开参数模型）", "QD-OLED (Literature Model)",
        "参数化参考模型（按 DisplayDaily / RTINGS 实测峰值 455 / 530 / 636 nm、FWHM 22 / 29 / 32 nm 校准）",
        "Literature-calibrated model (peaks 455 / 530 / 636 nm, FWHM 22 / 29 / 32 nm per DisplayDaily / RTINGS)",
        qd_r, qd_g, qd_b,
    )

    # 8. 理想单色激光参考：BT.2020 RGB Laser（467 / 532 / 630 nm，FWHM 3 nm）
    las_r = gauss(630, 3.0, 1.0)
    las_g = gauss(532, 3.0, 1.0)
    las_b = gauss(467, 3.0, 1.0)
    add_disp(
        "rgb-laser", "modelled", "BT.2020 RGB 激光（理想模型）", "BT.2020 RGB Laser (Ideal Model)",
        "理想窄带参考模型（ITU-R BT.2020 激光原色 467 / 532 / 630 nm，FWHM 3 nm）",
        "Ideal narrow-band reference model (ITU-R BT.2020 laser primaries 467 / 532 / 630 nm, 3 nm FWHM)",
        las_r, las_g, las_b,
    )

    out = {
        "meta": {"grid": GRID, "whitePoint": D65_XY},
        "d65": round_list(d65, 6),
        "displays": displays,
    }
    path = os.path.join(DATA, "displaySpds.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    return path, out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--judd-vos", default=os.path.join(SCRIPT_DATA, "ciexyzjv.csv"))
    ap.add_argument("--potera", default=os.path.join(SCRIPT_DATA, "Potera_XYZ_1nm.csv"))
    ap.add_argument("--hx3110", default=os.path.join(SCRIPT_DATA, "captured", "hx3110"))
    ap.add_argument("--cinity", default=os.path.join(SCRIPT_DATA, "captured", "cinity"))
    ap.add_argument("--pg32ucdm", default=os.path.join(SCRIPT_DATA, "captured", "pg32ucdm"))
    ap.add_argument("--cp4455", default=os.path.join(SCRIPT_DATA, "captured", "cp4455"))
    args = ap.parse_args()

    print("colour-science", colour.__version__)
    p1, cmf_data, cmf31 = gen_cmf_json(args.judd_vos, args.potera)
    p2, disp_data = gen_display_spds_json(cmf31, args.hx3110, args.cinity, args.pg32ucdm, args.cp4455)
    for p in (p1, p2):
        print(f"Wrote {os.path.relpath(p, HERE):28s} {os.path.getsize(p)/1024:6.1f} KB")
    print(f"CMF sets: {len(cmf_data['sets'])}, Displays: {len(disp_data['displays'])}, Planckian pts: {len(cmf_data['planckian'])}")


if __name__ == "__main__":
    main()
