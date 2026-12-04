+++
title = "ColorMatch RGB 原色（D50）"
aliases = ["/colour/colormatch-rgb/", "/colour/colormatch/"]
date = 2026-12-04T16:00:00+08:00
draft = false
category = "Display Referred"
gamutOnly = true
primaries = [[0.6300, 0.3400], [0.2950, 0.6050], [0.1500, 0.0750]]
whitePoint = [0.3457, 0.3585]
whiteName = "D50"
matrix = [[0.509466799631, 0.320879544177, 0.133949332622], [0.274950336309, 0.658074997381, 0.066974666311], [0.024260323792, 0.108772726840, 0.692071551879]]
intro = "ColorMatch RGB 源自 Radius PressView 印前 CRT 监视器，采用 D50 白点以匹配 5000K 印刷看样灯箱，是 1990 年代桌面出版与印前流程的经典工作空间。"
gamutNote = "原色与 D50 白点按 Radius PressView 配置文件及 Bruce Lindbloom 汇总表；矩阵由原色 + D50 重建，白点归一化至 Y = 1。"
transferNote = "纯幂函数 γ = 1.8（Radius PressView 印前监视器默认传递函数）。"
sources = [
  { title = "Bruce Lindbloom — RGB Working Space Information", url = "https://www.brucelindbloom.com/index.html?WorkingSpaceInfo.html" },
  { title = "Radius PressView / Adobe Photoshop legacy profile" }
]
+++
