# AGENTS.md

本文件是给在本仓库工作的 agent 的通用说明：项目结构、页面/组件的工作流、必须遵守的纪律。更细的维护者流程见仓库内维护文档（不在公开构建里）。

## 1. 这个仓库是什么

Hugo 静态站：色彩科学资料（`/colour/`）+ 浏览器内交互工具（`/tools/`）。没有后端，构建产物直接部署。

- 语言：中文为主，英文镜像（`content/en/`、`/en/` 路由）
- 交互：纯前端 JS（Canvas / SVG / WebGL），不引第三方 JS
- 数据：`data/*.yaml|json` 是页面、导航、索引的共同来源

## 2. 目录地图

| 路径 | 内容 |
|---|---|
| `content/colour/<slug>/index.md` | 单个色彩空间的资料页（front matter 含原色、白点、矩阵、曲线） |
| `content/en/colour/...` | 英文镜像 |
| `content/tools/...` | 工具页入口 |
| `layouts/colour/*.html` | 每类页面的模板 |
| `layouts/partials/` | 导航、页面头等共享片段 |
| `assets/js/` | 工具逻辑；`colour-models.js` 是坐标/矩阵的单一实现 |
| `assets/css/` | 样式 |
| `data/` | 导航清单、曲线、色彩数据集 |
| `scripts/` | 数据生成与校验脚本 |
| `tests/*.test.mjs` | Node 断言测试 |
| `themes/sam/` | 站点外观 |

## 3. 常用命令

```bash
npm test                          # 公开测试
node tests/<name>.test.mjs        # 单个测试
hugo server --port 1313           # 本地预览（端口 1300–1499 自选）
hugo --gc --minify                # 生产构建
bash scripts/verify/public-boundary.sh   # 构建后边界检查
bash scripts/verify/preflight.sh         # push 前完整预检（在 release worktree 里跑）
```

## 4. 通用工作流（所有页面与组件）

1. **先定口径**：公式、数据来源、单位、参考白、观察者、归一化方式。写清“1.0 代表什么”。
2. **脚本复算**：用 Python/Node 把关键数值算一遍，与官方数据或实测对照。
3. **写测试**：把结论固化成断言，再动页面。测试是回归防线。
4. **写页面**：文字、图表、交互。数据只从 `data/` 与共享模块取，不重复硬编码。
5. **浏览器验证**：读 DOM 数值 + 截图对比（截图后必须自己看，不只看代码）。
6. **独立复核**：换一个角度重算（换输入、换官方来源、反解验证），把发现的问题修掉。
7. **提交前**：测试、构建、边界检查全过。

## 5. 可视化组件的规律

### 5.1 三维色体积（Canvas/WebGL）

- 几何与渲染分离：几何函数放独立模块，写成纯函数、可单测；渲染与交互放页面脚本。
- 数据只读：色体点集来自 `data/`，不在代码里写死。
- 坐标统一走 `colour-models.js`；新增坐标系要同时补轴名与测试。
- 每次改动：截图前后对比 + 几何/坐标测试双确认。
- 投影/俯视/正交等视图切换，先改几何映射，再改 UI。

### 5.2 二维曲线与图表（SVG）

- 曲线计算与绘制分离；比例尺、采样、绘制各一层。
- **多个控件联动时收敛到一个状态函数**（例如一个 `applyPreset()` 同时更新下拉、表格、曲线、读数），不要让每个控件各写一套。
- 数值标签与公式同源；改公式时，页面上所有引用点、测试、文档一起改。
- 同一公式跨页面复用时抽成共享模块，避免两页漂移。

### 5.3 测试图 / 像素级可视化

- 渲染要可截图、可逐步切换；每一步的数值与公式一一对应。
- 用前后对比图验证效果，而不是只看代码推理。
- 步骤切换、预设联动要做成同一状态机。

### 5.4 检索 / 索引页

- 流程：抓取/整理数据 → 建索引 → 前端检索 → 用覆盖率指标验收（失败数、关键词覆盖、空分类数）。
- 每次更新记录前后指标，用数字证明没有退化。
- 本地先起服务验证，再谈发布。

## 6. 数据与数值纪律

- **单一数据源**：页面、导航、索引都读 `data/`；改一处，处处同步。
- **精度统一**：对照表与逐步演算用同样的小数位。
- **术语保留原文**：clamp / shoulder / toe / hull 等不强行翻译成中文。
- **中英同步**：英文页的数值从中文页取，不另存一份。
- **数据分类要正确**：Scene Referred / Display Referred 会影响工具是否收录该空间。

## 7. 测试与验证

- 新公式、新几何、新数据集，必须配断言。
- 复核是独立步骤：历史上多次“再检查一遍”都能查出实质错误（取值口径、样本数量、官方预设不符）。
- 构建后跑 `public-boundary.sh`；测试或边界失败时先修，不要带着失败发布。

## 8. 提交与协作

- **不要自行 push**；发布由维护者执行。
- **按文件提交**，不要 `git add -A` / `git commit -a`。
- 提交信息保持中性，不要描述未公开的内容。
- 多个会话并行时：不切分支、不 rebase、不 `git clean -fdx`；`hugo server` 各用各的端口。
- 改共享文件（`colour.css`、导航、工具索引）前，先在会话里声明。

## 9. 完成定义

- 测试通过、构建通过、边界检查通过；
- 页面上的每个数字都有出处或断言；
- 中英页面同步；
- 未完成的页面/板块不要接进导航或索引。

