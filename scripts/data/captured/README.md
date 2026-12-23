# 实测光谱源文件

这里放 `data/displaySpds.json` 里四组自测显示基材的原始 1 nm 光谱，
只为了让 `scripts/gen-cmf-data.py` 在仓库内就能重跑，不依赖外部挂载盘。

| 目录 | 设备 | 采集时间 | 原始位置 |
|---|---|---|---|
| `hx3110/` | Sony BVM-HX3110（双层 LCD 参考监视器） | 2026-10-09 | `/Volumes/Colour/01_CapturedData/261009_HX3110_SPD/`（`Rec.2020-D65-Gamma26` 的 R / G / B 三通道） |
| `cinity/` | CINITY X LED（直显影院 LED 屏） | 2026-08-28 | `/Volumes/Colour/01_CapturedData/260828_CINITY-X-DFD/NativeRGB/`（两轮 Native RGB + 一盏白；生成脚本取两轮均值并用白校验加性，约 0.21%） |
| `pg32ucdm/` | ASUS PG32UCDM（QD-OLED 显示器） | 2026-12-24 | `261223_Test/`（JETI specbos 2501 实测原生 R / G / B + 白；白加性误差约 1.14%） |
| `cp4455/` | Christie CP4455-RGB（RGB 激光电影放映机） | 2026-12-24 | `261223_Test/`（JETI specbos 2501 实测 `CP4455-F-108nit` 原生 R / G / B + 白；白加性误差约 0.08%） |

文件格式：`波长(nm), 值`，380–780 nm、1 nm 步进、401 行，仪器原始相对幅度。

生成脚本不会直接使用这些数值的量级：每个通道先按峰值归一化，再整体缩放，
使等驱动 (1,1,1) 在 CIE 1931 2° 下正好给出 D65 白点（Y = 1）。因此这里保留
原始幅度不影响页面口径，只影响可复算性。

> 这两组光谱是本站作者自测数据，随站点一起公开。若要换成新测量，
> 覆盖对应目录后重跑 `scripts/gen-cmf-data.py` 即可；页面与测试都从
> `data/displaySpds.json` 取数，不需要改代码。
