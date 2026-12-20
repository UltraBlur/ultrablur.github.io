+++
title = "基本问题"
date = 2026-11-11T22:00:00+08:00
draft = false
type = "colour"
layout = "cat-prose"
catViz = true
sources = [
  { title = "CIE 15:2018 — Colorimetry, 4th edition（Annex D）", url = "https://cie.co.at/publications/colorimetry-4th-edition" },
  { title = "CIE 159:2004 — A colour appearance model for colour management systems: CIECAM02", url = "https://cie.co.at/publications/colour-appearance-model-colour-management-systems-ciecam02" },
  { title = "CIE 109-1994 — A method of predicting corresponding colours under different chromatic and illuminance adaptations" },
  { title = "Li, C., Luo, M. R., Rigg, B., & Hunt, R. W. G. (2002). CMC 2000 chromatic adaptation transform: CMCCAT2000. Color Research & Application, 27(1), 49–58.", url = "https://doi.org/10.1002/col.10005" },
  { title = "Brill, M. H., & Süsstrunk, S. (2008). Repairing gamut problems in CIECAM02: A progress report. Color Research & Application, 33(5), 424–426.", url = "https://doi.org/10.1002/col.20432" },
  { title = "Bianco, S., & Schettini, R. (2010). Two new von Kries based chromatic adaptation transforms found by numerical optimization. Color Research & Application, 35(3), 184–192.", url = "https://doi.org/10.1002/col.20573" },
  { title = "Zhai, Q., & Luo, M. R. (2018). Study of chromatic adaptation via neutral white matches on different viewing conditions. Optics Express, 26(6), 7724–7739.", url = "https://doi.org/10.1364/OE.26.007724" }
]
+++

两组色刺激在各自的观看条件下呈现相同色貌时互为**对应色**（corresponding colours）。色适应变换（CAT）在给定源白与参考白（目标白）时，将源白下的 `XYZ` 映射为目标白下的对应色三刺激值。

为将十条变换放在同一口径下横向比较，本站统一采用等亮度归一化（`Y_w = Y_wr = 100`）下的单步对角 von Kries 形式，仅替换 3×3 矩阵 `M`。各模型的原始定义未必只差一个矩阵：Lam (1985) 原始 Bradford 的蓝通道含非线性指数，CMCCAT2000 完整式另含双场亮度因子，CIECAM02 与 CAM16 在色适应后还接有非线性亮度压缩与色貌步骤。

## 单步统一形式

<div class="c-eq">
  <span class="c-eq-l">(R<sub>w</sub>, G<sub>w</sub>, B<sub>w</sub>)ᵀ = M · XYZ<sub>w</sub></span>
  <span class="c-eq-r">源白转入锥体响应空间</span>
  <span class="c-eq-l">(R<sub>wr</sub>, G<sub>wr</sub>, B<sub>wr</sub>)ᵀ = M · XYZ<sub>wr</sub></span>
  <span class="c-eq-r">参考白（目标白）转入同一空间</span>
  <span class="c-eq-l">D<sub>R</sub> = D · R<sub>wr</sub>/R<sub>w</sub> + 1 − D</span>
  <span class="c-eq-r">三通道增益系数（G、B 同理），D ∈ [0, 1] 为适应度</span>
  <span class="c-eq-l">(R, G, B)ᵀ = M · XYZ</span>
  <span class="c-eq-r">样品转入同一空间</span>
  <span class="c-eq-l">(R<sub>c</sub>, G<sub>c</sub>, B<sub>c</sub>)ᵀ = diag(D<sub>R</sub>, D<sub>G</sub>, D<sub>B</sub>) · (R, G, B)ᵀ</span>
  <span class="c-eq-r">逐通道缩放</span>
  <span class="c-eq-l">(X<sub>c</sub>, Y<sub>c</sub>, Z<sub>c</sub>)ᵀ = M⁻¹ · (R<sub>c</sub>, G<sub>c</sub>, B<sub>c</sub>)ᵀ</span>
  <span class="c-eq-r">逆变换回三刺激值</span>
</div>

下标 `w` 表示源白，`wr` 表示参考白（目标白），`c` 表示适应后的结果。标量 `D` 为适应度；`D_R, D_G, D_B` 为仅依赖两个白点与 `D` 的三通道缩放系数，同一画面内的全部刺激共用同一组系数。`D = 1`（完全适应）时 `D_R = R_wr / R_w`，源白精确映到目标白；`D = 0` 时三通道系数均为 `1`，退化为恒等变换。

## 有效锥体光谱灵敏度

将矩阵 `M` 作用于 CIE 1931 2° 光谱三刺激值 `M · [x̄(λ), ȳ(λ), z̄(λ)]ᵀ` 并按各通道峰值归一，即得到该变换隐含的三条有效光谱灵敏度曲线。光谱锐化（spectral sharpening）通过收窄波峰、减小通道重叠来改善对应色预测，同时往往在 450–510 nm 蓝绿区引入负瓣（即单色光在该通道算出负响应）。

{{< cat-cones >}}

