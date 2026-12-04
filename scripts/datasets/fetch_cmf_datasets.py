#!/usr/bin/env python3
"""抓取观察者研究数据集的原始文件，写入 scripts/data/observers_raw/。

本目录被 .git/info/exclude 排除，**不入库**。派生数据中只有
ciepo06-age-fov 会进入公开构建（见 build_cmf_datasets.py 的 PUBLISHED 白名单）。

用法：
    python3 scripts/datasets/fetch_cmf_datasets.py              # 全部
    python3 scripts/datasets/fetch_cmf_datasets.py --only asano # 只跑某个源
    python3 scripts/datasets/fetch_cmf_datasets.py --cie2006    # 只重算 CIE 2006 网格

数据来源与许可（2026-12-04 核对）：

  asano-3252742  Zenodo 3252742 (DOI 10.5281/zenodo.3252742)
      RIT MCSL Observer Function Database - Asano (2015)。
      Zenodo 记录的 Rights 明确写的是 "License Not Specified"，
      **不是** CC-BY-4.0；因此 asano-* 派生数据只留在本机，不发布。
      文件 MD5 由 Zenodo REST API 的 files[].checksum 提供，下载后逐一核对。

  cvrl-sb  CVRL (http://cvrl.ioo.ucl.ac.uk/) 的 Stiles & Burch 个体实测数据
      学术归档，页面未给出再分发许可，只要求引用；同样只留在本机。

  cie2006  CIE 170-1:2006 / 170-2:2015 的年龄×视场生理模型
      用 Asano, Fairchild & Blondé (2016, PLOS ONE, CC-BY) 的模型在
      “个体偏差 = 0” 处求值，即 CIE 2006 标准观察者随年龄/视场变化的族。
      这一步依赖 luxpy（见下方 _cie2006 的说明），只在抓取阶段需要；
      build_cmf_datasets.py 只读缓存的原始网格，不再依赖 luxpy。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import urllib.request
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, 'scripts', 'data', 'observers_raw')

ZENODO_API = 'https://zenodo.org/api/records/3252742'
CVRL_SBIND = 'http://cvrl.ioo.ucl.ac.uk/database/data/sb_individual/'

# id -> (远程文件名, 期望 MD5, 说明)
ASANO_FILES = [
    ('Data_10CatObs.xls', 'd10c9fcb92cb0fb8cfc0c7a899890671', '10 categorical observers'),
    ('Data_151Obs.xls', '1c8ea892045faa785ca29c80b7f7674e', '151 individual observers'),
]
# CVRL 不提供校验和，记录抓取时计算的 SHA-256 即可
CVRL_FILES = [
    ('SB10_corrected_indiv_CMFs.xls', 'Stiles & Burch 1959 10deg, 53 sets / 49 observers, corrected'),
    ('SB2_individual_CMF.xls', 'Stiles & Burch 1955 2deg, 10 observers + MEAN column'),
]

# 32 岁是 CIE 标准年龄：把它放进网格，既方便用户锚定 CIE 2015 标准观察者，
# 也让“32 岁 / 2°、32 岁 / 10° 必须复现 CIE 2015”这条黄金断言可以精确执行。
CIE2006_AGES = [20, 30, 32, 40, 50, 60, 70, 80]
CIE2006_FOVS = [2, 4, 6, 10]


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def md5(path: str) -> str:
    h = hashlib.md5()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def download(url: str, dest: str, retries: int = 3) -> None:
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        print(f'  · 已存在，跳过下载：{os.path.relpath(dest, ROOT)}')
        return
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    tmp = dest + '.part'
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'ultrablur-dataset-fetch/1.0'})
            with urllib.request.urlopen(req, timeout=120) as r, open(tmp, 'wb') as f:
                while True:
                    chunk = r.read(1 << 16)
                    if not chunk:
                        break
                    f.write(chunk)
            os.replace(tmp, dest)
            print(f'  · 下载完成 {os.path.basename(dest)} ({os.path.getsize(dest)} bytes)')
            return
        except Exception as e:  # noqa: BLE001 - 网络错误一律重试
            last = e
            print(f'  · 第 {i + 1} 次下载失败：{e}')
    raise RuntimeError(f'下载失败 {url}: {last}')


def fetch_asano(manifest: list) -> None:
    print('== Asano (Zenodo 3252742) ==')
    # 先用 REST API 确认远端 MD5，与脚本里写死的值交叉核对，避免上游静默换文件
    req = urllib.request.Request(ZENODO_API, headers={'User-Agent': 'ultrablur-dataset-fetch/1.0'})
    with urllib.request.urlopen(req, timeout=60) as r:
        rec = json.loads(r.read().decode('utf-8'))
    remote = {f['key']: f['checksum'] for f in rec.get('files', [])}
    lic = (rec.get('metadata', {}).get('license') or '')
    print(f'  · Zenodo license 字段：{lic or "(空)"}')

    for name, want_md5, note in ASANO_FILES:
        dest = os.path.join(RAW, 'asano', name)
        url = f'https://zenodo.org/api/records/3252742/files/{name}/content'
        download(url, dest)
        got = md5(dest)
        remote_md5 = remote.get(name, 'md5:')
        if remote_md5.startswith('md5:') and remote_md5[4:] != got:
            raise RuntimeError(f'{name}: 远端 MD5 与下载不一致（{remote_md5[4:]} vs {got}）')
        if got != want_md5:
            raise RuntimeError(f'{name}: MD5 与脚本登记值不一致（{want_md5} vs {got}），上游可能已改文件')
        print(f'  · MD5 校验通过 {name}')
        manifest.append({
            'id': f'asano-{name}',
            'url': url,
            'doi': '10.5281/zenodo.3252742',
            'license': 'License Not Specified (Zenodo record Rights)',
            'note': note,
            'fetchedAt': date.today().isoformat(),
            'md5': got,
            'sha256': sha256(dest),
            'localPath': os.path.relpath(dest, ROOT),
        })


def fetch_cvrl(manifest: list) -> None:
    print('== Stiles & Burch 个体数据 (CVRL) ==')
    for name, note in CVRL_FILES:
        dest = os.path.join(RAW, 'cvrl', name)
        url = CVRL_SBIND + name
        download(url, dest)
        print(f'  · SHA-256 {sha256(dest)[:16]}… {name}')
        manifest.append({
            'id': f'cvrl-{name}',
            'url': url,
            'doi': None,
            'license': 'CVRL academic archive — no explicit redistribution licence stated',
            'note': note,
            'fetchedAt': date.today().isoformat(),
            'md5': md5(dest),
            'sha256': sha256(dest),
            'localPath': os.path.relpath(dest, ROOT),
        })


def _cie2006_raw() -> dict:
    """用 luxpy 的 Asano 模型在“个体偏差 = 0”处求值，得到 CIE 2006 标准族。

    为什么需要 luxpy：CIE 170-1 的两段晶状体光密度表、黄斑/光色素模板以及
    从 LMS 到 XYZ 的权重求解都在标准正文里，公开数据源（CVRL）只给标准年龄
    32 岁的单条曲线，给不出年龄参数。luxpy 的 indvcmf 工具箱是这套公式的
    公开实现，用它求值后再用 CIE 2015 标准观察者做交叉验证（见 build 脚本的
    黄金断言），比自行重写权重求解更可靠。

    numpy >= 2 的严格类型下，luxpy 1.12.5 的 spectrum/basics/illuminants.py
    里 `cct = float(cct)` 会在 import 期抛 TypeError；这里捕获后给出明确指引，
    不做任何隐式打补丁。
    """
    try:
        from luxpy.toolboxes.indvcmf import individual_observer_cmf_model as iom
    except Exception as e:  # noqa: BLE001
        raise SystemExit(
            'ERROR: 需要 luxpy 才能生成 CIE 2006 年龄×视场网格。\n'
            '    pip install luxpy==1.12.5\n'
            f'    当前 import 失败：{type(e).__name__}: {e}\n'
            '    若报 “only 0-dimensional arrays…”，说明 numpy>=2 与 luxpy 1.12.5 的\n'
            '    float(cct) 转换不兼容：把 luxpy/spectrum/basics/illuminants.py 中的\n'
            '    `cct = float(cct)` 改成对 np.asarray(cct) 取首元素即可。'
        )

    out = {}
    for age in CIE2006_AGES:
        for fov in CIE2006_FOVS:
            arr = iom.cie2006cmfsEx(age=age, fieldsize=fov, out='xyz')
            wl = [float(x) for x in arr[0]]
            out[f'{age}-{fov}'] = {
                'age': age,
                'fov': fov,
                'wl': wl,
                'x': [float(v) for v in arr[1]],
                'y': [float(v) for v in arr[2]],
                'z': [float(v) for v in arr[3]],
            }
            print(f'  · age {age} / {fov}° -> {len(wl)} 点 ({wl[0]:.1f}–{wl[-1]:.1f} nm)')
    return {'ages': CIE2006_AGES, 'fovs': CIE2006_FOVS, 'gridStart': 360.0, 'gridStep': 0.1, 'curves': out}


def fetch_cie2006(manifest: list) -> None:
    print('== CIE 2006 年龄×视场 (luxpy / Asano 模型) ==')
    data = _cie2006_raw()
    dest = os.path.join(RAW, 'cie2006_grid.json')
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, 'w', encoding='utf-8') as f:
        json.dump(data, f, separators=(',', ':'))
    print(f'  · 写入 {os.path.relpath(dest, ROOT)} ({os.path.getsize(dest)} bytes)')
    manifest.append({
        'id': 'cie2006-grid',
        'url': 'computed: luxpy.toolboxes.indvcmf.cie2006cmfsEx(age, fieldsize, out="xyz")',
        'doi': '10.25039/TR.170-1.2006',
        'license': 'computed from published CIE 170-1/170-2 model equations',
        'note': f'ages {CIE2006_AGES} x fields {CIE2006_FOVS} deg, individual deviation = 0',
        'fetchedAt': date.today().isoformat(),
        'md5': md5(dest),
        'sha256': sha256(dest),
        'localPath': os.path.relpath(dest, ROOT),
    })


def main() -> int:
    ap = argparse.ArgumentParser(description='抓取观察者研究数据集原始文件')
    ap.add_argument('--only', choices=['asano', 'cvrl', 'cie2006'], help='只跑指定来源')
    ap.add_argument('--cie2006', action='store_true', help='等价于 --only cie2006')
    args = ap.parse_args()

    os.makedirs(RAW, exist_ok=True)
    manifest_path = os.path.join(RAW, 'manifest.json')
    manifest = []
    if os.path.exists(manifest_path):
        try:
            manifest = json.load(open(manifest_path, encoding='utf-8')).get('sources', [])
        except Exception:  # noqa: BLE001
            manifest = []

    def keep_only(prefixes):
        return [m for m in manifest if not any(str(m.get('id', '')).startswith(p) for p in prefixes)]

    only = 'cie2006' if args.cie2006 else args.only
    if only in (None, 'asano'):
        manifest = keep_only(['asano-'])
        fetch_asano(manifest)
    if only in (None, 'cvrl'):
        manifest = keep_only(['cvrl-'])
        fetch_cvrl(manifest)
    if only in (None, 'cie2006'):
        manifest = keep_only(['cie2006-'])
        fetch_cie2006(manifest)

    with open(manifest_path, 'w', encoding='utf-8') as f:
        json.dump({'generatedAt': date.today().isoformat(), 'sources': manifest},
                  f, ensure_ascii=False, indent=2)
    print(f'\n清单：{os.path.relpath(manifest_path, ROOT)}（{len(manifest)} 条）')
    print('提示：该目录被 .git/info/exclude 排除，不会进入版本库。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
