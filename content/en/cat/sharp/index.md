+++
title = "Sharp"
date = 2026-11-11T22:00:00+08:00
draft = false
type = "colour"
layout = "cat-single"
variant = "en"
ref = "sharp"
intro = "Chromatic adaptation matrix optimised via spectral sharpening on Lam's visual corresponding-colour dataset by Finlayson & Süsstrunk (2000)."
sources = [
  { title = "Finlayson, G. D., & Süsstrunk, S. (2000). Performance of a chromatic adaptation transform based on spectral sharpening. Proc. IS&T/SID 8th Color Imaging Conference, 49–53." }
]
+++

With a leading diagonal weight of `1.2694` and negative green/blue cross-terms in the first row, Sharp applies the most aggressive long-wave sharpening among the ten transforms here: its effective spectral sensitivity peaks are narrower and overlap less than Bradford or CAT02, accompanied by the deepest negative lobe around 500 nm.