CAT02 在 470 nm 附近的 `ρ` 负瓣最显著；Brill (2008) 仅修改第三行，因此 `ρ` 负瓣不变；Bianco PC (2010) 在优化目标中加入负响应惩罚项，将可见波段的负瓣压至接近零。

## 十条变换的数值对比

同一组样品（D65 下 `XYZ = 16.670 / 20.000 / 30.000`，对应 `xy = 0.25 / 0.30`）在 `D65 → D50`、`D = 1` 下经十条变换的结果：

{{< cat-compare >}}

`X_c` 的跨度主要来自两端的 `XYZ Scaling`（直接在 `XYZ` 上缩放）与 `Bianco PC 2010`；其余锥体变换的 `X_c` 差异在百分之一量级，`D_B` 均在 `0.75` 左右（D65 短波分量显著高于 D50，切到 D50 需折减约四分之一短波响应）。

## 白点约定

站内白点以四位小数 `xy` 定义并按 `Y = 100` 换算 `XYZ`（例如 D65 取 `0.3127, 0.3290`，D50 取 `0.3457, 0.3585`；五位精度写作 `0.31271, 0.32902` 与 `0.34567, 0.35850`）。各条目页的等效矩阵均按四位小数白点算出。

## 适应度 D

**CIECAM02 / CAM16**（CIE 159:2004；CIE 15:2018 式 D.1）：

```text
D = F · [1 − (1/3.6) · exp(−(L_A + 42) / 92)]
```

`L_A` 为适应场亮度（cd/m²），环绕因子 `F` 按三档环绕取值：`Average` 1.0、`Dim` 0.9、`Dark` 0.8，计算结果限幅于 `[0, 1]`。`D` 仅由观看条件决定，与白点色度无关。

**CMCCAT2000**（Li et al. 2002）同时依赖源场与目标场的适应亮度 `L_A1, L_A2`：

```text
D = F · [0.08 · log₁₀(0.5(L_A1 + L_A2)) + 0.76 − 0.45 · (L_A1 − L_A2) / (L_A1 + L_A2)]
```

结果限幅于 `[0, 1]`，并在缩放系数中引入白点亮度比因子 `a = D · Y_w / Y_wr`：

```text
D_R = a · R_wr / R_w + 1 − D
```

当两侧白点均归一到 `Y = 100` 时 `a = D`，退化为上文的单步统一形式。

**CIE 109-1994** 不使用单一标量 `D`，而是由测试与参考照度 `E_o1, E_o2`、背景亮度因子 `Y_o` 及各通道锥体响应分别计算指数型有效适应项。

## 单步法与两步法

当源与目标观看条件的适应度不同（`D_b ≠ D_d`），甚至两侧适应度相同但均小于 `1` 时，单步公式 `D_R = D · R_wr/R_w + 1 − D` 无法同时表达两侧状态，交换源白与目标白再算一次也不能回到原值。

Zhai & Luo (2018) 将过程拆为对称的两步：先按源适应度 `D_b` 将刺激从源白适应到基线照明体（通常取等能白 `E`），再按目标适应度 `D_d` 的逆过程从基线映到目标白。交换源与目标并同步互换 `(D_b, D_d)` 时往返严格可逆；`D_b = D_d = 0` 时退化为恒等，`D_b = D_d = 1` 时基线照明体消去，严格回到单步完全适应。

{{< cat-twostep >}}

右图以源白 `A` 本身为样品对比单步式（仅用 `D_b`，红色虚线）与经等能白 `E` 的两步式（蓝色实线）：当 `D_b` 与 `D_d` 拉开差距时，两者的 `u'v'` 落点明显分离。

## 适用边界

- **色貌模型内部的参考白与独立 CAT 不同**：在 CIECAM02 中，CAT02 先朝内部等能白基准（`X_wr = Y_wr = Z_wr = 100`）按 `D` 缩放，再经 `M_HPE · M_CAT02⁻¹` 转入 HPE 空间执行非线性亮度压缩（CIE 15:2018 式 D.6、D.7、D.18）；CAM16 则在 CAT16 同一空间内完成这两步。条目页给出的 `D65 → D50` 矩阵是将相应矩阵单独抽出做双白点纯色度适应的形式。
- **仅作用于三刺激值，不含光谱信息**：两个在 D65 下同色异谱匹配的样品换到窄带光源下可能失配，任何基于 `XYZ` 的 3×3 线性 CAT 都无法预测同色异谱失配。
- **本站 Bradford 为 ICC 线性化版本**：Lam (1985) 原式在蓝通道含幂指数 `p = [(B_w / Y_w) / (B_wr / Y_wr)]^0.0834`；ICC.1:2010 附录 E 将蓝通道线性化为纯 3×3 矩阵，本站与 `colour-science` 均采用线性化版本。
- **锐化矩阵不保证响应非负**：`M` 含负元素时，高饱和短波刺激可能在原始锐化空间算出负值。在 CIECAM02 中，只有转换到 HPE 空间后的响应仍为负时，才进入式 D.18 的保号非线性压缩分支（见 [CAT02](/cat/cat02/)）。
