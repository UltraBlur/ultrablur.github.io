+++
title = "ADX10"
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
noteBox = "ST 2065-3 只定义印片密度的整数码值，无原色、白点或传递曲线。本页色度图与相对曝光换算矩阵由 ACES 的 EXP → ACES 矩阵复合 AP0 得到，对应「相对曝光」线性基底，并非胶片或 ADX 色域。"
intro = "SMPTE ST 2065-3 定义的 10-bit 印片密度（APD，ST 2065-2）线性编码，按通道减去片基 Dmin 后映射为整数码值。"
+++

## 密度编码与位深换算

```text
ADX16_c = clamp(round(gain_c × (APD_c − Dmin_c) × 8000 + 1520),  0, 65535)
ADX10_c = clamp(round(gain_c × (APD_c − Dmin_c) ×  500 +   95),  0, 1023)
gain_R = 1.00   gain_G = 0.92   gain_B = 0.95
```

| 通道 | 增益 | ADX16 覆盖的密度差（APD − Dmin） | ADX10 覆盖的密度差（APD − Dmin） |
| --- | --- | --- | --- |
| R | 1.00 | −0.190 … 8.002 | −0.190 … 1.856 |
| G | 0.92 | −0.207 … 8.698 | −0.207 … 2.017 |
| B | 0.95 | −0.200 … 8.423 | −0.200 … 1.954 |

未曝光片基最小密度 `Dmin` 锚在码值 95（16-bit 为 1520），向下留 0.19 密度余量（R 通道在码值 0 处 `APD − Dmin = −0.190`）；10-bit 满码 1023 覆盖约 2.05 个密度单位，与 Cineon 10-bit 量程相当。三通道增益 `1.00 / 0.92 / 0.95` 取常见彩色负片的加权均值，用来把中性灰曝光下的三通道密度增量对齐到相等码值。`ADX10 → ADX16` 直接乘 16（式 3）；反向换算按 `FLOOR(ADX16 / 16)` 的奇偶分别取 `FLOOR((ADX16 + 7) / 16)`（偶）或 `FLOOR((ADX16 + 8) / 16)`（奇）并限幅至 1023（式 4）。

## 到 ACES AP0 的变换与锚点

ACES（`ACEScsc.Academy.ADX10_to_ACES`）分五步将 ADX 码值转换至 AP0 线性：去量化得通道相关密度 CDD → `CDD → CID` 层间解耦矩阵 → 11 点密度至相对对数曝光 LUT → `10^x` → `EXP → ACES` 矩阵（两矩阵由 Kodak 与 Fuji 提供底片平均参数，行和均为 1，不属于 SMPTE 标准）。

```text
CDD → CID
[ 0.75573  0.22197  0.02230 ]
[ 0.05901  0.96928 −0.02829 ]
[ 0.16134  0.07406  0.76460 ]

EXP → ACES
[ 0.72286  0.12630  0.15084 ]
[ 0.11923  0.76418  0.11659 ]
[ 0.01427  0.08213  0.90359 ]
```

上方的 `convertFromLinear` / `convertToLinear` 用分段函数拟合前四步，从 ADX 码值换算到相对曝光量。相对曝光换算矩阵即 `AP0 → XYZ` 右乘 `EXP → ACES`。由于通道解耦后经过非线性 LUT，该色度三角形不能作为 ADX 码值的色域边界；ACES 也未定义反向的 `ACES → ADX` 变换。

在拟合曲线上，相对曝光量 `0`（首段线性外推）和 `1.0` 分别对应 10-bit 码值 `82` 和 `649`。18% 灰（0 档）落在码值 `445`（`0.4346`），勿与 ST 2065-3 的 `Dmin = 95` 混淆。
