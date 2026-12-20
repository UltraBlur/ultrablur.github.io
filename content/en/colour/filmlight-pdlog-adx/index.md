+++
title = "FilmLight Academy PD Log / ~ADX"
type = "colour"
variant = "en"
ref = "filmlight-pdlog-adx"
date = 2026-11-06T10:00:00+08:00
draft = false
wip = true
gamutNote = "No chromaticity diagram: chromaticity borrows the ADX “Relative Exposure” linear basis rather than a film gamut, and both the matrix and non-linearity act in the code-value domain."
transferNote = "Linear values of 0 and 1.0 encode to 0.0000 and 0.7021, corresponding to full-range 10-bit code values of 0 and 718."
intro = "This negative film model combines the ADX interlayer matrix with a rational S-curve to compress the scene exposure range."
+++

Shares the `CDD → CID` matrix and “Relative Exposure” chromaticity basis with [ADX10](/en/colour/adx10/), but places the non-linearity differently: ADX dequantises to density before matrix unmixing and a density-to-exposure LUT, whereas this entry applies the matrix directly to normalised code values followed by `c / (1 + c)` with `c = √(E / 0.18)`. 18% grey (`c = 1`) encodes to `0.5000`, with a mid-point log slope of about 0.59 across a ~2.05 D Cineon span; above `0.75` (`c = 3`, relative exposure `1.62`) it extends linearly along the tangent `16c − 9` so the inverse stays well-behaved in extreme highlights.
