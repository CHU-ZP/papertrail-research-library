import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawNetwork } from '../src/network.mjs';

function graphContainer() {
  const document = { activeElement: null, createElement: makeElement, createElementNS: (_, name) => makeElement(name) };
  function makeElement(name) {
    const attributes = new Map();
    const handlers = new Map();
    return {
      ownerDocument: document,
      name,
      children: [],
      style: { setProperty() {} },
      setAttribute: (key, value) => attributes.set(key, String(value)),
      getAttribute: key => attributes.get(key),
      replaceChildren(...children) { this.children = children; },
      append(...children) { this.children.push(...children); },
      addEventListener: (event, handler) => handlers.set(event, handler),
      emit: (event, eventData) => handlers.get(event)?.(eventData),
    };
  }
  return makeElement('graph');
}

test('命中样式应用到实际绘图元素，清空搜索可恢复总览', () => {
  const container = graphContainer();
  const entries = [
    { id: 'first', tags: ['A', 'B'] },
    { id: 'second', tags: ['C'] },
    { id: 'not-matched', tags: ['A', 'C', 'Other'] },
  ];
  const controls = drawNetwork(container, entries, '', () => {});
  const chart = container.children.find(child => child.name === 'svg');
  const [edges, nodes] = chart.children[0].children;
  assert.equal(controls.setMatches(new Set(['first', 'second'])), 3);
  assert.match(chart.getAttribute('aria-description'), /已高亮 3 个命中标签/);
  assert.deepEqual(nodes.children.filter(node => node.getAttribute('class').includes('search-match'))
    .map(node => node.getAttribute('data-tag')).sort(), ['A', 'B', 'C']);
  assert.equal(edges.children.filter(edge => edge.getAttribute('class').includes('search-match')).length, 1);
  assert.equal(edges.children.filter(edge => edge.getAttribute('class').includes('search-muted')).length, 3);

  const hovered = nodes.children.find(node => node.getAttribute('data-tag') === 'C');
  chart.emit('pointerover', { pointerType: 'mouse', target: { closest: () => hovered } });
  assert.equal(edges.children.filter(edge => edge.getAttribute('class').includes('search-match')).length, 1);
  chart.emit('pointerleave', { pointerId: 1 });
  assert.equal(controls.setMatches(null), 0);
  assert(!chart.getAttribute('aria-description').includes('已高亮'));
  assert(edges.children.every(edge => edge.getAttribute('class') === 'edge'));
});
