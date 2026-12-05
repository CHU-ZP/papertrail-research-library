const WIDTH = 900;
const HEIGHT = 520;
const FOCAL_LENGTH = 1350;
const PITCH_LIMIT = Math.PI / 2 - 0.04;

function svg(document, tag, attributes = {}, text = '') {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text) node.textContent = text;
  return node;
}

export function graphFor(entries) {
  const byTag = new Map();
  const edges = new Map();
  for (const entry of entries) {
    const nodes = [...new Set(entry.tags)].sort().map(tag => {
      if (!byTag.has(tag)) byTag.set(tag, { tag, count: 0, neighbors: new Set() });
      const node = byTag.get(tag);
      node.count++;
      return node;
    });
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (const b of nodes.slice(i + 1)) {
        const key = a.tag + '\0' + b.tag;
        if (!edges.has(key)) edges.set(key, { key, a, b, count: 0 });
        edges.get(key).count++;
        a.neighbors.add(b);
        b.neighbors.add(a);
      }
    }
  }
  const nodes = [...byTag.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  return { nodes, links: [...edges.values()], byTag };
}

export function graphForMatches(entries, projectIds) {
  return graphFor(entries.filter(entry => projectIds.has(entry.id) ||
    entry.resources?.some(source => projectIds.has(source.id))));
}

function layout(nodes, links) {
  const shell = nodes.length > 1 ? 34 * Math.sqrt(nodes.length) : 0;
  for (const [i, node] of nodes.entries()) {
    const height = 1 - 2 * (i + 0.5) / nodes.length;
    const ring = shell * Math.sqrt(1 - height * height);
    node.x = ring * 1.5 * Math.cos(i * 2.39996);
    node.y = shell * height;
    node.z = ring * 0.65 * Math.sin(i * 2.39996);
    node.vx = node.vy = node.vz = 0;
    node.radius = 3.1 + Math.min(6.6, 1.15 * Math.sqrt(node.count));
  }
  for (let step = 0; step < 180; step++) {
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const distance = Math.max(1, Math.hypot(dx, dy, dz));
        const push = (18500 / (distance * distance) + Math.max(0, 55 - distance) * 0.13) / distance;
        a.vx -= dx * push;
        a.vy -= dy * push;
        a.vz -= dz * push;
        b.vx += dx * push;
        b.vy += dy * push;
        b.vz += dz * push;
      }
    }
    for (const { a, b, count } of links) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const distance = Math.max(1, Math.hypot(dx, dy, dz));
      const pull = (distance - 186) * Math.min(0.05, 0.015 * Math.sqrt(count)) / distance;
      a.vx += dx * pull;
      a.vy += dy * pull;
      a.vz += dz * pull;
      b.vx -= dx * pull;
      b.vy -= dy * pull;
      b.vz -= dz * pull;
    }
    const cooling = 1 - step / 200;
    for (const node of nodes) {
      node.vx = (node.vx - node.x * 0.0035) * 0.64;
      node.vy = (node.vy - node.y * 0.007) * 0.64;
      node.vz = (node.vz - node.z * 0.018) * 0.64;
      node.x += cooling * node.vx;
      node.y += cooling * node.vy;
      node.z += cooling * node.vz;
    }
  }
  // Give the front view room to breathe while keeping oblique views compact.
  for (const node of nodes) node.x *= 1.45;
  const extent = fn => Math.max(1, ...nodes.map(fn));
  const fit = Math.min(1.45, 335 / extent(node => Math.abs(node.x)), 192 / extent(node => Math.abs(node.y)),
    315 / extent(node => Math.hypot(node.x, node.y, node.z)));
  for (const node of nodes) {
    node.x *= fit;
    node.y *= fit;
    node.z *= fit;
  }
}

export function createNetworkState() {
  const scale = 1.06;
  return { x: WIDTH * (1 - scale) / 2, y: HEIGHT * (1 - scale) / 2, scale, yaw: -0.16, pitch: 0.13 };
}