## 10. 不要做

- 不提交构建产物、缓存、临时目录；
- 不引入第三方 JS；
- 不擅自改发布流程或密钥；
- 不把未公开内容写进公开提交信息或公开文档。

## 11. 同步规则（同一事实只维护一份）

同一数字、名称或统计一旦出现在两个以上地方，就是「同步点」。硬性规则：

1. **能由数据算出的，页面必须从数据取**，不要另写一份：
   - 色域条目/分类 → `data/colourspaces.yaml`（模板用 `partial "tool-spaces.html"` 计算）
   - SMPTE 文档数、版本数、快照日期 → `static/smpte/data/meta.json`（模板用 `os.ReadFile` 读取）
2. **确实要写死在文案里的数字**（选项数、手写统计），必须在 `scripts/verify/sync_check.mjs` 里加一条断言；不登记就不允许合并。
3. **改完必须跑**：

   ```bash
   bash scripts/verify/preflight.sh --base main
   # 等价于：npm test → hugo 构建 → public-boundary → verify:built → 发布规则干跑
   ```

   CI 在构建后、部署前跑同一检查；任何一项不通过都不部署。
   发布规则干跑需要 `UB_PREFLIGHT_POLICY` 指向策略文件；未设置时自动跳过（公开仓库不含策略文件）。

4. **新增工具/页面的顺序**：先建页面并登记数据 → 再改导航/索引 → 最后加描述；描述里的数字如果是写死的，回第 2 条登记断言。

### 同步点清单

| 事实 | 唯一来源 | 关联位置 | 兜底检查 |
|---|---|---|---|
| 色域条目、分类 | `data/colourspaces.yaml` | 页面、侧栏、`/colour/` 索引、比对工具 | 数据 ↔ 页面集合、中英页数 |
| 色域计数 | 模板实时计算 | `/tools/` 描述、比对页数据 | 构建产物描述 vs 数据 |
| SMPTE 文档/版本/快照 | `static/smpte/data/meta.json` | SMPTE 页统计、`/tools/` 描述 | 源码/产物 vs meta、Pagefind 页数 |
| 坐标/平面/纵轴数 | 各自模板的 option 列表 | `/tools/` 描述 | 选项数 vs 描述 |
| Pointer / Munsell 点数 | `data/pointerGamut.json`、`data/munsellRenotation.json` | 色体积、`/tools/` 描述 | 数据 vs 描述 |
| 中英页面 | `content/colour/<slug>` + 英文页 `ref` | 语言切换 | ref 指向存在页面 |
| 内链与锚点 | 页面自身 | 全站 | 构建产物零坏链/坏锚点 |

## 12. 术语规范

全站界面文案、图表标签与文档统一遵守下表；新增或修改页面与工具时同步核对，不得混用禁用旧写法：

| 概念 | 标准写法（中 / 英） | 禁用旧写法 |
|---|---|---|
| Tone Mapping | `Tone Mapping` / `Tone Mapping`（一律保留英文原文） | `色调映射`、`影调映射` |
| 纯幂传递函数 | `纯幂函数 γ` / `Pure power γ` | `纯伽马`、`纯幂函数 Gamma`、缺 Pure 的 `Gamma 2.2` |
| 码值 | `码值` / `Code value`（`Code`） | `编码值`，不与「编码」混用 |
| 环绕条件（Surround） | `环绕` / `Surround`；三档保留英文原文 **`Average` / `Dim` / `Dark`** | 翻译为「平均 / 昏暗 / 暗室 / 黑暗」 |
| 三维色体积与网格 | `色体积` / `Gamut volume`；表面网格：`表面网格` / `Surface mesh` | `色体`、`笼架` |
| Pointer 576 点 | `Pointer 边界格点` / `Pointer boundary points`；`原表 L* 环` / `tabulated L* rings` | `Pointer 实测点`、`实测环` |
| 原色 / 基色 | 三原色 RGB 用 `原色`，>3 通道用 `基色`（同一面板不混用） | — |
| 参考白亮度 $L_w$ | `参考白亮度` 或 `峰值白 L_w` / `Peak white` / `White level` | `满量程白` |
| 锥体响应 | `锥体响应` / `Cone responses` | `锥响应` |
| CIE 光谱三刺激值 | `光谱三刺激值` / `Colour-matching functions` | `配色函数` |
| 色适应度 $D$ | `适应度 D` / `Degree of adaptation D` | `色适应程度 D` |
| 十六进制 | `HEX` / `HEX` | `十六进制`、`Hex` |
| 自定义色域 | `自定义色域`（2D）/ `自定义多基色`（3D） / `Custom gamut` / `Custom multi-primary` | `自定义 Gamut` |
| 交集与覆盖率 | `交集` / `Pointer 覆盖率` / `Overlap` / `Pointer coverage` | `交叠`、`覆盖 Pointer` |
| 超白 | `超过白点`（或 `超白`） / `Above white` | `高于白位` |
| 限幅与贴合 | `Clamped` 用 `已 clamp` 或 `已限幅`；`Fit` 用 `贴合` | 把 `Clamped` 译成 `已贴合` |
| SMPTE 官方称谓 | 统一用 `官方`（`官方快照 / 官方条目 / 官方有新版`） | 混用 `官网` |
| 英文拼写 | 统一英式拼写（`Colour`、`Normalise`、`Normalised`、`Quantised`、`Optimised`） | 美式拼写（`Color`、`Normalize` 等） |
