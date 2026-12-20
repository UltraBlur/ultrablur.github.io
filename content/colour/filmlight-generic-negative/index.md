+++
title = "FilmLight Cineon PD Log / Generic Negative"
date = 2026-11-06T10:00:00+08:00
draft = false
wip = true
category = "Scene Referred"
gamutNote = "不画色度图：该空间的线性端为 D65 归一化的 Von Kries（HPE）LMS 锥体空间，底部矩阵的三列对应光谱轨迹外的虚拟锥体基向量，并非 RGB 原色。"
matrixLabel = "LMS → XYZ（Von Kries 锥体空间）"
matrixLabelEn = "LMS → XYZ (Von Kries cone space)"
matrix = [[1.85994, -1.12938, 0.21990], [0.36119, 0.63881, 0.0], [0.0, 0.0, 1.08906]]
intro = "这个摄影负片模型假定扫描仪按 Cineon 标定，并采用理想的 SMPTE 印片密度。"
+++

解码（`convertToLinear`）依次经染料吸收解耦矩阵、Cineon 印片密度对数曲线（黑点 95、参考白 685，归一化 `685 / 1023 = 0.6696`，约 300 码值/decade；18% 灰落在 `0.4573`）与通用负片光谱灵敏度矩阵。两矩阵行和均为 1，保持中性轴不变。

底片的光谱响应已包含在 `K. Spectral Sensitivity` 矩阵内，线性端输出的是 Hunt–Pointer–Estévez（HPE）锥体响应 LMS 而非 RGB。底部矩阵即 D65 归一化 HPE 矩阵的逆：L、M 两列 `Z = 0`，落在 `z = 0`（`x + y = 1`）直线上，xy 为 `(0.8374, 0.1626)` 与 `(2.3022, −1.3022)`；S 列 `Y = 0`，落在无亮度线（alychne，`y = 0`）上，xy 为 `(0.1680, 0.0000)`。三列均非可见色，不构成底片色域。
