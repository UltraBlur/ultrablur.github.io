+++
title = "XYZ Scaling"
date = 2026-11-28T14:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
variant = "en"
ref = "xyz-scaling"
intro = "Baseline control: set M = I and scale CIE XYZ directly by the per-channel ratios of source and target whites."
sources = [
  { title = "Fairchild, M. D. (2013). Color Appearance Models (3rd ed.). Wiley." }
]
+++

The three CIE XYZ channels do not correspond to independent physiological receptors (`X` combines long- and short-wave lobes, `Y` matches photopic luminous efficiency, and `Z` is concentrated at short wavelengths). Diagonal scaling in `XYZ` maps the source white onto the target white (multiplying by `diag(1.0146, 1.0000, 0.7576)` for `D65 → D50` while leaving `Y` unchanged for every stimulus), its predictions for coloured samples can differ from cone-space transforms. Comparing accuracy requires corresponding-colour observations. In colour science it serves primarily as a baseline to quantify the benefit of a cone transform.