export function drawNetwork(container, entries, selected, onSelect, state = createNetworkState()) {
  const document = container.ownerDocument;
  container.replaceChildren();
  const { nodes, links, byTag } = graphFor(entries);
  if (!nodes.length) {
    const empty = document.createElement('p');
    empty.className = 'empty muted';
    empty.textContent = '库里有可用的分类标签后，就会显示它们之间的联系。';
    container.append(empty);
    return;
  }
  layout(nodes, links);

  const description = `${nodes.length} 个标签。拖动旋转，按住 Shift 拖动平移，滚动缩放。`;
  const chart = svg(document, 'svg', {
    viewBox: '0 0 ' + WIDTH + ' ' + HEIGHT, role: 'group', tabindex: 0,
    'aria-label': '3D 标签图谱', 'aria-description': description,
  });
  const edgesLayer = svg(document, 'g', { 'aria-hidden': 'true' });
  const nodesLayer = svg(document, 'g');
  const stage = svg(document, 'g');
  stage.append(edgesLayer, nodesLayer);
  chart.append(stage);
  const toolbar = document.createElement('div');
  toolbar.className = 'graph-tools';
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', '图谱显示控件');

  const maxLinkCount = Math.max(1, ...links.map(link => link.count));
  for (const link of links) {
    const weight = Math.sqrt(link.count / maxLinkCount);
    link.view = svg(document, 'line', {
      'stroke-width': 0.45 + 0.7 * weight,
      'vector-effect': 'non-scaling-stroke', class: 'edge'
    });
    link.view.style.setProperty('--papertrail-link-opacity', String(0.04 + 0.23 * weight));
    edgesLayer.append(link.view);
  }

  let hovered;
  let keyboardFocus;
  let suppressClick = false;
  let matchedTags;
  let matchedEdges;
  for (const node of nodes) {
    const group = svg(document, 'g', {
      class: 'node', role: 'button', tabindex: 0, 'data-tag': node.tag,
      'aria-label': `${node.tag}，${node.count} 个项目`
    });
    node.label = svg(document, 'text', { 'dominant-baseline': 'central', 'aria-hidden': 'true' }, node.tag);
    group.append(svg(document, 'circle', { r: Math.max(12, node.radius + 4), class: 'node-target' }),
      svg(document, 'circle', { r: node.radius + 4, class: 'node-halo' }),
      svg(document, 'circle', { r: node.radius, class: 'node-dot', 'vector-effect': 'non-scaling-stroke' }), node.label);
    group.addEventListener('focus', () => {
      keyboardFocus = group.matches(':focus-visible') ? node : undefined;
      highlight();
    });
    group.addEventListener('blur', () => {
      if (keyboardFocus === node) keyboardFocus = undefined;
      highlight();
    });
    group.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        choose(node.tag);
      }
    });
    node.view = group;
  }

  function placeLabels() {
    const pinned = byTag.get(selected);
    const active = hovered || keyboardFocus || pinned;
    let candidates;
    if (matchedTags) {
      candidates = new Set([active, ...matchedTags.slice(0, state.scale >= 1.4 ? 12 : 6)]);
    } else {
      candidates = active ? new Set([active, pinned, ...nodes.filter(node => active.neighbors.has(node)).slice(0, 5)]) :
        nodes.slice(0, state.scale >= 1.4 ? 9 : 4);
    }
    const dots = new Map(nodes.map(node => {
      const scale = state.scale * node.perspective;
      return [node, {
        x: state.x + node.screenX * state.scale,
        y: state.y + node.screenY * state.scale,
        scale, radius: node.radius * scale + 3
      }];
    }));
    for (const node of nodes) node.label.setAttribute('opacity', '0');

    const occupied = [];
    const dotBounds = [...dots.values()];
    for (const node of candidates) {
      if (!node) continue;
      const { x, y, scale } = dots.get(node);
      if (x < 0 || x > WIDTH || y < 10 || y > HEIGHT - 10) continue;
      const offset = node.radius + 7;
      const width = Math.max(26, node.tag.length * 6.6) * scale;
      const height = 16 * scale;
      const above = node.radius + 13;
      const positions = [
        { dx: offset, dy: 0, align: 'start', left: x + offset * scale, top: y - height / 2 },
        { dx: -offset, dy: 0, align: 'end', left: x - offset * scale - width, top: y - height / 2 },
        { dx: 0, dy: -above, align: 'middle', left: x - width / 2, top: y - above * scale - height / 2 },
        { dx: 0, dy: above, align: 'middle', left: x - width / 2, top: y + above * scale - height / 2 }
      ].map(position => ({ ...position, right: position.left + width, bottom: position.top + height }))
        .filter(box => box.left > 10 && box.right < WIDTH - 10 && box.top > 6 && box.bottom < HEIGHT - 6);
      const placement = positions.find(box => !occupied.some(other =>
        box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top)
        && !dotBounds.some(dot =>
          box.left < dot.x + dot.radius && box.right > dot.x - dot.radius
          && box.top < dot.y + dot.radius && box.bottom > dot.y - dot.radius))
        || ((node === active || node === pinned) ? positions[0] : undefined);
      if (!placement) continue;
      node.label.setAttribute('x', placement.dx);
      node.label.setAttribute('y', placement.dy);
      node.label.setAttribute('text-anchor', placement.align);
      node.label.setAttribute('opacity', '1');
      occupied.push(placement);
    }
  }

  function highlight() {
    const pinned = byTag.get(selected);
    const preview = hovered || keyboardFocus;
    const active = preview || pinned;
    for (const [index, node] of nodes.entries()) {
      const classes = index < 4 ? ['node', 'featured'] : ['node'];
      const matches = matchedTags && matchedTags.includes(node);
      if (node === pinned) classes.push('selected');
      if (node === active) classes.push('active');
      if (matchedTags) classes.push(matches ? 'search-match' : 'search-muted');
      else if (node !== active && active?.neighbors.has(node)) classes.push('neighbor');
      else if (active && node !== active && node !== pinned) classes.push('dim');
      node.view.setAttribute('class', classes.join(' '));
      node.view.setAttribute('aria-pressed', String(node === pinned));
      node.view.setAttribute('aria-label', `${node.tag}，${node.count} 个项目${matches ? '，搜索命中' : ''}`);
    }
    for (const { key, a, b, view } of links) {
      const near = a === active || b === active;
      let style = '';
      if (matchedEdges) {
        if (matchedEdges.has(key)) style = near ? 'search-match bright' : 'search-match';
        else style = 'search-muted';
      } else if (active) {
        style = near ? 'bright' : 'dim';
      }
      view.setAttribute('class', `edge ${style}`.trim());
    }
    placeLabels();
  }

  function setSelection(tag) {
    selected = tag;
    highlight();
  }

  function setMatches(projectIds) {
    const graph = projectIds?.size ? graphForMatches(entries, projectIds) : null;
    matchedTags = graph?.nodes.length ? graph.nodes.map(node => byTag.get(node.tag)) : null;
    matchedEdges = matchedTags ? new Set(graph.links.map(link => link.key)) : null;
    chart.setAttribute('aria-description', matchedTags ? `已高亮 ${matchedTags.length} 个命中标签。${description}` : description);
    highlight();
    return matchedTags?.length || 0;
  }

  function choose(tag) {
    setSelection(tag === selected ? '' : tag);
    onSelect(selected);
  }

  let drawOrder = [];
  function renderCamera() {
    const cy = Math.cos(state.yaw);
    const sy = Math.sin(state.yaw);
    const cp = Math.cos(state.pitch);
    const sp = Math.sin(state.pitch);
    stage.setAttribute('transform', 'translate(' + state.x + ' ' + state.y + ') scale(' + state.scale + ')');
    for (const node of nodes) {
      const x = cy * node.x + sy * node.z;
      const z = -sy * node.x + cy * node.z;
      const y = cp * node.y - sp * z;
      node.depth = sp * node.y + cp * z;
      node.perspective = FOCAL_LENGTH / (FOCAL_LENGTH - node.depth);
      node.screenX = WIDTH / 2 + x * node.perspective;
      node.screenY = HEIGHT / 2 + y * node.perspective;
      node.view.setAttribute('transform', 'translate(' + node.screenX + ' ' + node.screenY + ') scale(' + node.perspective + ')');
    }
    for (const { a, b, view } of links) {
      view.setAttribute('x1', a.screenX);
      view.setAttribute('y1', a.screenY);
      view.setAttribute('x2', b.screenX);
      view.setAttribute('y2', b.screenY);
    }
    const order = [...nodes].sort((a, b) => a.depth - b.depth);
    if (order.some((node, i) => node !== drawOrder[i])) {
      const focused = document.activeElement;
      const restoreFocus = focused && nodesLayer.contains(focused);
      nodesLayer.replaceChildren(...order.map(node => node.view));
      if (restoreFocus && document.activeElement !== focused) focused.focus({ preventScroll: true });
      drawOrder = order;
    }
    placeLabels();
  }

  function coordinates(event) {
    const point = chart.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const matrix = chart.getScreenCTM();
    return matrix ? point.matrixTransform(matrix.inverse()) : point;
  }

  function rotate(yaw, pitch) {
    state.yaw = yaw % (2 * Math.PI);
    state.pitch = Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, pitch));
    renderCamera();
  }

  function zoom(factor, point = { x: WIDTH / 2, y: HEIGHT / 2 }) {
    const scale = Math.min(3.5, Math.max(0.45, state.scale * factor));
    const ratio = scale / state.scale;
    state.x = point.x - (point.x - state.x) * ratio;
    state.y = point.y - (point.y - state.y) * ratio;
    state.scale = scale;
    renderCamera();
  }

  function setHover(node) {
    if (hovered === node) return;
    hovered = node;
    highlight();
  }

  function nodeAt(target) {
    return byTag.get(target.closest?.('[data-tag]')?.getAttribute('data-tag'));
  }

  let drag;
  function previewPointer(event) {
    if (!drag && event.pointerType !== 'touch') setHover(nodeAt(event.target));
  }
  chart.addEventListener('pointerover', previewPointer);
  chart.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    suppressClick = false;
    drag = {
      id: event.pointerId, point: coordinates(event), clientX: event.clientX, clientY: event.clientY,
      pan: event.shiftKey, x: state.x, y: state.y, yaw: state.yaw, pitch: state.pitch, moved: false
    };
  });
  chart.addEventListener('pointermove', event => {
    if (!drag) { previewPointer(event); return; }
    if (drag.id !== event.pointerId) return;
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 5) return;
      drag.moved = suppressClick = true;
      chart.setPointerCapture(event.pointerId);
      chart.classList.add('dragging');
      setHover(undefined);
    }
    const point = coordinates(event);
    const dx = point.x - drag.point.x;
    const dy = point.y - drag.point.y;
    if (drag.pan) {
      state.x = drag.x + dx;
      state.y = drag.y + dy;
      renderCamera();
    } else {
      rotate(drag.yaw + dx * 0.007, drag.pitch - dy * 0.007);
    }
  });
  const release = event => {
    if (drag?.id !== event.pointerId) return;
    drag = undefined;
    chart.classList.remove('dragging');
  };
  chart.addEventListener('pointerup', release);
  chart.addEventListener('pointercancel', release);
  chart.addEventListener('lostpointercapture', release);
  chart.addEventListener('pointerleave', event => {
    setHover(undefined);
    if (!drag?.moved) release(event);
  });
  chart.addEventListener('click', event => {
    if (suppressClick && event.detail !== 0) {
      suppressClick = false;
      return;
    }
    const node = nodeAt(event.target);
    if (node || selected) choose(node?.tag || '');
  });
  chart.addEventListener('wheel', event => {
    if (!event.deltaY) return;
    event.preventDefault();
    zoom(event.deltaY < 0 ? 1.12 : 1 / 1.12, coordinates(event));
  }, { passive: false });
  chart.addEventListener('keydown', event => {
    const offsets = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (Object.hasOwn(offsets, event.key)) {
      event.preventDefault();
      const [dx, dy] = offsets[event.key];
      if (event.shiftKey) {
        state.x += dx * 30;
        state.y += dy * 30;
        renderCamera();
      } else rotate(state.yaw + dx * 0.17, state.pitch - dy * 0.17);
    } else if (event.key === '+' || event.key === '-' || event.key === '=') {
      event.preventDefault();
      zoom(event.key === '-' ? 0.8 : 1.25);
    } else if (event.key === 'Escape' && selected) {
      event.preventDefault();
      choose('');
    }
  });

  function control(label, text, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.setAttribute('aria-label', label);
    button.textContent = text;
    button.addEventListener('click', handler);
    toolbar.append(button);
  }
  control('放大', '+', () => zoom(1.25));
  control('缩小', '−', () => zoom(0.8));
  control('重置视角', '↺', () => {
    Object.assign(state, createNetworkState());
    renderCamera();
  });

  renderCamera();
  highlight();
  container.append(toolbar, chart);
  return { setSelection, setMatches };
}
