+++
title = "ProPhoto RGB（ROMM）"
aliases = ["/colour/prophoto/", "/colour/romm/"]
date = 2026-11-11T21:30:00+08:00
draft = false
category = "Display Referred"
gamutOnly = true
primaries = [[0.7347, 0.2653], [0.1596, 0.8404], [0.0366, 0.0001]]
whitePoint = [0.3457, 0.3585]
whiteName = "D50"
matrix = [[0.797760489672, 0.135185837176, 0.031349349582], [0.288071128229, 0.711843217810, 0.000085653961], [0.000000000000, 0.000000000000, 0.825104602510]]
gamutNote = "蓝原色的 y 坐标为 0.0001，因此在 xy 图上靠近 x 轴。矩阵由原色和 D50 重建，参考白归一化至 Y = 1。"
transferNote = "ROMM RGB 编码：E′ = 16E（E < 1/512），否则 E′ = E^(1/1.8)；解码：E = E′/16（E′ < 1/32），否则 E = E′^1.8。"
sources = [
  { title = "ICC · ROMM RGB", url = "https://registry.color.org/rgb-registry/rommrgb" },
  { title = "Spaulding, Woolfe & Giorgianni：Reference Input/Output Medium Metric RGB Color Encodings（RIMM/ROMM RGB，2000，PDF）", url = "https://www.imaging.org/common/uploaded%20files/pdfs/Papers/2000/PICS-0-81/1637.pdf" }
]
intro = "ProPhoto RGB 采用 D50 白点，色域较宽。ROMM RGB 是用于印刷输出的参考编码。"
+++
