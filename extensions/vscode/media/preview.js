// The preview webview. It runs no SLD code: the extension renders the SVG with
// @sld-kit/core and posts it here; this script only shows it, with pan and zoom.
(function () {
  const vscode = acquireVsCodeApi();
  const viewport = document.getElementById('viewport');
  const stage = document.getElementById('stage');
  const banner = document.getElementById('banner');
  const zoomLabel = document.getElementById('zoom');
  const boxButton = document.getElementById('box');

  const MIN_SCALE = 0.05;
  const MAX_SCALE = 8;
  let scale = 1;
  let x = 0;
  let y = 0;
  let width = 0;
  let height = 0;
  let fitted = false;

  const clamp = (s) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

  function apply() {
    stage.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    zoomLabel.textContent = width ? `${Math.round(scale * 100)}%` : '';
  }

  function fit() {
    if (!width || !height) return;
    const r = viewport.getBoundingClientRect();
    scale = clamp(Math.min(r.width / width, r.height / height) * 0.95);
    x = (r.width - width * scale) / 2;
    y = (r.height - height * scale) / 2;
    fitted = true;
    apply();
  }

  /** Zoom to `next`, keeping the point under (cx, cy) still. */
  function zoomAt(next, cx, cy) {
    next = clamp(next);
    x = cx - ((cx - x) * next) / scale;
    y = cy - ((cy - y) * next) / scale;
    scale = next;
    apply();
  }

  function showBanner(msg) {
    banner.replaceChildren();
    const lines = msg.errors.length ? msg.errors : msg.unresolved;
    if (!lines.length) {
      banner.hidden = true;
      return;
    }
    const title = document.createElement('div');
    if (msg.errors.length) {
      title.textContent =
        (stage.childElementCount ? 'Showing the last valid render. ' : '') + "This file doesn't load:";
    } else {
      title.textContent = 'No diagram found for these children (drawn as placeholders):';
    }
    const list = document.createElement('ul');
    for (const line of lines) {
      const item = document.createElement('li');
      item.textContent = line;
      list.append(item);
    }
    banner.append(title, list);
    banner.className = msg.errors.length ? 'error' : 'warning';
    banner.hidden = false;
  }

  function update(msg) {
    if (msg.svg !== null) {
      stage.innerHTML = msg.svg;
      const svg = stage.querySelector('svg');
      width = parseFloat(svg?.getAttribute('width') ?? '') || 0;
      height = parseFloat(svg?.getAttribute('height') ?? '') || 0;
    } else if (msg.reset) {
      // Another file that doesn't load: don't keep showing the previous one.
      stage.replaceChildren();
      width = height = 0;
    }
    showBanner(msg);
    boxButton.hidden = !msg.isComposite;
    boxButton.textContent = msg.boxMode ? 'Detail view' : 'Box view';
    if (msg.reset || !fitted) fit();
    else apply();
  }

  window.addEventListener('message', (e) => {
    if (e.data?.type === 'update') update(e.data);
  });

  viewport.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const r = viewport.getBoundingClientRect();
      zoomAt(scale * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    },
    { passive: false }
  );

  let drag = null;
  viewport.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = { px: e.clientX, py: e.clientY, x, y };
    viewport.setPointerCapture(e.pointerId);
    viewport.classList.add('panning');
  });
  viewport.addEventListener('pointermove', (e) => {
    if (!drag) return;
    x = drag.x + e.clientX - drag.px;
    y = drag.y + e.clientY - drag.py;
    apply();
  });
  const endDrag = () => {
    drag = null;
    viewport.classList.remove('panning');
  };
  viewport.addEventListener('pointerup', endDrag);
  viewport.addEventListener('pointercancel', endDrag);
  viewport.addEventListener('dblclick', fit);

  document.getElementById('fit').addEventListener('click', fit);
  document.getElementById('actual').addEventListener('click', () => {
    const r = viewport.getBoundingClientRect();
    zoomAt(1, r.width / 2, r.height / 2);
  });
  boxButton.addEventListener('click', () => vscode.postMessage({ type: 'toggleBox' }));
  document.getElementById('export').addEventListener('click', () => vscode.postMessage({ type: 'export' }));

  vscode.postMessage({ type: 'ready' });
})();
