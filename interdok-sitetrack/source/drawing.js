import { t } from './i18n.js?v=12';
// The image stays unchanged. Each mark uses integer coordinates relative to its edges.
const units = 10000;
const maxMarks = 200;
const maxPoints = 24000;
const palette = { red: '#ff3939', yellow: '#ffdc27', mint: '#24edcf', white: '#ffffff', black: '#101618' };
const tools = ['pen', 'arrow', 'ellipse', 'box'];
const svgNS = 'http://www.w3.org/2000/svg';
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function validDrawing(marks) {
  if (!Array.isArray(marks) || marks.length > maxMarks) return false;
  let total = 0;
  return marks.every(mark => {
    if (!mark || !tools.includes(mark.tool) || ![4, 9, 16].includes(mark.width) ||
        typeof mark.color !== 'string' || !Object.hasOwn(palette, mark.color)) return false;
    const points = mark.points;
    if (!Array.isArray(points) || points.length % 2 || points.length < 2 ||
        (mark.tool !== 'pen' && points.length !== 4)) return false;
    total += points.length / 2;
    return total <= maxPoints && points.every(n => Number.isInteger(n) && n >= 0 && n <= units);
  });
}

export function imagePlane(width, height) {
  const scale = 1000 / Math.max(width, height);
  return { width: width * scale, height: height * scale };
}

export function relativePoint(x, y, plane) {
  return [Math.round(units * clamp(x / plane.width, 0, 1)), Math.round(units * clamp(y / plane.height, 0, 1))];
}

// Use a uniform scale so arrowheads, lines and dots have the same weight in either orientation.
export function pathFor(mark, plane) {
  const coords = mark.points.map((n, i) => n * (i % 2 ? plane.height : plane.width) / units);
  const [x, y, x2, y2] = coords;
  const start = 'M' + x + ' ' + y;
  if (coords.length === 2) return start + 'h0';
  if (mark.tool === 'pen') {
    let path = start;
    for (let i = 2; i < coords.length - 2; i += 2) {
      const midX = (coords[i] + coords[i + 2]) / 2;
      const midY = (coords[i + 1] + coords[i + 3]) / 2;
      path += 'Q' + coords[i] + ' ' + coords[i + 1] + ' ' + midX + ' ' + midY;
    }
    return path + 'L' + coords.at(-2) + ' ' + coords.at(-1);
  }
  if (mark.tool === 'box') return start + 'H' + x2 + 'V' + y2 + 'H' + x + 'Z';
  if (mark.tool === 'ellipse') {
    const midY = (y + y2) / 2;
    const arc = 'A' + Math.abs(x - x2) / 2 + ' ' + Math.abs(y - y2) / 2 + ' 0 1 1 ';
    return 'M' + x + ' ' + midY + arc + x2 + ' ' + midY + arc + x + ' ' + midY + 'Z';
  }
  const angle = Math.atan2(y2 - y, x2 - x);
  const length = Math.min(Math.hypot(y2 - y, x2 - x) * .45, 34 + 2.8 * mark.width);
  const tip = x2 + ' ' + y2;
  const wing = delta => (x2 - length * Math.cos(angle + delta)) + ' ' + (y2 - length * Math.sin(angle + delta));
  return start + 'L' + tip + 'M' + wing(.52) + 'L' + tip + 'L' + wing(-.52);
}

function strokeNode(mark, plane) {
  const group = document.createElementNS(svgNS, 'g');
  const path = pathFor(mark, plane);
  // The narrow contrasting edge remains visible on both steel and dark backgrounds.
  for (const outline of [true, false]) {
    const layer = document.createElementNS(svgNS, 'path');
    layer.setAttribute('d', path);
    layer.setAttribute('stroke', outline ? (mark.color === 'black' ? '#fff' : '#101516') : palette[mark.color]);
    layer.setAttribute('stroke-width', mark.width + (outline ? 3 : 0));
    if (outline) layer.setAttribute('stroke-opacity', '.68');
    group.append(layer);
  }
  return group;
}

function overlay(plane, marks) {
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + plane.width + ' ' + plane.height);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.append(...marks.map(mark => strokeNode(mark, plane)));
  return svg;
}

// Both the SVG and the image use centered "contain" fitting, including on the printed page.
export function markedImage(img, marks) {
  const frame = document.createElement('span');
  frame.className = 'marked-image';
  frame.append(img);
  if (marks?.length) {
    const paint = () => {
      if (img.naturalWidth) frame.append(overlay(imagePlane(img.naturalWidth, img.naturalHeight), marks));
    };
    if (img.complete && img.naturalWidth) paint();
    else img.addEventListener('load', paint, { once: true });
  }
  return frame;
}

