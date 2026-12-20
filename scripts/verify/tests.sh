#!/usr/bin/env bash
# 公开测试入口：只跑依赖全部在公开仓库里的套件。
# 缺依赖的套件打印「跳过」而不是失败，这样公开分支在没有内部数据时也能绿；
# 发布边界检查（scripts/verify/public-boundary.sh）另跑。
set -euo pipefail
cd "$(dirname "$0")/../.."

skipped=0
run() {
  local name=$1; shift
  if [ ! -f "tests/$name.test.mjs" ]; then
    echo "– 跳过 ${name}：测试文件不在公开分支"
    skipped=$((skipped + 1))
    return 0
  fi
  local dep
  for dep in "$@"; do
    if [ ! -e "$dep" ]; then
      echo "– 跳过 ${name}：缺少公开依赖 ${dep}"
      skipped=$((skipped + 1))
      return 0
    fi
  done
  echo "== ${name}"
  node "tests/$name.test.mjs"
}

run colour-codec      data/curves.json assets/js/lib/colour-codec.js
run transfer-tool
run transfer-display assets/js/lib/display-levels.js assets/js/tool-transfer.js assets/js/lib/hlg-ootf.js
run hlg-ootf          assets/js/lib/hlg-ootf.js assets/js/lib/colour-codec.js layouts/partials/colour-figure.html assets/js/colour.js assets/js/tool-transfer.js content/colour/hlg/index.md
run tool-state        assets/js/lib/tool-state.js
run custom-gamut      assets/js/lib/custom-gamut.js assets/js/lib/geom2d.js assets/js/colour-volume-geom.js
run chart2d           assets/js/chart2d.js assets/js/colour-locus.js assets/js/colour-models.js data/colourspaces.yaml
run gamut-history     data/colourspaces.yaml
run cat               assets/js/lib/cat.js
node scripts/data/gen-oetf-curves.mjs --check
run transfer-analytic data/curves.json assets/js/lib/colour-codec.js assets/js/lib/transfer-analytic.js
run cmf-math        data/cmf.json data/displaySpds.json assets/js/lib/cmf-math.js
run cmf-datasets    data/cmf.json data/displaySpds.json data/cmfDatasets.json assets/js/lib/cmf-math.js assets/js/lib/cmf-dataset-index.js static/cmf/datasets/ciepo06-age-fov.json
run transform-codegen assets/js/lib/transform-codegen.js assets/js/lib/transfer-analytic.js assets/js/lib/cat.js
run pointer-gamut     data/pointerGamut.json assets/js/lib/geom2d.js
run compare-uv        data/pointerGamut.json assets/js/colour-models.js assets/js/lib/geom2d.js
run colour-appearance assets/js/colour-models.js
run models-munsell data/munsellRenotation.json assets/js/lib/munsell.js
run model-walk-example assets/js/models-viz.js assets/js/colour-models.js
run models-viz-data  assets/js/models-viz.js data/munsellRenotation.json
run models-expansion assets/js/colour-models.js
run aces-jmh          assets/js/lib/aces-jmh.js
run colour-polar      assets/js/colour-polar.js assets/js/lib/aces-jmh.js
run colour-wheel      assets/js/colour-wheel-geom.js assets/js/colour-polar.js assets/js/lib/aces-jmh.js
run inspector-space   assets/js/lib/colour-codec.js assets/js/colour-polar.js assets/js/colour-wheel-geom.js assets/js/lib/aces-jmh.js data/curves.json content/colour/primaries-srgb-rec709/index.md
run aces13            assets/js/lib/aces13.js data/aces13.json tests/fixtures/aces13-cases.json
run arri-reveal       assets/js/lib/arri-reveal.js data/arri-reveal.json
run eotf-options      layouts/partials/colour-figure.html assets/js/colour.js content/colour/tf-power/index.md
run overlay-data
run volume-coords
run volume-geometry   assets/js/colour-volume-geom.js assets/js/colour-models.js assets/js/lib/aces-jmh.js data/pointerGamut.json
run volume-multi      assets/js/colour-volume-geom.js assets/js/colour-models.js assets/js/lib/aces-jmh.js
run volume-ui         assets/js/colour-volume.js assets/js/colour-volume-geom.js assets/js/colour-models.js assets/js/lib/aces-jmh.js assets/js/lib/tool-state.js
run local-exclude
node tests/perf-build.test.mjs
run fusion-single-node data/davinci-fusion-single-node.json static/data/davinci-fusion-single-node.json
run fusion-model assets/js/lib/fusion-single.js data/davinci-fusion-single-node.json
run fusion-coverage assets/js/lib/fusion-single.js data/davinci-fusion-single-node.json
run fusion-shards   assets/js/lib/fusion-shards.js assets/js/lib/fusion-single.js data/davinci-fusion-single-node.json static/data/fusion/manifest.json
# 加载与分片完整性仅依赖公开资源，缺文件应直接失败。
node scripts/data/gen-fusion-shards.mjs --check
echo "== fusion-loader"
node tests/fusion-loader.test.mjs

echo "== sync"
node scripts/verify/sync_check.mjs

if [ "$skipped" -gt 0 ]; then
  echo "（${skipped} 个套件因缺少公开依赖被跳过）"
fi
