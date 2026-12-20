+++
title = "Basic problems"
date = 2026-11-11T22:00:00+08:00
draft = false
type = "colour"
layout = "cat-prose"
catViz = true
variant = "en"
sources = [
  { title = "CIE 15:2018 — Colorimetry, 4th edition (Annex D)", url = "https://cie.co.at/publications/colorimetry-4th-edition" },
  { title = "CIE 159:2004 — A colour appearance model for colour management systems: CIECAM02", url = "https://cie.co.at/publications/colour-appearance-model-colour-management-systems-ciecam02" },
  { title = "CIE 109-1994 — A method of predicting corresponding colours under different chromatic and illuminance adaptations" },
  { title = "Li, C., Luo, M. R., Rigg, B., & Hunt, R. W. G. (2002). CMC 2000 chromatic adaptation transform: CMCCAT2000. Color Research & Application, 27(1), 49–58.", url = "https://doi.org/10.1002/col.10005" },
  { title = "Brill, M. H., & Süsstrunk, S. (2008). Repairing gamut problems in CIECAM02: A progress report. Color Research & Application, 33(5), 424–426.", url = "https://doi.org/10.1002/col.20432" },
  { title = "Bianco, S., & Schettini, R. (2010). Two new von Kries based chromatic adaptation transforms found by numerical optimization. Color Research & Application, 35(3), 184–192.", url = "https://doi.org/10.1002/col.20573" },
  { title = "Zhai, Q., & Luo, M. R. (2018). Study of chromatic adaptation via neutral white matches on different viewing conditions. Optics Express, 26(6), 7724–7739.", url = "https://doi.org/10.1364/OE.26.007724" }
]
+++

Two stimuli are **corresponding colours** when each, viewed under its own adapting condition, produces the same colour appearance. Given a source white and a reference (target) white, a chromatic adaptation transform (CAT) maps source `XYZ` tristimulus values to their corresponding values under the target white.

To compare all ten transforms on a common footing, this site evaluates them in a single-step diagonal von Kries form with equal-luminance white normalisation (`Y_w = Y_wr = 100`), varying only the 3×3 matrix `M`. Original model specifications are not always reduced to swapping `M`: Lam's (1985) original Bradford transform includes a non-linear exponent on the blue channel, full CMCCAT2000 includes a two-field luminance ratio factor, and CIECAM02 / CAM16 follow adaptation with non-linear luminance compression and appearance correlates.

## Unified one-step form

<div class="c-eq">
  <span class="c-eq-l">(R<sub>w</sub>, G<sub>w</sub>, B<sub>w</sub>)ᵀ = M · XYZ<sub>w</sub></span>
  <span class="c-eq-r">source white mapped to cone responses</span>
  <span class="c-eq-l">(R<sub>wr</sub>, G<sub>wr</sub>, B<sub>wr</sub>)ᵀ = M · XYZ<sub>wr</sub></span>
  <span class="c-eq-r">reference (target) white in the same space</span>
  <span class="c-eq-l">D<sub>R</sub> = D · R<sub>wr</sub>/R<sub>w</sub> + 1 − D</span>
  <span class="c-eq-r">per-channel gain (likewise for G, B), with degree of adaptation D ∈ [0, 1]</span>
  <span class="c-eq-l">(R, G, B)ᵀ = M · XYZ</span>
  <span class="c-eq-r">sample mapped to the same space</span>
  <span class="c-eq-l">(R<sub>c</sub>, G<sub>c</sub>, B<sub>c</sub>)ᵀ = diag(D<sub>R</sub>, D<sub>G</sub>, D<sub>B</sub>) · (R, G, B)ᵀ</span>
  <span class="c-eq-r">per-channel diagonal scaling</span>
  <span class="c-eq-l">(X<sub>c</sub>, Y<sub>c</sub>, Z<sub>c</sub>)ᵀ = M⁻¹ · (R<sub>c</sub>, G<sub>c</sub>, B<sub>c</sub>)ᵀ</span>
  <span class="c-eq-r">inverse transform back to tristimulus values</span>
</div>

Subscript `w` denotes the source white, `wr` the reference (target) white, and `c` the adapted tristimulus output. The scalar `D` is the degree of adaptation; `D_R, D_G, D_B` are the three channel gain factors determined solely by the two white points and `D`, shared by every stimulus in the scene. At `D = 1` (complete adaptation), `D_R = R_wr / R_w` maps the source white onto the target white; at `D = 0`, all three gains equal `1` and the transform reduces to the identity.

## Effective cone sensitivities

Applying `M` to the CIE 1931 2° colour-matching functions `M · [x̄(λ), ȳ(λ), z̄(λ)]ᵀ` and normalising each channel to its peak yields the three effective spectral sensitivity curves implied by the transform. Spectral sharpening narrows the peaks and reduces channel overlap to improve corresponding-colour prediction, typically introducing negative lobes in the 450–510 nm blue-green region where monochromatic lights evaluate negative.

