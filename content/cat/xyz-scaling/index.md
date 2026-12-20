+++
title = "XYZ Scaling"
date = 2026-11-28T14:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
year = "—"
standard = "基准对照：无锥体空间"
standardEn = "Baseline: no cone space"
cone = "无（直接在 XYZ 上缩放）"
coneEn = "None (scaling XYZ directly)"
matrix = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
matrixInv = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
srcWhite = "D65"
dstWhite = "D50"
intro = "对照基准：取 M = I，直接在 CIE XYZ 三通道上按源白与目标白的比值对角缩放。"
dNote = "仅按两个白点的 XYZ 比值缩放（D_X = X_wr / X_w，Y、Z 同理），不进入锥体空间。"
dNoteEn = "Scales XYZ directly by the ratios of the two white points (D_X = X_wr / X_w, and likewise for Y and Z) without entering a cone space."
sources = [
  { title = "Fairchild, M. D. (2013). Color Appearance Models (3rd ed.). Wiley." }
]
+++

CIE XYZ 的三个通道并非三种独立的生理感受器（`X` 混合了长波与短波双峰，`Y` 为明视觉光谱光视效率，`Z` 集中在短波）。直接在 `XYZ` 上做对角缩放虽然能把源白精确映到目标白（例如 `D65 → D50` 下乘 `diag(1.0146, 1.0000, 0.7576)`，且保持任意样品的 `Y` 不变），但对有色样品的预测可能与锥体空间变换不同。比较准确性需要对应色视觉实验数据。这里将它用作对照基线。
