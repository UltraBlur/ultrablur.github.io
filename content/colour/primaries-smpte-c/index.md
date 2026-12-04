+++
title = "SMPTE-C 原色（D65）"
aliases = ["/colour/smpte-c/", "/colour/smpte-170m/", "/colour/bt601-525/"]
date = 2026-12-04T16:00:00+08:00
draft = false
category = "Display Referred"
gamutOnly = true
primaries = [[0.6300, 0.3400], [0.3100, 0.5950], [0.1550, 0.0700]]
whitePoint = [0.3127, 0.3290]
whiteName = "D65"
matrix = [[0.393520903659, 0.365258076718, 0.191676946675], [0.212376360705, 0.701059856926, 0.086563782369], [0.018739090650, 0.111933926736, 0.958384733373]]
intro = "SMPTE-C 是北美 525 行标清电视（NTSC 后期）演播室参考监视器的原色标准，定义于 SMPTE RP 145 与 SMPTE 170M，亦对应 ITU-R BT.601 的 525 行参数。"
gamutNote = "原色来自 SMPTE RP 145（Conrac C 型荧光粉），与 ITU-T H.273 ColourPrimaries = 6 一致；早期 1125 行模拟高清标准 SMPTE 240M（ColourPrimaries = 7）的原色与 D65 白点与此完全相同，仅传递函数不同，故不另设条目。矩阵由原色 + D65 重建，白点归一化至 Y = 1。"
whiteNote = "参考白点为 D65 (0.3127, 0.3290)。日本 525 行电视（NTSC-J / ARIB TR-B9）历史上采用约 9300K 白点，并非 D65。"
transferNote = "编码端 SMPTE 170M OETF 与 BT.709 OETF 同式（0.018 以下为线性段）；历史参考 CRT 显示 EOTF 约为纯幂函数 γ = 2.2–2.4，后由 BT.1886 规范化。"
sources = [
  { title = "SMPTE RP 145:2004 — SMPTE C Color Monitor Colorimetry" },
  { title = "SMPTE ST 170M:2004 — Television: Composite Analog Video Signal — NTSC for Studio Applications" },
  { title = "ITU-R BT.601-7 — Studio encoding parameters of digital television for standard 4:3 and wide-screen 16:9 aspect ratios", url = "https://www.itu.int/rec/R-REC-BT.601" },
  { title = "ITU-T H.273 — Coding-independent code points for video signal type identification (ColourPrimaries = 6)", url = "https://www.itu.int/rec/T-REC-H.273" }
]
+++
