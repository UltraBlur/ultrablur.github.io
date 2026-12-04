+++
title = "HLG"
type = "colour"
variant = "en"
ref = "hlg"
date = 2026-11-06T10:00:00+08:00
draft = false
sources = [
  { title = "ITU-R BT.2100-3: Parameter values for HDR television (HLG, PQ) (PDF)", url = "https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.2100-3-202502-I!!PDF-E.pdf" }
]
intro = "HLG is the BT.2100 transfer function (OETF + OOTF); system gamma is 1.2 at the 1000 cd/m² reference display."
+++

The HLG OETF is fixed: it maps scene-linear light to a 0–1 signal and does not depend on the display. Display light comes from the OOTF — F_D = α·Y_S^(γ−1)·R_S (and likewise for G and B), where α is the display's nominal peak luminance and γ the system gamma: 1.2 at 1000 cd/m², otherwise per Note 5f of Table 5 in BT.2100. The same signal therefore produces different light on displays of different peak luminance. The curve above is the neutral axis: with equal channels Y_S equals the signal, and the OOTF reduces to a power law.

Ticking “Compare peak whites” overlays five reference peak whites — 100 / 400 / 1000 / 2000 / 4000 cd/m². On the relative axis all five curves run from (0,0) to (1,1), and raising L_w from 100 to 4000 pushes γ from 0.85 to 1.48, bending each curve further down; the fan they enclose is the spread of system gamma over that luminance range. On the absolute axis — best with the log vertical axis — you instead see each peak's dynamic range, and the 1000 cd/m² curve passes exactly through BT.2408's 203 cd/m² diffuse white at code value 0.75.

For a non-zero black level L_B, Table 5 Note 5g applies the β signal offset: β = √(3(L_B/L_w)^(1/γ)), with the lifted signal E′eff = max(0, (1−β)E′ + β). While β ≤ 0.5, code value 0 maps exactly to L_B and code value 1 still maps to L_w — the endpoints stay put and only the shadows lift. Beyond β > 0.5 that identity no longer closes, so the calculation clamps the black level at L_B/L_w ≤ (1/12)^γ.
