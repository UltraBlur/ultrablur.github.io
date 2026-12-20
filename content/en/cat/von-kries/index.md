+++
title = "von Kries"
date = 2026-11-11T22:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
variant = "en"
ref = "von-kries"
intro = "Modern implementation of the von Kries coefficient law in the Hunt–Pointer–Estevez (HPE) physiological cone space."
sources = [
  { title = "von Kries, J. (1902). Chromatic adaptation. In Festschrift der Albrecht-Ludwigs-Universität." },
  { title = "Hunt, R. W. G. (2004). The Reproduction of Colour (6th ed.). Wiley." }
]
+++

von Kries (1902) postulated independent gain scaling across the three cone mechanisms; because neither CIE XYZ nor modern cone fundamentals existed at the time, contemporary colour science typically pairs "classical von Kries adaptation" with the HPE cone matrix.

Two row normalisations of HPE are common: the matrix on this page normalises D65 to `(1, 1, 1)` (`1.000004, 1.000002, 0.999995` with this site's four-decimal `xy`), whereas the CIECAM02 form (CIE 15:2018 Equation D.9) normalises to equal-energy `E` with `[0, 0, 1]` in the third row. Because `M⁻¹ · diag(R_wr/R_w, …) · M` is invariant to per-row constant scaling of `M`, the two HPE matrices produce identical adaptation up to matrix-rounding residuals.
