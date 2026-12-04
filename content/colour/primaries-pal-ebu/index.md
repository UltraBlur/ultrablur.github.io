+++
title = "PAL / SECAM 原色（EBU Tech 3213，D65）"
aliases = ["/colour/pal/", "/colour/ebu-3213/", "/colour/bt601-625/"]
date = 2026-12-04T16:00:00+08:00
draft = false
category = "Display Referred"
gamutOnly = true
primaries = [[0.6400, 0.3300], [0.2900, 0.6000], [0.1500, 0.0600]]
whitePoint = [0.3127, 0.3290]
whiteName = "D65"
matrix = [[0.430553813330, 0.341549803531, 0.178352310191], [0.222004309998, 0.706654765925, 0.071340924076], [0.020182210000, 0.129553373753, 0.939322167007]]
intro = "EBU Tech 3213 定义了欧洲 625 行标清电视（PAL / SECAM）演播室监视器的原色与 D65 白点，对应 ITU-R BT.470-6 System B/G/I 与 ITU-R BT.601 的 625 行参数。"
gamutNote = "原色来自 EBU Tech 3213-E（1975）与 ITU-T H.273 ColourPrimaries = 5。红、蓝原色与后来的 Rec.709 / sRGB 相同，仅绿原色位于 (0.29, 0.60)——Rec.709 实质上是 EBU Tech 3213 与 SMPTE-C 的折中。矩阵由原色 + D65 重建，白点归一化至 Y = 1。"
whiteNote = "白点采用 EBU Tech 3213-E 与 H.273 规定的 D65 (0.3127, 0.3290)；ITU-R BT.470-6 System B/G/I 条文修约至三位小数写作 (0.313, 0.329)。"
transferNote = "ITU-R BT.470-6 System B/G/I 条文名义假定显示端为纯幂函数 γ = 2.8；实际欧洲广播 CRT 监视器多为 γ ≈ 2.35–2.4，数字 BT.601 编码端则沿用 BT.709 OETF。"
sources = [
  { title = "EBU Tech 3213-E (1975) — E.B.U. Standard for Chromaticity Tolerances for Studio Monitors" },
  { title = "ITU-R BT.470-6 — Conventional television systems (Systems B, G, I)", url = "https://www.itu.int/rec/R-REC-BT.470" },
  { title = "ITU-R BT.601-7 — Studio encoding parameters of digital television for standard 4:3 and wide-screen 16:9 aspect ratios", url = "https://www.itu.int/rec/R-REC-BT.601" },
  { title = "ITU-T H.273 — Coding-independent code points for video signal type identification (ColourPrimaries = 5)", url = "https://www.itu.int/rec/T-REC-H.273" }
]
+++
