+++
title = "FilmLight Cineon PD Log / Generic Negative"
type = "colour"
variant = "en"
ref = "filmlight-generic-negative"
date = 2026-11-06T10:00:00+08:00
draft = false
wip = true
gamutNote = "No chromaticity diagram: the linear end of this space is D65-normalised Von Kries (HPE) LMS cone space, and the three columns of the matrix below are virtual cone basis vectors outside the spectral locus rather than RGB primaries."
intro = "This camera negative model assumes a Cineon-calibrated scanner and ideal SMPTE printing density."
+++

Decoding (`convertToLinear`) applies a dye-absorption unmixing matrix, the Cineon printing-density log curve (black at 95, reference white at 685, normalised `685 / 1023 = 0.6696`, ~300 code values/decade; 18% grey at `0.4573`), and a generic negative spectral-sensitivity matrix. Both matrices have unit row sums, preserving the neutral axis.

Stock spectral responsivity is folded into `K. Spectral Sensitivity`, so the linear output represents Hunt–Pointer–Estévez (HPE) cone responses (LMS) rather than RGB. The matrix below is the inverse of the D65-normalised HPE matrix: the L and M columns have `Z = 0` and lie on the `z = 0` (`x + y = 1`) line at `(0.8374, 0.1626)` and `(2.3022, −1.3022)`; the S column has `Y = 0` and lies on the alychne (`y = 0`) at `(0.1680, 0.0000)`. None is a visible colour or defines a film gamut.
