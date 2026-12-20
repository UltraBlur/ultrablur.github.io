+++
title = "Sharp"
date = 2026-11-11T22:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
year = 2000
standard = "Finlayson & Süsstrunk 2000"
cone = "锐化锥体（Sharp）"
coneEn = "Sharp sharpened cone space"
matrix = [[1.2694, -0.0988, -0.1706], [-0.8364, 1.8006, 0.0357], [0.0297, -0.0315, 1.0018]]
matrixInv = [[0.815633309578, 0.047154778818, 0.137216627082], [0.379114399111, 0.576942424774, 0.044000870357], [-0.012260137475, 0.016743051956, 0.995518759824]]
srcWhite = "D65"
dstWhite = "D50"
intro = "Finlayson & Süsstrunk (2000) 在 Lam 视觉对应色数据集上通过光谱锐化（spectral sharpening）优化得到的色适应矩阵。"
dNote = "论文按完全适应（D = 1）拟合与评测。"
dNoteEn = "Fitted and evaluated under complete adaptation (D = 1)."
sources = [
  { title = "Finlayson, G. D., & Süsstrunk, S. (2000). Performance of a chromatic adaptation transform based on spectral sharpening. Proc. IS&T/SID 8th Color Imaging Conference, 49–53." }
]
+++

该矩阵第一行对角元素达 `1.2694`、绿蓝交叉项均为负，是十条变换中长波通道锐化最激进的一组：其有效光谱灵敏度波峰比 Bradford 与 CAT02 更窄、通道重叠更小，同时在 500 nm 附近的负瓣也最深。