export function createDrawingEditor() {
  const byId = id => document.getElementById(id);
  const dialog = byId('drawing-dialog');
  const stage = byId('draw-stage');
  const sheet = byId('draw-sheet');
  const hint = byId('draw-hint');
  const pointers = new Map();
  const toolButtons = [...dialog.querySelectorAll('[data-tool]')];
  const colors = [...dialog.querySelectorAll('[data-color]')];
  let tool = 'pen', color = 'red';
  let plane, svg, base, marks, undo, redo, commit;
  let zoom, dx, dy, gesture, active, draftNode, frameId;
  let session = 0;

  function setTool(name) {
    tool = name;
    toolButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.tool === tool)));
    stage.classList.toggle('pan', tool === 'pan');
  }
  function setColor(value) {
    color = value;
    colors.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.color === color)));
    if (tool === 'pan') setTool('pen');
  }
  function showState() {
    byId('draw-undo').disabled = !svg || !undo.length;
    byId('draw-redo').disabled = !redo.length;
    byId('draw-clear').disabled = !svg || !marks.length;
    byId('draw-apply').disabled = !svg || marks === base || !!active;
  }
  function render() {
    svg.replaceChildren(...marks.map(mark => strokeNode(mark, plane)));
    showState();
  }
  function update(next) {
    undo.push(marks);
    if (undo.length > maxMarks) undo.shift();
    redo = [];
    marks = next;
    render();
  }
  function historyStep(from, to) {
    if (!from.length || active) return;
    to.push(marks);
    marks = from.pop();
    render();
  }
  function setView(scale, x, y) {
    zoom = clamp(scale, 1, 6);
    const rect = stage.getBoundingClientRect();
    const fit = Math.min(rect.width / plane.width, rect.height / plane.height);
    const limitX = Math.max(0, (plane.width * fit * zoom - rect.width) / 2);
    const limitY = Math.max(0, (plane.height * fit * zoom - rect.height) / 2);
    dx = clamp(x, -limitX, limitX);
    dy = clamp(y, -limitY, limitY);
    sheet.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + zoom + ')';
    byId('draw-zoom').textContent = Math.round(zoom * 100) + ' %';
    byId('draw-minus').disabled = zoom <= 1;
    byId('draw-plus').disabled = zoom >= 6;
    byId('draw-pan').disabled = zoom <= 1;
    if (zoom === 1 && tool === 'pan') setTool('pen');
  }
  function zoomBy(factor) {
    if (!plane || active) return;
    const next = clamp(zoom * factor, 1, 6);
    setView(next, dx * next / zoom, dy * next / zoom);
  }
  function position(event) {
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    if (!active && (p.x < 0 || p.y < 0 || p.x > plane.width || p.y > plane.height)) return null;
    return relativePoint(p.x, p.y, plane);
  }
  function cancelStroke() {
    cancelAnimationFrame(frameId);
    frameId = 0;
    draftNode?.remove();
    draftNode = active = null;
    showState();
  }
  function paintDraft() {
    frameId = 0;
    if (!active) return;
    draftNode?.remove();
    draftNode = strokeNode(active, plane);
    svg.append(draftNode);
  }
  function addPoint(event) {
    const point = position(event);
    if (!point) return;
    const pts = active.points;
    if (active.tool !== 'pen') pts.splice(2, 2, ...point);
    else if (Math.hypot(pts.at(-2) - point[0], pts.at(-1) - point[1]) >= 8) {
      if (pts.length >= 2 * maxPoints) return;
      pts.push(...point);
    }
    if (!frameId) frameId = requestAnimationFrame(paintDraft);
  }
  function metrics() {
    const [a, b = a] = pointers.values();
    const rect = stage.getBoundingClientRect();
    return {
      x: (a.x + b.x - rect.width) / 2 - rect.left,
      y: (a.y + b.y - rect.height) / 2 - rect.top,
      distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y))
    };
  }
  function beginGesture() {
    gesture = { ...metrics(), zoom, dx, dy };
  }
  stage.addEventListener('pointerdown', event => {
    if (!svg || event.button !== 0 || pointers.size >= 2) return;
    event.preventDefault();
    stage.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    hint.hidden = true;
    if (!commit || pointers.size === 2 || tool === 'pan') {
      cancelStroke();
      beginGesture();
      return;
    }
    const point = position(event);
    if (!point) return;
    active = { tool, color, width: Number(byId('draw-width').value), points: point };
    showState();
    paintDraft();
  });
  stage.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (gesture) {
      const current = metrics();
      const scale = clamp(gesture.zoom * current.distance / gesture.distance, 1, 6);
      setView(scale, current.x + (gesture.dx - gesture.x) * scale / gesture.zoom,
        current.y + (gesture.dy - gesture.y) * scale / gesture.zoom);
    } else if (active) addPoint(event);
  });
  function endPointer(event) {
    if (!pointers.delete(event.pointerId)) return;
    if (gesture) {
      if (pointers.size) beginGesture();
      else gesture = null;
      return;
    }
    if (!active) return;
    if (event.type === 'pointerup') addPoint(event);
    const mark = active;
    cancelStroke();
    if (event.type !== 'pointerup') return;
    const [x, y, x2, y2] = mark.points;
    if (mark.tool !== 'pen' && (mark.points.length < 4 || (x === x2 && y === y2))) return;
    if (mark.tool === 'ellipse' && (x === x2 || y === y2)) return;
    const next = [...marks, mark];
    if (validDrawing(next)) update(next);
    else {
      hint.textContent = t('Der er ikke plads til flere streger. Fortryd eller ryd tegningen.');
      hint.hidden = false;
    }
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(name, endPointer);
  stage.addEventListener('contextmenu', event => event.preventDefault());
  new ResizeObserver(() => {
    if (dialog.open && plane) setView(zoom, dx, dy);
  }).observe(stage);
  for (const button of toolButtons) button.addEventListener('click', () => setTool(button.dataset.tool));
  for (const button of colors) button.addEventListener('click', () => setColor(button.dataset.color));
  byId('draw-minus').addEventListener('click', () => zoomBy(1 / 1.5));
  byId('draw-plus').addEventListener('click', () => zoomBy(1.5));
  byId('draw-zoom').addEventListener('click', () => { if (plane && !active) setView(1, 0, 0); });
  byId('draw-undo').addEventListener('click', () => historyStep(undo, redo));
  byId('draw-redo').addEventListener('click', () => historyStep(redo, undo));
  byId('draw-clear').addEventListener('click', () => { if (commit && !active && marks.length) update([]); });
  function requestClose() {
    if ((base === marks && !active) || window.confirm(t('Vil du lukke uden at anvende tegningen?'))) dialog.close();
  }
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    requestClose();
  });
  byId('draw-cancel').addEventListener('click', requestClose);
  const original = byId('draw-original');
  original.addEventListener('click', () => {
    original.textContent = sheet.classList.toggle('original') ? 'Vis tegning' : 'Vis original';
  });
  byId('draw-apply').addEventListener('click', () => {
    if (!commit || !svg || active) return;
    dialog.close();
    commit(marks);
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    session++;
    cancelStroke();
    pointers.clear();
    sheet.replaceChildren();
    gesture = commit = plane = svg = null;
    marks = undo = redo = base = [];
  });
  return {
    requestClose,
    get changed() { return dialog.open && (marks !== base || !!active); },
    async open(src, number, initial, onApply) {
      const id = ++session;
      base = marks = initial ?? [];
      // Saved strokes can also be undone, one at a time, without mutating the stored list.
      undo = onApply ? base.map((_, index) => base.slice(0, index)) : [];
      redo = [];
      commit = onApply;
      const preview = !commit;
      dialog.classList.toggle('preview', preview);
      dialog.querySelector('.draw-tools').hidden = preview;
      dialog.querySelector('.draw-actions > div').hidden = preview;
      byId('draw-apply').hidden = preview;
      byId('draw-cancel').textContent = preview ? t('Luk') : t('Annullér');
      stage.setAttribute('aria-label', preview ? t('Zoom eller flyt billedet') : t('Tegn på billedet. Brug to fingre til at zoome og flytte billedet.'));
      sheet.classList.remove('original');
      original.hidden = !preview || !base.length;
      original.textContent = 'Vis original';
      plane = svg = null;
      setTool('pen');
      setColor(color);
      showState();
      byId('draw-title').textContent = t('Billede ') + number;
      const image = new Image();
      image.draggable = false;
      image.alt = t('Billede ') + number;
      image.src = src;
      hint.textContent = t('Åbner billede…');
      hint.hidden = false;
      dialog.showModal();
      try {
        await image.decode();
        if (session !== id || !dialog.open) return;
        plane = imagePlane(image.naturalWidth, image.naturalHeight);
        svg = overlay(plane, marks);
        sheet.replaceChildren(image, svg);
        setView(1, 0, 0);
        hint.hidden = true;
        showState();
      } catch {
        if (session === id) hint.textContent = t('Billedet kunne ikke åbnes.');
      }
    }
  };
}
