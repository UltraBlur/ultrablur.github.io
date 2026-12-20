+++
title = "ADX16"
type = "colour"
variant = "en"
ref = "adx16"
date = 2026-11-06T10:00:00+08:00
draft = false
wip = true
sources = [
  { title = "SMPTE ST 2065-2:2020: Academy Printing Density (APD) — Spectral Responsivities, Reference Measurement Device and Spectral Calculation (PDF)", url = "https://pub.smpte.org/pub/st2065-2/st2065-2-2020.pdf" },
  { title = "SMPTE ST 2065-3:2020: Academy Density Exchange Encoding (ADX10 / ADX16) (PDF)", url = "https://pub.smpte.org/pub/st2065-3/st2065-3-2020.pdf" },
  { title = "ACES: Background on ADX Channel Gains (PDF)", url = "https://community.acescentral.com/uploads/default/original/2X/b/bb88519b27540c6015a330b6665523e33f493b6e.pdf" }
]
noteBox = "ST 2065-3 defines integer code values for printing density only, with no primaries, white point or transfer curve. The chromaticity diagram and relative exposure matrix on this page combine ACES EXP → ACES with AP0 to represent the linear “Relative Exposure” basis; ADX16 shares the same density scale as ADX10."
intro = "16-bit linear integer encoding of Academy Printing Density (APD) defined in SMPTE ST 2065-3, with 1/16 the step size of ADX10 and a span of about 8.2 density units."
+++

```text
ADX16_c = clamp(round(gain_c × (APD_c − Dmin_c) × 8000 + 1520),  0, 65535)
gain_R = 1.00   gain_G = 0.92   gain_B = 0.95
```

Both slope and `Dmin` anchor are 16× those of [ADX10](/en/colour/adx10/) (`8000 = 500 × 16`, `1520 = 95 × 16`), adding 4 bits of quantisation precision and 2 bits of density range (`APD − Dmin` from `−0.190` to `8.002` on R, with upper codes serving as scanner and `Dmin` calibration headroom). Bit-depth conversion and the ACES transform chain are on the [ADX10](/en/colour/adx10/) page.

The plotted curve and anchor table normalise by `16 × 1023 = 16368` (ADX10 full-scale `2.048` D = `1.0`), coinciding with ADX10 while full-scale `65535` reaches ~`4.0`. The shader above normalises across the full `8.192` D span. In 16-bit, `Dmin = 1520`, 18% grey is code `7120` (`0.4346` on `÷16368`). Relative exposures of `0` and `1.0` correspond to 16-bit code values `1312` and `10384` respectively.
