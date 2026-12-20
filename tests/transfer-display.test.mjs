/* Runs the tool's control handlers and SVG rendering without browser dependencies. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = (name) => fs.readFileSync(new URL('../assets/js/' + name, import.meta.url), 'utf8');

class Element {
  attributes = {};
  children = [];
  listeners = {};
  style = {};
  _value = '';
  set value(value) { this._value = String(value); }
  get value() { return this._value; }
  classList = { toggle() {} };
  constructor(tag) { this.tag = tag; }
  set textContent(value) { this.text = value; this.children = []; }
  get textContent() { return this.text ?? this.children.map((child) => child.textContent).join(''); }
  set innerHTML(value) { this.textContent = value; delete this.text; }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  removeAttribute(key) { delete this.attributes[key]; }
  getAttribute(key) { return this.attributes[key]; }
  appendChild(child) { this.children.push(child); }
  get firstChild() { return this.children[0]; }
  removeChild() { this.children.shift(); }
  addEventListener(type, handler) { this.listeners[type] = handler; }
  dispatch(type) { this.listeners[type]?.(); }
  find(tag) {
    return this.children.flatMap((child) => [
      ...(child.tag === tag ? [child] : []), ...child.find(tag)
    ]);
  }
}

function open(search, lang = 'en') {
  const names = ['svg', 'legend', 'picks', 'toggle', 'ymax', 'yaxis', 'params', 'ymax-unit', 'ymax-status'];
  const elements = Object.fromEntries(names.map((name) => [name, new Element(name)]));
  const root = new Element('root');
  root.querySelector = (selector) => elements[selector.slice(6)];
  root.querySelectorAll = () => [];
  const data = new Element('data');
  data.textContent = JSON.stringify({ lang, spaces: [] });
  const context = vm.createContext({
    URL, URLSearchParams, console,
    document: {
      querySelector: () => root, getElementById: () => data,
      createElement: (tag) => new Element(tag), createElementNS: (_, tag) => new Element(tag),
      createTextNode(text) { const node = new Element('#text'); node.textContent = text; return node; }
    }
  });
  context.self = context.window = context;
  const events = {};
  context.addEventListener = (name, handler) => { events[name] = handler; };
  context.location = new URL('https://example.com/tools/transfer/' + search);
  context.history = { replaceState(_state, _title, url) { context.location = new URL(url, context.location); } };
  for (const file of ['lib/tool-state.js', 'lib/hlg-ootf.js', 'lib/display-levels.js', 'tool-transfer.js']) {
    vm.runInContext(source(file), context, { filename: file });
  }
  return {
    ...elements, context,
    setAxis(axis) { elements.yaxis.value = axis; elements.yaxis.dispatch('change'); },
    navigate(search) { context.location.search = search; events.popstate(); },
    edit(input, value, event = 'input') { input.value = String(value); input.dispatch(event); },
    paths() {
      const paths = elements.svg.find('path').map((path) => path.attributes.d);
      for (const path of paths) assert.doesNotMatch(path, /Infinity|NaN/);
      return paths;
    },
    samples(index) {
      const points = this.paths()[index].split(/[ML]/).slice(1);
      return [0, 100, 200].map((i) => Number(points[i].split(',')[1]));
    }
  };
}

const close = (actual, expected, tolerance = 0.06) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} vs ${expected}`);
const luminance = (positions, ymax) => positions.map((y) => ymax * (1 - (y - 14) / 362));
const search = '?mode=display&tfs=srgb,bt1886,hlg';
const tool = open(search);
const [srgb, btWhite, btBlack, hlgWhite, hlgBlack] = tool.params.find('input');
const invalidBt = open('?mode=display&tfs=bt1886&bt1886.lw=1');
const invalidBtBlack = invalidBt.params.find('input')[1];
const validLowPeakBt = invalidBt.paths();
for (const black of [1, 2]) {
  invalidBt.edit(invalidBtBlack, black, 'change');
  assert.deepEqual(invalidBt.paths(), validLowPeakBt);
  assert.match(invalidBt.params.textContent, /below 1 cd\/m²/);
  assert.equal(invalidBt.context.location.searchParams.has('bt1886.lb'), false);
}
tool.edit(srgb, 100);
tool.edit(btBlack, '0.1');
luminance(tool.samples(1), 1000).forEach((value, i) => close(value, [0.1, 21.604911, 100][i], 0.15));
const validBt = tool.paths()[1];
tool.edit(btWhite, 0.1, 'change');
assert.equal(tool.paths()[1], validBt);
assert.match(tool.params.textContent, /not updated/i);
tool.edit(btWhite, 100);
assert.doesNotMatch(tool.params.textContent, /not updated/i);

tool.edit(hlgWhite, 48);
const validHlg = tool.paths()[2];
luminance(tool.samples(2), 100).forEach((value, i) => close(value, [0, 7.322159, 48][i], 0.02));
tool.edit(hlgBlack, 10, 'change');
assert.equal(tool.paths()[2], validHlg);
assert.match(tool.params.textContent, /7\.322 cd\/m²/);
assert.match(tool.legend.textContent, /48 cd\/m²/);
tool.edit(hlgBlack, '');
assert.equal(tool.paths()[2], validHlg);
tool.edit(hlgBlack, 1);
assert.doesNotMatch(tool.params.textContent, /not updated/i);
const hlgPeakEdit = open('?mode=display&tfs=hlg&hlg.lw=100&hlg.lb=10');
const at100 = hlgPeakEdit.paths();
hlgPeakEdit.edit(hlgPeakEdit.params.find('input')[0], 48);
assert.deepEqual(hlgPeakEdit.paths(), at100);
assert.match(hlgPeakEdit.params.textContent, /7\.322 cd\/m²/);
assert.equal(hlgPeakEdit.context.location.searchParams.get('hlg.lw'), '100');
luminance(tool.samples(2), 100).forEach((value, i) => close(value, [1, 9.062823292372984, 48][i], 0.02));

const shared = open(tool.context.location.search);
assert.deepEqual(shared.params.find('input').map((input) => Number(input.value)), [100, 100, 0.1, 48, 1]);
assert.deepEqual(shared.paths(), tool.paths());
assert.equal(shared.legend.textContent, tool.legend.textContent);
shared.navigate(search + '&hlg.lw=48&hlg.lb=10');
assert.deepEqual(shared.params.find('input').slice(-2).map((input) => Number(input.value)), [1000, 0]);

tool.edit(btWhite, 1000); // Mix 48, 100 and 1000 cd/m².
tool.edit(tool.ymax, 120);
tool.setAxis('rel');
tool.edit(tool.ymax, 1.1);
assert.equal(tool['ymax-unit'].textContent, 'ratio');
const relative = tool.paths();
tool.setAxis('abs');
assert.equal(Number(tool.ymax.value), 120);
tool.setAxis('rel');
assert.equal(Number(tool.ymax.value), 1.1);
assert.deepEqual(tool.paths(), relative);
const relativeHlg = tool.paths()[2];
const peakPick = tool.picks.find('input').find((input) => input.value === 'bt1886');
peakPick.checked = false;
peakPick.dispatch('change');
assert.equal(tool.paths()[1], relativeHlg);
tool.edit(tool.ymax, 1e100);
assert.ok(tool.svg.find('line').length < 30);
tool.setAxis('stops');
tool.edit(tool.ymax, -2);
assert.equal(tool['ymax-unit'].textContent, 'stops');
assert.equal(Number(open(tool.context.location.search).ymax.value), -2);
assert.equal(Number(open(search + '&y=rel&ymax=100').ymax.value), 0.1);
assert.equal(Number(open(search + '&y=stops&ymax=250').ymax.value), -2);
const emptySelection = open('?mode=display&tfs=');
assert.equal(emptySelection.paths().length, 0);
assert.match(emptySelection.legend.textContent, /No curves selected/);

const chinese = open(search, 'zh');
chinese.edit(chinese.params.find('input')[2], 100);
assert.match(chinese.params.textContent, /图表未更新/);
assert.ok(chinese.paths().length > 0);

console.log('✓ transfer-display: parameters, SVG coordinates, Y-axis units and URL restoration');
