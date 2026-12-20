+++
title = "ADX16"
date = 2026-11-06T10:00:00+08:00
draft = false
wip = true
category = "Scene Referred"
sources = [
  { title = "SMPTE ST 2065-2:2020：Academy Printing Density（APD）——光谱响应度、参考测量装置与光谱计算（PDF）", url = "https://pub.smpte.org/pub/st2065-2/st2065-2-2020.pdf" },
  { title = "SMPTE ST 2065-3:2020：Academy Density Exchange Encoding（ADX10 / ADX16）（PDF）", url = "https://pub.smpte.org/pub/st2065-3/st2065-3-2020.pdf" },
  { title = "ACES：Background on ADX Channel Gains（PDF）", url = "https://community.acescentral.com/uploads/default/original/2X/b/bb88519b27540c6015a330b6665523e33f493b6e.pdf" }
]
primaries = [[0.663747, 0.322376], [0.150934, 0.745125], [0.127573, 0.063536]]
whitePoint = [0.32168, 0.33767]
whiteName = "ACES D60"
matrixLabel = "相对曝光 RGB → XYZ"
matrixLabelEn = "Relative exposure RGB → XYZ"
matrix = [[0.688563361694, 0.120315061426, 0.143767650444], [0.334429500163, 0.593968684274, 0.071602536889], [0.014395935381, 0.082854812395, 0.911564348372]]
noteBox = "ST 2065-3 只定义印片密度的整数码值，无原色、白点或传递曲线。本页色度图与相对曝光换算矩阵由 ACES 的 EXP → ACES 矩阵复合 AP0 得到，对应「相对曝光」线性基底；ADX16 与 ADX10 共用同一密度刻度。"
intro = "SMPTE ST 2065-3 定义的 16-bit 印片密度（APD）线性编码，步进为 ADX10 的 1/16，量程约 8.2 个密度单位。"
+++

```text
ADX16_c = clamp(round(gain_c × (APD_c − Dmin_c) × 8000 + 1520),  0, 65535)
gain_R = 1.00   gain_G = 0.92   gain_B = 0.95
```

斜率与 `Dmin` 锚点均为 [ADX10](/colour/adx10/) 的 16 倍（`8000 = 500 × 16`，`1520 = 95 × 16`），较 10-bit 增加 4 位量化精度与 2 位密度量程（R 通道 `APD − Dmin` 为 `−0.190 … 8.002`，高码值区用作扫描与 `Dmin` 标定余量）。位深换算与 ACES 变换链见 [ADX10](/colour/adx10/)。

图表曲线与锚点表按 `16 × 1023 = 16368`（ADX10 满幅 `2.048` D = `1.0`）归一化，与 ADX10 重合，满码 `65535` 对应纵轴约 `4.0`。上方代码按 16-bit 全量程 `8.192` D 归一化。16-bit 下 `Dmin = 1520`，18% 灰为码值 `7120`（`÷16368` 为 `0.4346`）。相对曝光量 `0` 和 `1.0` 分别对应 16-bit 码值 `1312` 和 `10384`。
