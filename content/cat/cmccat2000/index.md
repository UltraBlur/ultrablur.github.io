+++
title = "CMCCAT2000"
date = 2026-11-11T22:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
year = 2002
standard = "Li, Luo, Rigg & Hunt 2002"
cone = "锐化锥体（CMCCAT2000）"
coneEn = "CMCCAT2000 sharpened cone space"
matrix = [[0.7982, 0.3389, -0.1371], [-0.5918, 1.5512, 0.0406], [0.0008, 0.0239, 0.9753]]
matrixInv = [[1.076450048679, -0.237662388093, 0.161212339414], [0.410964325480, 0.554341804147, 0.034693870373], [-0.010953765424, -0.013389356309, 1.024343121733]]
srcWhite = "D65"
dstWhite = "D50"
intro = "英国色彩测量委员会（CMC）修订 CMCCAT97 得到的线性色适应变换，消除了 CMCCAT97 蓝通道幂次带来的不可逆性。"
dNote = "D = F · [0.08 · log₁₀(0.5(L_A1 + L_A2)) + 0.76 − 0.45 · (L_A1 − L_A2) / (L_A1 + L_A2)]（限幅于 [0, 1]）。缩放系数使用白点亮度比因子 a = D · Y_w / Y_wr：D_R = a · R_wr / R_w + 1 − D。"
dNoteEn = "D = F · [0.08 · log₁₀(0.5(L_A1 + L_A2)) + 0.76 − 0.45 · (L_A1 − L_A2) / (L_A1 + L_A2)], clipped to [0, 1]. The scaling coefficients include the white-luminance ratio factor a = D · Y_w / Y_wr: D_R = a · R_wr / R_w + 1 − D."
sources = [
  { title = "Li, C., Luo, M. R., Rigg, B., & Hunt, R. W. G. (2002). CMC 2000 chromatic adaptation transform: CMCCAT2000. Color Research & Application, 27(1), 49–58.", url = "https://doi.org/10.1002/col.10005" }
]
+++

CMCCAT2000 的适应度 `D` 同时取决于源场与参考场的适应亮度 `L_A1, L_A2`（平均亮度进入对数项，亮度差进入非对称修正项）。当两侧白点均归一到 `Y_w = Y_wr = 100` 时 `a = D`，缩放系数简化为 `D_R = D · R_wr / R_w + 1 − D`；上方的白点交互区与索引页沙盒均按这一等亮度口径计算，并由滑块直接给定 `D`。