{{< cat-cones >}}

CAT02 shows a pronounced negative lobe in `ρ` near 470 nm; Brill (2008) modifies only the third row, leaving the `ρ` lobe unchanged; Bianco PC (2010) adds a negative-response penalty during optimisation to suppress visible negative lobes across the spectrum.

## Numerical comparison across ten transforms

Applying all ten transforms (`D65 → D50`, `D = 1`) to the same sample (`XYZ = 16.670 / 20.000 / 30.000` under D65, `xy = 0.25 / 0.30`):

{{< cat-compare >}}

Most of the spread in `X_c` comes from `XYZ Scaling` (diagonal scaling in `XYZ`) at one end and `Bianco PC 2010` at the other; the remaining cone-space transforms agree to the second decimal place, with `D_B` clustered around `0.75` (discounting roughly one quarter of the short-wave response when moving from D65 to the warmer D50 white).

## White-point convention

White points on this site use four-decimal `xy` chromaticities normalised to `Y = 100` (e.g. D65 at `0.3127, 0.3290` and D50 at `0.3457, 0.3585`; five-decimal values are `0.31271, 0.32902` and `0.34567, 0.35850`). All equivalent matrices on the entry pages follow from these four-decimal coordinates.

## Degree of adaptation D

**CIECAM02 / CAM16** (CIE 159:2004; CIE 15:2018 Equation D.1):

```text
D = F · [1 − (1/3.6) · exp(−(L_A + 42) / 92)]
```

`L_A` is the adapting field luminance (cd/m²), and the surround factor `F` takes `1.0` (`Average`), `0.9` (`Dim`), or `0.8` (`Dark`), with `D` clipped to `[0, 1]`. `D` depends only on viewing conditions, independent of white-point chromaticities.

**CMCCAT2000** (Li et al. 2002) depends on both source and reference adapting luminances `L_A1, L_A2`:

```text
D = F · [0.08 · log₁₀(0.5(L_A1 + L_A2)) + 0.76 − 0.45 · (L_A1 − L_A2) / (L_A1 + L_A2)]
```

clipped to `[0, 1]`, and incorporates the white-luminance ratio factor `a = D · Y_w / Y_wr`:

```text
D_R = a · R_wr / R_w + 1 − D
```

When both white points are normalised to `Y = 100`, `a = D` and this reduces to the unified one-step expression above.

**CIE 109-1994** does not use a single scalar `D`; instead, it computes power-law effective adapting terms separately for each cone channel from test and reference illuminances `E_o1, E_o2` and background luminance factor `Y_o`.

## One-step versus two-step adaptation

When source and target viewing conditions have unequal degrees of adaptation (`D_b ≠ D_d`), or even equal `D < 1`, the one-step formula `D_R = D · R_wr/R_w + 1 − D` cannot represent both states simultaneously and is not invertible upon swapping source and target whites.

Zhai & Luo (2018) decompose adaptation into two symmetric steps: first adapt from the source white to a baseline illuminant (typically equal-energy `E`) using `D_b`, then apply the inverse mapping from the baseline to the target white using `D_d`. Swapping source and target together with `(D_b, D_d)` yields an exact inverse; `D_b = D_d = 0` gives the identity, and `D_b = D_d = 1` cancels the baseline illuminant to recover standard complete adaptation.

{{< cat-twostep >}}

The right-hand chart uses source white `A` itself as the sample to compare the one-step landing (`D_b` only, red dashed) against the two-step path via `E` (blue solid); as `D_b` and `D_d` diverge, the two `u'v'` landings separate systematically.

## Scope and limitations

- **Internal appearance-model reference white versus standalone CAT**: inside CIECAM02, CAT02 scales toward an internal equal-energy baseline (`X_wr = Y_wr = Z_wr = 100`) by `D` before converting via `M_HPE · M_CAT02⁻¹` to HPE space for non-linear luminance compression (CIE 15:2018 Equations D.6, D.7, D.18), whereas CAM16 performs both in CAT16. The `D65 → D50` matrices on the entry pages extract each matrix as a standalone two-white chromatic adaptation.
- **Tristimulus-only linear mapping**: two metameric samples matching under D65 can mismatch under a narrow-band source; no 3×3 `XYZ`-based CAT can predict metameric failure.
- **Linearised Bradford**: Lam's (1985) original formulation includes a non-linear blue exponent `p = [(B_w / Y_w) / (B_wr / Y_wr)]^0.0834`; ICC.1:2010 Annex E linearises the blue channel into a pure 3×3 matrix, used both on this site and in `colour-science`.
- **Unbounded sign in sharpened spaces**: negative matrix entries allow saturated short-wave stimuli to produce negative raw responses. In CIECAM02, Equation D.18's sign-preserving compression branch is invoked only if the converted HPE response remains negative (see [CAT02](/en/cat/cat02/)).
