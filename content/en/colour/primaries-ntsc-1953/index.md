+++
title = "NTSC (1953) primaries (Illuminant C)"
aliases = ["/en/colour/ntsc/", "/en/colour/ntsc-1953/", "/en/colour/bt470-m/"]
type = "colour"
variant = "en"
ref = "primaries-ntsc-1953"
date = 2026-12-04T16:00:00+08:00
draft = false
intro = "The original 1953 FCC NTSC colour television standard (ITU-R BT.470-6 System M), specified with wide primaries and a CIE Illuminant C white point. Because production CRT phosphors soon departed from the specification, North American broadcasting later moved to SMPTE-C (D65)."
gamutNote = "Primaries come from the 1953 FCC NTSC specification and ITU-T H.273 ColourPrimaries = 4; its green primary (0.21, 0.71) was later reused by Adobe RGB (1998). The matrix is rebuilt from primaries + Illuminant C with the white point normalised to Y = 1; its Y row (0.2989 / 0.5866 / 0.1145) is the origin of the familiar 0.299 / 0.587 / 0.114 luminance weights."
whiteNote = "The white point uses the site-wide CIE 15:2018 (2° observer) Illuminant C coordinates (0.31006, 0.31616); ITU-R BT.470-6 and H.273 round this to three decimals as (0.310, 0.316), shifting the rebuilt matrix by about 1e-4."
transferNote = "FCC 1953 / ITU-R BT.470-6 System M assumes a pure power γ = 2.2 display."
sources = [
  { title = "FCC Report and Order, Docket No. 10637 (1953) — NTSC Color Television Standards" },
  { title = "ITU-R BT.470-6 — Conventional television systems (System M)", url = "https://www.itu.int/rec/R-REC-BT.470" },
  { title = "ITU-T H.273 — Coding-independent code points for video signal type identification (ColourPrimaries = 4)", url = "https://www.itu.int/rec/T-REC-H.273" }
]
+++
