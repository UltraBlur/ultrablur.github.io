+++
title = "CAT02 Brill 2008"
date = 2026-11-28T14:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
year = 2008
standard = "Brill & Süsstrunk 2008"
cone = "锐化锥体（CAT02 第三行改为 [0, 0, 1]）"
coneEn = "CAT02 sharpened cone space (third row set to [0, 0, 1])"
matrix = [[0.7328, 0.4296, -0.1624], [-0.7036, 1.6975, 0.0061], [0, 0, 1]]
matrixInv = [[1.097856663006, -0.277843430001, 0.179986766995], [0.455052694015, 0.473937768867, 0.071009537118], [0, 0, 1]]
srcWhite = "D65"
dstWhite = "D50"
intro = "Brill & Süsstrunk (2008) 对 CAT02 的局部修补：保留前两行，将第三行由 [0.0030, 0.0136, 0.9834] 替换为 [0, 0, 1]。"
dNote = "沿用 CIECAM02 的适应度 D 公式（CIE 15:2018 式 D.1）。"
dNoteEn = "Uses the CIECAM02 degree-of-adaptation formula (CIE 15:2018, Equation D.1)."
sources = [
  { title = "Brill, M. H., & Süsstrunk, S. (2008). Repairing gamut problems in CIECAM02: A progress report. Color Research & Application, 33(5), 424–426.", url = "https://doi.org/10.1002/col.20432" },
  { title = "CIE 159:2004 — A colour appearance model for colour management systems: CIECAM02", url = "https://cie.co.at/publications/colour-appearance-model-colour-management-systems-ciecam02" }
]
+++

将第三行改为 `[0, 0, 1]` 后，短波通道直接等于 `Z`（与 HPE 第三行一致），消除了原 `[0.0030, 0.0136, 0.9834]` 在极端蓝光色域边界处与前两行耦合引起的「紫线交叉（purple-line problem）」及部分逆变换越界；有效光谱灵敏度图中仅 `β` 曲线微调，`ρ, γ` 曲线及 470 nm 附近的 `ρ` 负瓣均保持原样。与标准 CIECAM02 逐位对拍时仍用原始 [CAT02](/cat/cat02/)。
