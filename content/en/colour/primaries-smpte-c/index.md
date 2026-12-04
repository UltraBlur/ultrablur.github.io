+++
title = "SMPTE-C primaries (D65)"
aliases = ["/en/colour/smpte-c/", "/en/colour/smpte-170m/", "/en/colour/bt601-525/"]
type = "colour"
variant = "en"
ref = "primaries-smpte-c"
date = 2026-12-04T16:00:00+08:00
draft = false
intro = "SMPTE-C defines the studio reference-monitor primaries for 525-line North American SDTV (later NTSC), specified in SMPTE RP 145 and SMPTE 170M and shared by the 525-line parameters of ITU-R BT.601."
gamutNote = "Primaries come from SMPTE RP 145 (Conrac C phosphors), matching ITU-T H.273 ColourPrimaries = 6; the early 1125-line analogue HDTV standard SMPTE 240M (ColourPrimaries = 7) shares identical primaries and D65 white point, differing only in transfer function, so it is not listed separately. The matrix is rebuilt from primaries + D65 with the white point normalised to Y = 1."
whiteNote = "The reference white point is D65 (0.3127, 0.3290). Japanese 525-line television (NTSC-J / ARIB TR-B9) historically targeted a ~9300K white point rather than D65."
transferNote = "The SMPTE 170M OETF shares the BT.709 OETF formula (linear below 0.018); the historical reference CRT EOTF was approximately pure power γ = 2.2–2.4, later formalised by BT.1886."
sources = [
  { title = "SMPTE RP 145:2004 — SMPTE C Color Monitor Colorimetry" },
  { title = "SMPTE ST 170M:2004 — Television: Composite Analog Video Signal — NTSC for Studio Applications" },
  { title = "ITU-R BT.601-7 — Studio encoding parameters of digital television for standard 4:3 and wide-screen 16:9 aspect ratios", url = "https://www.itu.int/rec/R-REC-BT.601" },
  { title = "ITU-T H.273 — Coding-independent code points for video signal type identification (ColourPrimaries = 6)", url = "https://www.itu.int/rec/T-REC-H.273" }
]
+++
