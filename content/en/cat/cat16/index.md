+++
title = "CAT16"
date = 2026-11-11T22:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
variant = "en"
ref = "cat16"
intro = "The CAT16 matrix is used in CAM16 (Li et al. 2017). CAM16 performs chromatic adaptation and then non-linear compression in the same response space. This page demonstrates the adaptation step. See [Basic problems](/en/cat/basis/) for the shared comparison conditions."
sources = [
  { title = "Li, C., Li, Z., Wang, Z., Xu, Y., Luo, M. R., Cui, G., Melgosa, M., Brill, M. H., & Pointer, M. (2017). Comprehensive color solutions: CAM16, CAT16, and CAM16-UCS. Color Research & Application, 42(6), 703–718.", url = "https://doi.org/10.1002/col.22131" }
]
+++

Whereas CIECAM02 adapts chromaticity in CAT02 space before converting via `M_HPE · M_CAT02⁻¹` to HPE space for non-linear luminance compression, CAM16 performs adaptation followed by compression in the CAT16 response space (scaling toward `Y_w` internally; shown above as a standalone two-white chromatic adaptation).

CAT16 also eliminates negative responses to monochromatic stimuli:

| 470 nm monochromatic (Y = 100) | R | G | B |
| --- | --- | --- | --- |
| CAT02 | −29.53 | 27.30 | 1393.81 |
| CAT16 | 78.35 | 131.60 | 1353.41 |

Evaluated across the CIE 1931 2° standard table (380–780 nm at 1 nm steps, 401 wavelengths), [CAT02](/en/cat/cat02/) produces at least one negative channel at 252 wavelengths (172 within 380–700 nm), whereas CAT16 remains positive across the entire spectrum.
