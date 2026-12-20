+++
title = "CAT02"
date = 2026-11-11T22:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
year = 2004
standard = "CIE 159:2004 · CIE 15:2018 Annex D.1"
standardEn = "CIE 159:2004 · CIE 15:2018 Annex D.1"
cone = "锐化锥体（CAT02）"
coneEn = "CAT02 sharpened cone space"
matrix = [[0.7328, 0.4296, -0.1624], [-0.7036, 1.6975, 0.0061], [0.0030, 0.0136, 0.9834]]
matrixInv = [[1.096123820836, -0.278869000218, 0.182745179383], [0.454369041975, 0.473533154307, 0.072097803717], [-0.009627608738, -0.005698031216, 1.015325639955]]
srcWhite = "D65"
dstWhite = "D50"
intro = "CIECAM02 的色适应矩阵；色适应在 CAT02 锐化空间执行，后续非线性亮度压缩则转入 HPE 空间。"
dNote = "D = F · [1 − (1/3.6) · exp(−(L_A + 42) / 92)]（CIE 15:2018 式 D.1），环绕因子 F 按 Average / Dim / Dark 分别取 1.0 / 0.9 / 0.8，结果限幅于 [0, 1]。"
dNoteEn = "D = F · [1 − (1/3.6) · exp(−(L_A + 42) / 92)] (CIE 15:2018, Equation D.1), with surround factor F = 1.0 / 0.9 / 0.8 for Average / Dim / Dark, clipped to [0, 1]."
sources = [
  { title = "CIE 15:2018 — Colorimetry, 4th edition（Annex D.1）", url = "https://cie.co.at/publications/colorimetry-4th-edition" },
  { title = "CIE 159:2004 — A colour appearance model for colour management systems: CIECAM02", url = "https://cie.co.at/publications/colour-appearance-model-colour-management-systems-ciecam02" },
  { title = "Brill, M. H., & Süsstrunk, S. (2008). Repairing gamut problems in CIECAM02: A progress report. Color Research & Application, 33(5), 424–426.", url = "https://doi.org/10.1002/col.20432" }
]
+++

在完整 CIECAM02 中，刺激经 `M_CAT02` 进入 CAT02 空间后先朝内部等能白基准（`X_wr = Y_wr = Z_wr = 100`）按适应度 `D` 对角缩放，再乘 `M_HPE · M_CAT02⁻¹` 转入 HPE 空间执行幂次亮度压缩；本页上方给出的 `D65 → D50` 矩阵是将 CAT02 单独抽作双白点色度适应的形式。

`M_CAT02` 第一行第三项为 `−0.1624`，高饱和短波刺激会算出负的 `R` 响应——例如 470 nm 单色光（`Y = 100`，`XYZ = 214.73 / 100.00 / 1415.30`）给出 `R = −29.53, G = 27.30, B = 1393.81`。在 CIECAM02 内部，原始 CAT02 响应为负未必意味着转换到 HPE 空间后仍为负（如 D65、`L_A = 20 cd/m²` 下该 470 nm 样品在 HPE 中三通道均为正）；只有 HPE 响应仍为负时才进入保号压缩分支。针对极端蓝紫区由此引发的色域退化与逆变换奇异性，见局部修补版 [CAT02 Brill 2008](/cat/cat02-brill/) 及单空间重构版 [CAT16](/cat/cat16/)。
