+++
title = "ADX10"
type = "colour"
variant = "en"
ref = "adx10"
date = 2026-11-06T10:00:00+08:00
draft = false
wip = true
sources = [
  { title = "SMPTE ST 2065-2:2020: Academy Printing Density (APD) — Spectral Responsivities, Reference Measurement Device and Spectral Calculation (PDF)", url = "https://pub.smpte.org/pub/st2065-2/st2065-2-2020.pdf" },
  { title = "SMPTE ST 2065-3:2020: Academy Density Exchange Encoding (ADX10 / ADX16) (PDF)", url = "https://pub.smpte.org/pub/st2065-3/st2065-3-2020.pdf" },
  { title = "ACES: Background on ADX Channel Gains (PDF)", url = "https://community.acescentral.com/uploads/default/original/2X/b/bb88519b27540c6015a330b6665523e33f493b6e.pdf" }
]
noteBox = "ST 2065-3 defines integer code values for printing density only, with no primaries, white point or transfer curve. The chromaticity diagram and relative exposure matrix on this page combine ACES EXP → ACES with AP0 to represent the linear “Relative Exposure” basis, not a film or ADX gamut."
intro = "10-bit linear integer encoding of Academy Printing Density (APD, ST 2065-2) defined in SMPTE ST 2065-3, mapping per-channel density above base Dmin to code values."
+++

## Density encoding and bit-depth conversion

```text
ADX16_c = clamp(round(gain_c × (APD_c − Dmin_c) × 8000 + 1520),  0, 65535)
ADX10_c = clamp(round(gain_c × (APD_c − Dmin_c) ×  500 +   95),  0, 1023)
gain_R = 1.00   gain_G = 0.92   gain_B = 0.95
```

| Channel | Gain | Density span (APD − Dmin) in ADX16 | Density span (APD − Dmin) in ADX10 |
| --- | --- | --- | --- |
| R | 1.00 | −0.190 … 8.002 | −0.190 … 1.856 |
| G | 0.92 | −0.207 … 8.698 | −0.207 … 2.017 |
| B | 0.95 | −0.200 … 8.423 | −0.200 … 1.954 |

Unexposed base minimum density `Dmin` is anchored at code value 95 (1520 in 16-bit), leaving 0.19 density units of headroom below it (`APD − Dmin = −0.190` at code 0 on R); full-scale 1023 covers about 2.05 density units, comparable to 10-bit Cineon. The channel gains `1.00 / 0.92 / 0.95` are a weighted average across common motion-picture colour negatives, aligning neutral-exposure density increments to equal code values. `ADX10 → ADX16` multiplies by 16 (Equation 3); the reverse uses `FLOOR((ADX16 + 7) / 16)` when `FLOOR(ADX16 / 16)` is even and `FLOOR((ADX16 + 8) / 16)` when odd, clamped to 1023 (Equation 4).

## Transform to ACES AP0 and anchors

ACES (`ACEScsc.Academy.ADX10_to_ACES`) converts ADX code values to linear AP0 in five steps: dequantisation to channel-dependent density (CDD) → `CDD → CID` interlayer unmixing matrix → 11-point density-to-log-exposure LUT → `10^x` → `EXP → ACES` matrix (both matrices have unit row sums, represent stock averages supplied by Kodak and Fuji, and are outside the SMPTE standard).

```text
CDD → CID
[ 0.75573  0.22197  0.02230 ]
[ 0.05901  0.96928 −0.02829 ]
[ 0.16134  0.07406  0.76460 ]

EXP → ACES
[ 0.72286  0.12630  0.15084 ]
[ 0.11923  0.76418  0.11659 ]
[ 0.01427  0.08213  0.90359 ]
```

The `convertFromLinear` / `convertToLinear` functions above provide a piecewise analytical fit to the first four steps (to relative exposure). The relative exposure matrix is `AP0 → XYZ` post-multiplied by `EXP → ACES`. Because channel unmixing precedes a non-linear LUT, the chromaticity triangle is not a gamut boundary for ADX code values, and ACES defines no inverse `ACES → ADX` transform.

On the fitted curve, relative exposures of `0` (by linear extrapolation of the first segment) and `1.0` correspond to 10-bit code values `82` and `649` respectively. The curve places 18% grey (stop 0) at code `445` (`0.4346`) — distinct from the ST 2065-3 `Dmin = 95` anchor.
