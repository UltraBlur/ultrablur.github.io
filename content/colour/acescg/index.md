+++
title = "ACEScg"
date = 2026-11-06T10:00:00+08:00
draft = false
category = "Scene Referred"
primaries = [[0.7130, 0.2930], [0.1650, 0.8300], [0.1280, 0.0440]]
whitePoint = [0.32168, 0.33767]
whiteName = "ACES D60"
matrix = [[0.662454181109, 0.134004206456, 0.156187687005], [0.272228716781, 0.674081765811, 0.053689517408], [-0.005574649490, 0.004060733529, 1.010339100313]]
sources = [
  { title = "ACES Documentation：ACEScg", url = "https://docs.acescentral.com/encodings/acescg/" }
]

intro = "AP1 原色、线性编码，用于 CGI 渲染与合成的浮点工作空间。"
+++

线性输入 0.18 在 ACEScg 中仍为 0.18。浮点编码也可以表示大于 1 的值。
