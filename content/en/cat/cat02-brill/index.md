+++
title = "CAT02 Brill 2008"
date = 2026-11-28T14:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
variant = "en"
ref = "cat02-brill"
intro = "Brill & Süsstrunk's (2008) partial repair of CAT02: keep the first two rows unchanged and replace the third row [0.0030, 0.0136, 0.9834] with [0, 0, 1]."
sources = [
  { title = "Brill, M. H., & Süsstrunk, S. (2008). Repairing gamut problems in CIECAM02: A progress report. Color Research & Application, 33(5), 424–426.", url = "https://doi.org/10.1002/col.20432" },
  { title = "CIE 159:2004 — A colour appearance model for colour management systems: CIECAM02", url = "https://cie.co.at/publications/colour-appearance-model-colour-management-systems-ciecam02" }
]
+++

Setting the third row to `[0, 0, 1]` equates the short-wave channel directly to `Z` (matching HPE's third row), eliminating the purple-line crossover and part of the inverse-transform singularities caused by coupling `[0.0030, 0.0136, 0.9834]` with the first two rows near extreme blue gamut boundaries. In the effective spectral sensitivity plot only `β` shifts slightly, while `ρ`, `γ` and the 470 nm negative lobe in `ρ` remain identical to [CAT02](/en/cat/cat02/).
