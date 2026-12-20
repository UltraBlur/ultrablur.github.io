+++
title = "HLG"
type = "colour"
variant = "en"
ref = "hlg"
date = 2026-11-06T10:00:00+08:00
draft = false
sources = [
  { title = "ITU-R BT.2100-3: Parameter values for HDR television (HLG, PQ) (PDF)", url = "https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.2100-3-202502-I!!PDF-E.pdf" },
  { title = "ITU-R BT.2408-8: Operational practices in HDR television production (PDF)", url = "https://www.itu.int/dms_pub/itu-r/opb/rep/R-REP-BT.2408-8-2024-PDF-E.pdf" }
]
intro = "Hybrid Log-Gamma transfer function defined in ITU-R BT.2100: a display-independent OETF on the encoding side, paired with a peak-white-dependent Reference EOTF (black-level offset + inverse OETF + OOTF) on the display side."
+++

For a neutral signal, set R′ = G′ = B′ = 0.75. With peak white 1000 cd/m², black 0 cd/m² and system gamma 1.2, the inverse OETF gives Y_S ≈ 0.2650. Display luminance is 1000 × 0.2650^1.2 ≈ 203 cd/m². Other peak whites change the result. For a coloured sample, first calculate Y_S from all three channels.

## Scene encoding (OETF)

Let `E` be a single-channel scene-linear light component (`R_S, G_S, B_S`) normalised to `[0, 1]`, and `E′` the resulting non-linear signal (`R′, G′, B′`) in `[0, 1]`:

```text
E′ = OETF[E] = √(3 · E)                    0 ≤ E ≤ 1/12
             = a · ln(12 · E − b) + c      1/12 < E ≤ 1

a = 0.17883277
b = 1 − 4a = 0.28466892
c = 0.5 − a · ln(4a) = 0.55991073
```

The lower branch is a square-root curve (the factor `3` places the breakpoint `E = 1/12` at mid-signal `E′ = 0.5`) and the upper branch is logarithmic. Given slope constant `a`, `b = 1 − 4a` equates both first derivatives to `3` at `E = 1/12` (smooth slope join), while `c = 0.5 − a · ln(4a)` joins the values at `E′ = 0.5` and sets `OETF[1] = 1`.

## Display decoding (Reference EOTF)

Given display peak white `L_w` (cd/m², written `L_W` in BT.2100) and black level `L_B` (cd/m²), the display converts `(R′, G′, B′)` to display-linear luminance `(R_D, G_D, B_D)` in cd/m² in three steps:

```text
1. Black-level offset (per channel E′ ∈ {R′, G′, B′}):
   β     = √(3 · (L_B / L_w)^(1 / γ))
   E′eff = max(0, (1 − β) · E′ + β)

2. Inverse OETF (per channel, recovering scene-linear E_S ∈ {R_S, G_S, B_S}):
   E_S = OETF⁻¹[E′eff] = E′eff² / 3                        0 ≤ E′eff ≤ 0.5
                       = (exp((E′eff − c) / a) + b) / 12   0.5 < E′eff ≤ 1

3. OOTF (applying system gamma γ via relative scene luminance Y_S, outputting F_D ∈ {R_D, G_D, B_D}):
   Y_S = 0.2627 · R_S + 0.6780 · G_S + 0.0593 · B_S
   F_D = L_w · Y_S^(γ − 1) · E_S
```

- **Luminance weights `0.2627, 0.6780, 0.0593`**: D65 luminance (Y) coefficients of the BT.2020 / BT.2100 primaries. Raising only the shared luminance `Y_S` to `γ − 1` preserves the `R_S : G_S : B_S` channel ratios.
- **Neutral-axis curve plotted above**: when `R′ = G′ = B′ = E′`, `R_S = G_S = B_S = Y_S` and the OOTF reduces to `L = L_w · Y_S^γ`. Under reference conditions (`L_w = 1000 cd/m²`, `L_B = 0`, `γ = 1.2`), `E′ = 0.75` gives `Y_S ≈ 0.2650` and `L ≈ 203 cd/m²` (the BT.2408 HDR diffuse reference white). Enabling peak-white comparison fixes `L_B = 0` across all curves.

## System gamma γ and black-level factor β

```text
γ = 1.2 + 0.42 · log₁₀(L_w / 1000)      400 ≤ L_w ≤ 2000 cd/m² (Table 5 Note 5f)
γ = 1.2 × 1.111^log₂(L_w / 1000)        L_w < 400 or L_w > 2000 cd/m² (Note 5f extended form)
```

- **`1.2`, `0.42` and `1.111`**: `1.2` is the baseline system gamma on the reference monitor (`L_w = 1000 cd/m²`, reference surround `L_amb = 5 cd/m²`); increasing `γ` with `L_w` at slope `0.42` (or `×1.111` per doubling outside 400–2000 cd/m²) compensates perceived contrast changes at higher display luminance. Table 5 Note 5g multiplies `γ` by `0.98^log₂(L_amb / 5)` for non-reference surrounds; this page uses the `5 cd/m²` reference, where that factor is `1`.
- **`3` in `β` and the `0.5` (`(1/12)^γ`) cap**: at black (`E′ = 0`), `E′eff = β`. Provided `β ≤ 0.5`, the inverse OETF takes its quadratic branch `Y_S = β² / 3`; setting `L = L_w · (β² / 3)^γ = L_B` yields `β = √(3 · (L_B / L_w)^(1 / γ))`, while at white (`E′ = 1`) `E′eff = 1` keeps peak white at `L_w`. For `β > 0.5`, `E′ = 0` crosses into the exponential branch and the `β² / 3` identity no longer holds, so this tool caps `β ≤ 0.5`, equivalent to `L_B / L_w ≤ (0.5² / 3)^γ = (1/12)^γ`.
