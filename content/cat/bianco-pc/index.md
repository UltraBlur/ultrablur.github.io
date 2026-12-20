+++
title = "Bianco PC 2010"
date = 2026-11-28T14:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
year = 2010
standard = "Bianco & Schettini 2010（正约束解）"
standardEn = "Bianco & Schettini 2010 (positive-constrained solution)"
cone = "锐化锥体（正约束数值优化）"
coneEn = "Sharpened cone space (positive-constrained optimisation)"
matrix = [[0.6489, 0.3915, -0.0404], [-0.3775, 1.3055, 0.0720], [-0.0271, 0.0888, 0.9383]]
matrixInv = [[1.312315029860, -0.399472145589, 0.087157115729], [0.379360343522, 0.654530799717, -0.033891143239], [0.001999934780, -0.073481860983, 1.071481926203]]
srcWhite = "D65"
dstWhite = "D50"
intro = "Bianco & Schettini (2010) 的正约束解（positive-constrained，PC）：在对应色拟合目标中加入光谱非负惩罚项，压平有效灵敏度负瓣。"
dNote = "论文按完全适应（D = 1）拟合。"
dNoteEn = "Fitted under complete adaptation (D = 1)."
sources = [
  { title = "Bianco, S., & Schettini, R. (2010). Two new von Kries based chromatic adaptation transforms found by numerical optimization. Color Research & Application, 35(3), 184–192.", url = "https://doi.org/10.1002/col.20573" }
]
+++

与同文的无约束解（[Bianco–Schettini](/cat/bianco-schettini/)）相比，PC 解将第一行短波负项从 `−0.1539` 收小至 `−0.0404`、第二行长波负项从 `−0.8904` 收小至 `−0.3775`，以牺牲少量对应色拟合自由度为代价，使 CIE 1931 2° 可见光谱上的有效灵敏度曲线消除肉眼可见的负瓣，适用于下游含幂次或对数压缩、不希望单色光出现负响应的链路。
