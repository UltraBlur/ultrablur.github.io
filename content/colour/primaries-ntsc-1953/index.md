+++
title = "NTSC (1953) 原色（照明体 C）"
aliases = ["/colour/ntsc/", "/colour/ntsc-1953/", "/colour/bt470-m/"]
date = 2026-12-04T16:00:00+08:00
draft = false
category = "Display Referred"
gamutOnly = true
primaries = [[0.6700, 0.3300], [0.2100, 0.7100], [0.1400, 0.0800]]
whitePoint = [0.31006, 0.31616]
whiteName = "C"
matrix = [[0.606863809296, 0.173507280956, 0.200334881409], [0.298903070250, 0.586619854659, 0.114477075091], [0.000000000000, 0.066098011793, 1.116151482135]]
intro = "1953 年 FCC 颁布的初代 NTSC 彩色电视标准（ITU-R BT.470-6 System M），采用宽色域原色与 CIE 照明体 C 白点。因量产 CRT 荧光粉很快偏离原规范，北美广电后期改用 SMPTE-C（D65）。"
gamutNote = "原色来自 FCC 1953 NTSC 与 ITU-T H.273 ColourPrimaries = 4，其绿原色 (0.21, 0.71) 后来被 Adobe RGB (1998) 沿用。矩阵由原色 + 照明体 C 重建，白点归一化至 Y = 1；Y 行（0.2989 / 0.5866 / 0.1145）即经典亮度权重 0.299 / 0.587 / 0.114 的来源。"
whiteNote = "白点采用站内统一的 CIE 15:2018（2° 观察者）标准照明体 C 坐标 (0.31006, 0.31616)；ITU-R BT.470-6 与 H.273 条文取三位小数写作 (0.310, 0.316)，两者重建的矩阵相差约 1e-4。"
transferNote = "FCC 1953 / ITU-R BT.470-6 System M 假定显示端为纯幂函数 γ = 2.2。"
sources = [
  { title = "FCC Report and Order, Docket No. 10637 (1953) — NTSC Color Television Standards" },
  { title = "ITU-R BT.470-6 — Conventional television systems (System M)", url = "https://www.itu.int/rec/R-REC-BT.470" },
  { title = "ITU-T H.273 — Coding-independent code points for video signal type identification (ColourPrimaries = 4)", url = "https://www.itu.int/rec/T-REC-H.273" }
]
+++
