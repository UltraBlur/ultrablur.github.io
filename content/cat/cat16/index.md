+++
title = "CAT16"
date = 2026-11-11T22:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
year = 2017
standard = "Li et al. 2017"
cone = "锐化锥体（CAT16）"
coneEn = "CAT16 sharpened cone space"
matrix = [[0.401288, 0.650173, -0.051461], [-0.250268, 1.204414, 0.045854], [-0.002079, 0.048952, 0.953127]]
matrixInv = [[1.862067855087, -1.011254630532, 0.149186775444], [0.387526543236, 0.621447441931, -0.008973985168], [-0.015841498849, -0.034122938029, 1.049964436878]]
srcWhite = "D65"
dstWhite = "D50"
intro = "CAM16（Li 等，2017）在同一响应空间依次进行色适应和非线性压缩。本页演示 CAT16 的色适应步骤。统一比较条件见[基本问题](/cat/basis/)。"
dNote = "沿用 CIECAM02 的适应度 D 公式（CIE 15:2018 式 D.1）。"
dNoteEn = "Uses the CIECAM02 degree-of-adaptation formula (CIE 15:2018, Equation D.1)."
sources = [
  { title = "Li, C., Li, Z., Wang, Z., Xu, Y., Luo, M. R., Cui, G., Melgosa, M., Brill, M. H., & Pointer, M. (2017). Comprehensive color solutions: CAM16, CAT16, and CAM16-UCS. Color Research & Application, 42(6), 703–718.", url = "https://doi.org/10.1002/col.22131" }
]
+++

CIECAM02 先在 CAT02 空间做色适应、再经 `M_HPE · M_CAT02⁻¹` 转入 HPE 空间做非线性亮度压缩；CAM16 在 CAT16 响应空间内先做色适应，再做非线性压缩（模型内部以等能白 `Y_w` 为缩放基准，本页上方为抽作双白点纯色度适应的形式）。

CAT16 同时消除了单色光负响应：

| 470 nm 单色光（Y = 100） | R | G | B |
| --- | --- | --- | --- |
| CAT02 | −29.53 | 27.30 | 1393.81 |
| CAT16 | 78.35 | 131.60 | 1353.41 |

在 CIE 1931 2° 标准表（380–780 nm，1 nm 步进，401 个波长）上逐点检验单色光，[CAT02](/cat/cat02/) 有 252 个波长至少一通道为负（380–700 nm 范围内为 172 个），CAT16 全波段三通道均为正。
