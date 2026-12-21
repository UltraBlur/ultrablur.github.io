+++
title = "Sony S-Gamut / S-Log"
date = 2026-11-06T10:00:00+08:00
draft = false
category = "Scene Referred"
primaries = [[0.7300, 0.2800], [0.1400, 0.8550], [0.1000, -0.0500]]
whitePoint = [0.31270, 0.32900]
whiteName = "D65"
matrix = [[0.706482713192, 0.128801049791, 0.115172164069], [0.270979670813, 0.786606411221, -0.057586082034], [-0.009677845386, 0.004600037493, 1.094135558654]]
sources = [
  { title = "Sony：S-Log Whitepaper（Rev. 1.110，日文，PDF）", url = "https://www.sony.jp/products/Professional/c_c/hdcam_sr/whats/pdf/SonyLogWhitepaperJpn1110.pdf" }
]

intro = "S-Gamut 以 D65 为参考白。经 Sony 的输入变换（IDT）转换到 ACES 后，三个原色的色度坐标保持不变，白点变为 ACES D60。"
+++

[对照 S-Log2 的两种校准](/colour/sony-slog2/)。
