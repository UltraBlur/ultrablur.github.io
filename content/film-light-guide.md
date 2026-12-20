+++
title = 'Film Light 使用说明书 / User Guide'
date = 2026-07-26T21:00:00+08:00
draft = false
showDate = false
+++

Film Light 可以帮您测量曝光，预览 LUT 效果，并将照片和拍摄参数按项目、胶卷整理。

*Use Film Light to meter exposure, preview a LUT and organise photos and shooting settings by project and film roll.*

## 第一次测光 / Your first reading {#description}

1. 允许应用使用相机。按胶片的感光度设置 ISO，使用减光镜时选好 ND 档位。
2. 查看当前测光模式。使用 Apple Log 点测光时，轻点要测量的区域。取样框会跟随您选择的位置。使用 HLG 时，应用自动采用全局测光，不显示点测光框。
3. 读取光圈与快门组合。需要保留当前读数再重新构图时，请参阅[曝光锁定](#ae-lock)。

*Allow camera access, set the film speed and select the ND filter you are using. In Apple Log spot mode, tap the area you want to meter. HLG uses global metering without a spot marker. Read the aperture and shutter speed. To keep a reading while you reframe, see [Exposure lock](#ae-lock).*

**相册中的 EV 点表**用于回看不同区域相对中灰的曝光差。设备须原生支持 Apple Log，照片也须有可用于测量的源文件。设备不支持时，已有记录仍可查看，不能新增或拖动测量点。

*The album EV tool compares areas of a saved image with middle grey. It requires native Apple Log capture support and a compatible source image. On unsupported devices, existing points remain visible but cannot be added or moved.*

如需帮助，请联系 [gaohuyuchen@foxmail.com](mailto:gaohuyuchen@foxmail.com)。[隐私政策 / Privacy policy](/film-light-privacy/)

---

## 目录 / Contents

- [第一次测光 / Your first reading](#description)
- [测光系统 / Metering](#metering)
- [曝光参数：ISO・EV・ND / Exposure Controls](#exposure)
- [两种界面风格 / Interface Styles](#style)
- [拍摄方式 / Shutter Controls](#shutter)
- [曝光锁定 AE-L / Exposure Lock](#ae-lock)
- [LUT 滤镜预览 / LUT Preview](#lut)
- [胶卷日志 Logbook / Film Roll Logbook](#logbook)
- [相册 Album](#album)
- [拍摄地点 / Capture location](#weather)
- [系统权限 / Permissions](#permissions)
- [常见问题 / FAQ](#faq)

---

## 测光系统 / Metering {#metering}

可用的测光方式取决于拍摄格式。请在顶部控制栏查看当前模式。

- **点测光 (Spot)** — 取样范围较小，用于精确测量画面中某一小块区域的曝光值。点击预览画面即可设置测光点，测光点会常驻显示，直到您点击新的位置。
- **局部测光 (Partial)** — 取样范围适中，兼顾主体与周边环境。
- **平均测光 (Average)** — 对整个画面取样，给出整体曝光参考。
- **智能测光 (Smart)** — 在 HLG（BT.2020）色彩空间下自动启用的全局测光模式，直接读取硬件曝光参数，不显示取样框。

*Available modes depend on the capture format. Check the top control bar for the current mode.*

- ***Spot*** *— a small sample area for precise metering of one part of the frame. Tap the preview to set the metering point; the marker stays on screen until you tap a new location.*
- ***Partial*** *— a medium sample area balancing subject and surroundings.*
- ***Average*** *— samples the entire frame for an overall exposure reference.*
- ***Smart*** *— an automatic global mode used in HLG (BT.2020) colour space, reading exposure directly from hardware without a sample overlay.*

> 提示：在 HLG 全局模式下，点测光不可用，画面上的测光点会自动清除。
>
> *Note: Spot metering is unavailable while in HLG global mode; any existing spot point is cleared automatically.*

---

## 曝光参数：ISO・EV・ND / Exposure Controls {#exposure}

- **ISO**：12–12800，按 1/3 档步进调节。
- **曝光补偿 (EV)**：-3.0 EV 至 +3.0 EV，按 1/3 档步进调节。
- **ND 滤镜**：可选「清晰」（无减光）或 ND0.3 至 ND2.4 的 8 档减光量，用于模拟中灰密度镜的减光效果。

以上三项均可通过顶部胶囊按钮或底部快捷键（可自定义左右两个快捷位）打开对应的调节面板。

*All three parameters below can be opened via the top capsule buttons, or via the two customizable quick-access slots at the bottom of the screen.*

- ***ISO***: *12–12800, adjustable in 1/3-stop increments.*
- ***Exposure Compensation (EV)***: *-3.0 to +3.0 EV, in 1/3-stop increments.*
- ***ND Filter***: *Clear plus 8 steps from ND0.3 to ND2.4, simulating neutral-density filtration.*

---

## 两种界面风格 / Interface Styles {#style}

您可以在设置中切换两种测光界面风格：

- **线性样式 (Linear)**：所有参数以水平滑块形式呈现，适合习惯触屏滑动操作的用户。
- **仪表盘样式 (Dial)**：以模拟旋钮的形式呈现参数，通过旋转手势调节，更接近实体测光表的操作体验。

*You can switch between two metering interface styles in Settings:*

- ***Linear***: *all parameters shown as horizontal sliders, suited to touch-drag interaction.*
- ***Dial***: *parameters shown as a simulated rotary dial, adjusted by rotation gestures — closer to the feel of a physical light meter.*

> 注意：两种界面风格下锁定曝光的方式不同——线性样式用独立的 AE-L 按钮，仪表盘样式用拨盘上的 "M" 手动模式。切换界面风格时，线性样式下的锁定会自动解除。详见下方「曝光锁定」章节。
>
> *Note: The two interface styles lock exposure differently — Linear style uses a dedicated AE-L button, Dial style uses the "M" manual mode on the dial. Switching interface style releases a Linear-style lock automatically. See the Exposure Lock section below.*

---

## 拍摄方式 / Shutter Controls {#shutter}

可按设备支持情况选择以下快门操作。

1. 点击屏幕上的快门按钮
2. 使用 iPhone 侧键（Camera Control / Action Button，仅支持机型）
3. 按下并释放任意音量键

按下快门时会有触感反馈。若出现忙碌提示，请等上一张照片保存完毕后再拍摄。

*Choose a shutter control supported by your device.*

1. *Tap the on-screen shutter button*
2. *Use the iPhone side control (Camera Control / Action Button, on supported models)*
3. *Press and release either volume button*

*If you feel the busy vibration, wait for the previous photo to finish saving before taking another.*

---

## 曝光锁定 AE-L / Exposure Lock {#ae-lock}

两种界面风格下锁定曝光的操作方式不同，但效果一致：曝光目标被固定，画面构图变化时不会跟随调整。

**线性样式**：底部快门区旁有一个独立的 AE-L 按钮，点击即可锁定当前测光值，再次点击解锁。锁定状态下按钮以红底 "HOLD" 文字高亮显示。锁定与曝光补偿（EV）是两个独立维度——锁定只固定"基础测光值"，您仍可以在锁定状态下继续调整 EV 补偿。

**仪表盘样式**：点击右侧快门拨盘中心的 "M" 图标，即可进入手动曝光模式：当前曝光值被设为目标并锁定，此后转动光圈或快门拨盘会直接调整曝光，不再由测光自动跟随场景变化。再次点击 "M" 退出，恢复自动测光。

> 注意：仪表盘样式的 "M" 手动模式与线性样式的 AE-L 是两套独立机制，锁定状态不会在两种界面之间共享——从线性样式切换到仪表盘样式时，线性样式下的锁定会自动解除。

*Locking exposure works differently depending on interface style, but the effect is the same: the exposure target is fixed and won't drift as framing changes.*

***Linear style**: a dedicated AE-L button sits beside the shutter area — tap to lock the current metering value, tap again to release. While locked, the button highlights with a red "HOLD" label. Lock and EV compensation are independent: locking only freezes the base metering reading, and you can still adjust EV compensation while locked.*

***Dial style**: tap the "M" icon at the centre of the shutter-speed dial to enter manual exposure mode — the current exposure reading becomes a fixed target, and rotating either the aperture or shutter dial adjusts exposure directly instead of following the scene automatically. Tap "M" again to exit and return to automatic metering.*

*Note: Dial style's "M" manual mode and Linear style's AE-L are two independent mechanisms, and the locked state is not shared between the two interface styles — switching from Linear to Dial style automatically releases a Linear-style lock.*

---

## LUT 滤镜预览 / LUT Preview {#lut}

LUT（查找表）可以模拟不同胶片和调色风格。切换 LUT 会改变预览和导出图像的外观，保存在应用内的原始影像保持不变。

内置预设：

- **PORTRA 400**（默认启用）
- **VELVIA 100**
- **STD 709**
- **EL ZONE**
- **B&W HC**
- **B&W Neg**

您可以在顶部控制栏的 LUT 胶囊按钮中开启或关闭 LUT 预览，并在弹出的横向选择条中切换预设。

**导入自定义 LUT**：支持标准 `.cube` 格式文件。在 LUT 面板中选择导入，系统会将文件复制到应用内部存储；如果文件名重复，会自动添加序号加以区分。导入的 LUT 可以删除，内置预设不可删除。

*A look-up table (LUT) changes the appearance of the preview and the rendered export. The original image in the app stays unchanged.*

*Built-in presets: **PORTRA 400** (enabled by default), **VELVIA 100**, **STD 709**, **EL ZONE**, **B&W HC**, and **B&W Neg**.*

*Toggle LUT preview on/off from the LUT capsule in the top control bar, and switch presets from the horizontal picker that appears.*

***Importing custom LUTs**: standard `.cube` files are supported. Import from the LUT panel — files are copied into the app's private storage, and duplicate filenames are automatically suffixed. Imported LUTs can be deleted; built-in presets cannot.*

---

## 胶卷日志 Logbook / Film Roll Logbook {#logbook}

Logbook 模拟了实体胶卷的拍摄记录习惯，帮助您追踪每一卷胶片对应的拍摄参数。

新建一卷时可以填写：

- 胶卷名称
- 胶片型号（如 Tri-X 400）
- 原厂 ISO / 定级 ISO
- 画幅规格（如 135、120）
- 相机型号、镜头型号
- 帧容量（例如 36 张或 120 张；容量非必填）

设置了帧容量后，接近或达到容量上限时会有提示。每次拍摄会自动记录为该卷的下一帧，帧号自动递增，无需手动操作。

在相册的详情页中，您可以为每一帧补充备注、评分（1–5 星）以及自定义标签。

*Logbook mirrors the habit of keeping a physical film log, tracking the shooting parameters for each roll.*

*When starting a new roll, you can record: roll name, film stock (e.g. Tri-X 400), box speed / rated ISO, format (e.g. 135, 120), camera and lens, and an optional frame capacity (e.g. 36 or 120 exposures).*

*If a capacity is set, you'll see a warning as you approach or reach the limit. Each shot is automatically logged as the next frame on the active roll, with frame numbers incrementing automatically.*

*From a photo's detail view in the Album, you can add notes, a 1–5 star rating, and custom tags to each frame.*

---

## 相册 Album {#album}

**查看拍摄参数**　照片和参数一起保存在应用内。打开照片详情可查看拍摄时间、光圈、快门、ISO、ND 档位、色彩空间、LUT 和已记录的拍摄地点。

**检查相对曝光**　在支持 EV 点表的照片上轻点取样。正值表示该处比中灰亮，负值表示比中灰暗。读数以档为单位。相对曝光差不能单独确定场景的绝对 EV100。

**导出到系统相册**　选中照片后导出。导出副本会应用当前 LUT，原始影像仍保存在 Film Light 内。

**删除与恢复**　删除后可立即选择“撤销”。提示消失后，打开应用相册的“回收站”，找到照片并选择“恢复”。照片保留 {{< retention-days >}} 天。到期清除、提前永久删除或清空回收站后，无法再从应用内恢复。

*Open photo details to see capture time, aperture, shutter speed, ISO, ND setting, colour space, LUT and any recorded location.*

*On a compatible photo, tap to compare a point with middle grey. Positive values are brighter and negative values darker, in stops. Relative readings alone cannot establish absolute scene EV100.*

*Exporting to Photos renders a copy with the selected LUT. Film Light retains the original.*

*Tap Undo immediately after deleting a photo, or open Trash in the album and choose Restore within {{< retention-days >}} days. Once a photo expires and is purged, or you permanently delete it or empty Trash, the app cannot restore it.*

---

## 拍摄地点 / Capture location {#weather}

允许定位后，应用会在能取得位置时把拍摄地点存入照片详情。您可以关闭定位，继续测光和拍摄。当前版本已移除天气记录功能。

*With location access, Film Light saves the capture location in the photo details when available. You can still meter and shoot without location access. Weather logging has been removed.*

---

## 系统权限 / Permissions {#permissions}

| 权限 / Permission | 关闭后会怎样 / If access is denied |
|---|---|
| 相机 Camera | 无法实时取景、测光或拍摄。 / Live preview, metering and capture are unavailable. |
| 照片 Photos | 无法向系统照片库添加副本。已保存在应用内的照片不受影响。 / You cannot add copies to Photos. Images in the app are unaffected. |
| 定位 Location | 新照片不记录拍摄地点。 / New captures have no location record. |

---

## 常见问题 / FAQ {#faq}

**删除的照片能找回吗？**

请打开[相册中的回收站](#album)，查看照片是否仍可恢复。

**LUT 会不会影响我拍出来的照片？**

应用内的原始影像不变。导出到系统相册的副本会应用所选 LUT。

**仪表盘样式下怎么锁定曝光？**

点击快门拨盘中心的 "M" 图标进入手动曝光模式，此时转动拨盘即可直接调整曝光，不再自动跟随场景。这与线性样式的 AE-L 按钮是两套独立机制，从线性样式切换过来的锁定不会保留。

**不授权定位权限会怎样？**

应用仍可正常测光和拍摄，只是不会记录拍摄地点。

**支持哪种格式的自定义 LUT？**

支持标准 `.cube` 格式文件。

---

*Can I recover a deleted photo?*

*Open [Trash in the album](#album) to see whether the photo can still be restored.*

*Does the LUT affect the photo I actually capture?*

*The original stays unchanged. A copy exported to Photos includes the selected LUT.*

*How do I lock exposure in Dial style?*

*Tap the "M" icon at the centre of the shutter dial to enter manual exposure mode — rotating the dials then adjusts exposure directly instead of following the scene. This is a separate mechanism from Linear style's AE-L button, and a lock carried over from Linear style is not preserved.*

*What happens if I don't grant location access?*

*Metering and capture work normally — the app just won't log the shooting location.*

*What custom LUT format is supported?*

*Standard `.cube` files.*
