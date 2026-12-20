+++
title = "CAT02"
date = 2026-11-11T22:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
variant = "en"
ref = "cat02"
intro = "Chromatic adaptation matrix of CIECAM02: chromatic adaptation is performed in CAT02 sharpened space before converting to HPE space for non-linear luminance compression."
sources = [
  { title = "CIE 15:2018 — Colorimetry, 4th edition (Annex D.1)", url = "https://cie.co.at/publications/colorimetry-4th-edition" },
  { title = "CIE 159:2004 — A colour appearance model for colour management systems: CIECAM02", url = "https://cie.co.at/publications/colour-appearance-model-colour-management-systems-ciecam02" },
  { title = "Brill, M. H., & Süsstrunk, S. (2008). Repairing gamut problems in CIECAM02: A progress report. Color Research & Application, 33(5), 424–426.", url = "https://doi.org/10.1002/col.20432" }
]
+++

Inside full CIECAM02, stimuli mapped by `M_CAT02` are first scaled diagonally toward the internal equal-energy baseline (`X_wr = Y_wr = Z_wr = 100`) according to `D`, then converted via `M_HPE · M_CAT02⁻¹` to HPE space for power-law luminance compression; the `D65 → D50` matrix shown above extracts CAT02 as a standalone two-white chromatic adaptation.

Because the third entry of the first row is `−0.1624`, saturated short-wave stimuli can produce a negative `R` response — for example, a 470 nm monochromatic stimulus (`Y = 100`, `XYZ = 214.73 / 100.00 / 1415.30`) yields `R = −29.53, G = 27.30, B = 1393.81`. A negative raw CAT02 channel does not necessarily remain negative after conversion to HPE (under D65 and `L_A = 20 cd/m²`, all three HPE channels of that 470 nm stimulus are positive); CIECAM02 invokes its sign-preserving compression branch only when an HPE response itself is negative. For gamut degeneracies and inverse singularities near extreme blue-purple boundaries, see the partial patch [CAT02 Brill 2008](/en/cat/cat02-brill/) and the single-space redesign [CAT16](/en/cat/cat16/).
