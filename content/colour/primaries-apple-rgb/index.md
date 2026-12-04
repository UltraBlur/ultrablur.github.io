+++
title = "Apple RGB 原色（D65）"
aliases = ["/colour/apple-rgb/"]
date = 2026-12-04T16:00:00+08:00
draft = false
category = "Display Referred"
gamutOnly = true
primaries = [[0.6250, 0.3400], [0.2800, 0.5950], [0.1550, 0.0700]]
whitePoint = [0.3127, 0.3290]
whiteName = "D65"
matrix = [[0.449661622216, 0.316256118270, 0.184538186566], [0.244615922485, 0.672044251324, 0.083339826191], [0.025181050844, 0.141185767085, 0.922690932831]]
intro = "Apple RGB 源自经典 Macintosh CRT（Trinitron P22 荧光粉），曾是 macOS 10.6 之前与早期 Adobe Photoshop 的默认 RGB 工作空间。"
gamutNote = "原色与 D65 白点按 Apple RGB 配置文件及 Bruce Lindbloom 汇总表；矩阵由原色 + D65 重建，白点归一化至 Y = 1。"
transferNote = "纯幂函数 γ = 1.8（经典 Mac 显示默认传递函数）。"
sources = [
  { title = "Bruce Lindbloom — RGB Working Space Information", url = "https://www.brucelindbloom.com/index.html?WorkingSpaceInfo.html" },
  { title = "Apple ColorSync / Adobe Photoshop legacy profile" }
]
+++
