+++
title = "Bianco PC 2010"
date = 2026-11-28T14:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
variant = "en"
ref = "bianco-pc"
intro = "Positive-constrained (PC) solution from Bianco & Schettini (2010): adds a spectral non-negativity penalty to the corresponding-colour objective to suppress negative sensitivity lobes."
sources = [
  { title = "Bianco, S., & Schettini, R. (2010). Two new von Kries based chromatic adaptation transforms found by numerical optimization. Color Research & Application, 35(3), 184–192.", url = "https://doi.org/10.1002/col.20573" }
]
+++

Compared with the unconstrained optimum ([Bianco–Schettini](/en/cat/bianco-schettini/)), the PC matrix reduces the short-wave negative term in row 1 from `−0.1539` to `−0.0404` and the long-wave negative term in row 2 from `−0.8904` to `−0.3775`, trading a small amount of fitting freedom to eliminate visible negative lobes across the CIE 1931 2° spectrum — useful where downstream power or logarithmic stages require non-negative spectral responses.
