+++
title = "von Kries"
date = 2026-11-11T22:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
year = 1902
standard = "von Kries 1902 · Hunt–Pointer–Estevez"
cone = "HPE（Hunt–Pointer–Estevez），按 D65 归一化"
coneEn = "Hunt–Pointer–Estevez, normalised to D65"
matrix = [[0.40024, 0.70760, -0.08081], [-0.22630, 1.16532, 0.04570], [0, 0, 0.91822]]
matrixInv = [[1.859936387456, -1.129381618580, 0.219897409596], [0.361191436242, 0.638812463285, -0.000006370597], [0, 0, 1.089063623097]]
srcWhite = "D65"
dstWhite = "D50"
intro = "von Kries 系数律在 Hunt–Pointer–Estevez（HPE）生理近似锥体空间上的现代实现。"
dNote = "1902 年原始系数律仅针对完全适应（D = 1）；不完全适应插值形式见「基本问题」页。"
dNoteEn = "The original 1902 coefficient law assumes complete adaptation (D = 1); see Basic problems for incomplete-adaptation extensions."
sources = [
  { title = "von Kries, J. (1902). Chromatic adaptation. In Festschrift der Albrecht-Ludwigs-Universität." },
  { title = "Hunt, R. W. G. (2004). The Reproduction of Colour (6th ed.). Wiley." }
]
+++

von Kries (1902) 提出了三通道锥体响应各自独立乘增益系数的假设；当时尚无 CIE XYZ 标准，现代色彩学中常以 HPE 锥体基矩阵作为“经典 von Kries 变换”的代表。

HPE 矩阵常见两种逐行归一化版本：本页矩阵将 D65 白点归一到 `(1, 1, 1)`（按站内四位小数 `xy` 计算为 `1.000004, 1.000002, 0.999995`）；CIECAM02 所用的版本（CIE 15:2018 式 D.9）按等能白 `E` 归一，第三行为 `[0, 0, 1]`。对角系数律 `M⁻¹ · diag(R_wr/R_w, …) · M` 对 `M` 的逐行常数倍缩放严格不变，两版 HPE 的适应矩阵仅相差系数舍入尾差。
