+++
title = "PAL / SECAM primaries (EBU Tech 3213, D65)"
aliases = ["/en/colour/pal/", "/en/colour/ebu-3213/", "/en/colour/bt601-625/"]
type = "colour"
variant = "en"
ref = "primaries-pal-ebu"
date = 2026-12-04T16:00:00+08:00
draft = false
intro = "EBU Tech 3213 defines the primaries and D65 white point of European 625-line PAL / SECAM studio monitors, corresponding to ITU-R BT.470-6 Systems B, G and I and the 625-line parameters of ITU-R BT.601."
gamutNote = "Primaries come from EBU Tech 3213-E (1975) and ITU-T H.273 ColourPrimaries = 5. Red and blue match later Rec.709 / sRGB, with only green shifted to (0.29, 0.60) — Rec.709 is in effect a compromise between EBU Tech 3213 and SMPTE-C. The matrix is rebuilt from primaries + D65 with the white point normalised to Y = 1."
whiteNote = "The white point uses D65 (0.3127, 0.3290) per EBU Tech 3213-E and H.273; ITU-R BT.470-6 Systems B/G/I round it to three decimals as (0.313, 0.329)."
transferNote = "ITU-R BT.470-6 Systems B/G/I nominally assume a pure power γ = 2.8 display; actual European broadcast CRT monitors ran closer to γ ≈ 2.35–2.4, while digital BT.601 encoding reuses the BT.709 OETF."
sources = [
  { title = "EBU Tech 3213-E (1975) — E.B.U. Standard for Chromaticity Tolerances for Studio Monitors" },
  { title = "ITU-R BT.470-6 — Conventional television systems (Systems B, G, I)", url = "https://www.itu.int/rec/R-REC-BT.470" },
  { title = "ITU-R BT.601-7 — Studio encoding parameters of digital television for standard 4:3 and wide-screen 16:9 aspect ratios", url = "https://www.itu.int/rec/R-REC-BT.601" },
  { title = "ITU-T H.273 — Coding-independent code points for video signal type identification (ColourPrimaries = 5)", url = "https://www.itu.int/rec/T-REC-H.273" }
]
+++
