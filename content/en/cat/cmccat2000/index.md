+++
title = "CMCCAT2000"
date = 2026-11-11T22:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
variant = "en"
ref = "cmccat2000"
intro = "Linear reversible chromatic adaptation transform recommended by the Colour Measurement Committee (CMC), revising CMCCAT97 to remove its non-invertible blue-channel exponent."
sources = [
  { title = "Li, C., Luo, M. R., Rigg, B., & Hunt, R. W. G. (2002). CMC 2000 chromatic adaptation transform: CMCCAT2000. Color Research & Application, 27(1), 49–58.", url = "https://doi.org/10.1002/col.10005" }
]
+++

CMCCAT2000 computes `D` jointly from the source and reference adapting luminances `L_A1, L_A2` (mean luminance in the logarithmic term, luminance difference in the asymmetry term). When both whites are normalised to `Y_w = Y_wr = 100`, the luminance ratio factor satisfies `a = D` and the channel gains simplify to `D_R = D · R_wr / R_w + 1 − D`; both the white-point widget above and the index-page sandbox evaluate this equal-luminance form using the slider value of `D`.
