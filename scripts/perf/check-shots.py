#!/usr/bin/env python3
"""截图体检：找出空白、几乎单色、尺寸异常的图，供人工复核前先过一遍。

用法：python3 scripts/perf/check-shots.py <目录> [--min-std 3.0] [--min-side 40]

判据（任一即失败）：
  - 文件打不开 / 宽或高小于 --min-side
  - 灰度标准差小于 --min-std（空白或纯色）
  - 唯一颜色数少于 32（只有坐标轴或纯色块）

退出码 1 表示有问题；输出每条一行，便于和 summary.md 对照。
"""
import argparse
import os
import sys

from PIL import Image


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("root")
    ap.add_argument("--min-std", type=float, default=3.0)
    ap.add_argument("--min-side", type=int, default=40)
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    files = []
    for dirpath, _dirnames, filenames in os.walk(args.root):
        for name in sorted(filenames):
            if name.lower().endswith(".png"):
                files.append(os.path.join(dirpath, name))

    bad = []
    for path in sorted(files):
        rel = os.path.relpath(path, args.root)
        try:
            with Image.open(path) as im:
                im.load()
                w, h = im.size
                gray = im.convert("L")
                # 抽样求标准差，避免大图拖慢
                sample = gray.resize((min(w, 160), min(h, 160)))
                px = list(sample.getdata())
                n = len(px)
                mean = sum(px) / n
                var = sum((v - mean) ** 2 for v in px) / n
                std = var ** 0.5
                colors = len(set(sample.getdata()))
        except Exception as exc:  # noqa: BLE001
            bad.append((rel, "unreadable", str(exc)))
            continue
        reasons = []
        if w < args.min_side or h < args.min_side:
            reasons.append(f"尺寸过小 {w}x{h}")
        if std < args.min_std:
            reasons.append(f"接近纯色 std={std:.2f}")
        if colors < 32:
            reasons.append(f"颜色过少 {colors}")
        if reasons:
            bad.append((rel, "; ".join(reasons), f"{w}x{h} std={std:.1f} colors={colors}"))
        elif args.json:
            print(f'{{"file": "{rel}", "w": {w}, "h": {h}, "std": {std:.2f}, "colors": {colors}}}')

    print(f"检查 {len(files)} 张截图，{len(bad)} 张有问题")
    for rel, why, detail in bad:
        print(f"  ✗ {rel} — {why} ({detail})")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
