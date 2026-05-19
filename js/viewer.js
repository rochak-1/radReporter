// viewer.js — Image Viewer Panel
// Handles: open image, zoom, pan, reset
// Think of this like an Activity that manages one View (the image canvas)

const Viewer = (() => {

  // ── State (like private fields in a Java class) ──────────
  let scale = 1;
  let offsetX = 0, offsetY = 0;
  let isDragging = false;
  let dragStartX = 0, dragStartY = 0;
  let imgOffsetXAtDrag = 0, imgOffsetYAtDrag = 0;
  let hasImage = false;

  // ── DOM references ───────────────────────────────────────
  const canvasArea  = document.getElementById('viewer-canvas-area');
  const img         = document.getElementById('xray-img');
  const dropHint    = document.getElementById('drop-hint');
  const zoomDisplay = document.getElementById('zoom-level');
  const fileInput   = document.getElementById('file-input');

  // ── Init: wire up all events ─────────────────────────────
  function init() {
    // Open button
    document.getElementById('btn-open-image').addEventListener('click', () => {
      fileInput.click();
    });

    fileInput.addEventListener('change', e => {
      const file = e.target.files[0];
      if (file) loadImageFile(file);
    });

    // Drag-and-drop onto viewer
    canvasArea.addEventListener('dragover', e => {
      e.preventDefault();
      canvasArea.style.outline = '2px dashed var(--accent)';
    });
    canvasArea.addEventListener('dragleave', () => {
      canvasArea.style.outline = '';
    });
    canvasArea.addEventListener('drop', e => {
      e.preventDefault();
      canvasArea.style.outline = '';
      const file = e.dataTransfer.files[0];
      if (file && file.type.startsWith('image/')) loadImageFile(file);
    });

    // Mouse wheel zoom
    canvasArea.addEventListener('wheel', e => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.1 : 0.1;
      applyZoom(delta, e.clientX, e.clientY);
    }, { passive: false });

    // Pan: mouse down/move/up
    canvasArea.addEventListener('mousedown', e => {
      if (!hasImage) return;
      isDragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      imgOffsetXAtDrag = offsetX;
      imgOffsetYAtDrag = offsetY;
      canvasArea.style.cursor = 'grabbing';
    });

    window.addEventListener('mousemove', e => {
      if (!isDragging) return;
      offsetX = imgOffsetXAtDrag + (e.clientX - dragStartX);
      offsetY = imgOffsetYAtDrag + (e.clientY - dragStartY);
      applyTransform();
    });

    window.addEventListener('mouseup', () => {
      if (isDragging) {
        isDragging = false;
        canvasArea.style.cursor = hasImage ? 'grab' : 'crosshair';
      }
    });

    // Toolbar buttons
    document.getElementById('btn-zoom-in') .addEventListener('click', () => applyZoom(+0.2));
    document.getElementById('btn-zoom-out').addEventListener('click', () => applyZoom(-0.2));
    document.getElementById('btn-reset')   .addEventListener('click', resetView);
    document.getElementById('btn-invert')  .addEventListener('click', toggleInvert);
  }

  // ── Load an image file ───────────────────────────────────
  function loadImageFile(file) {
    const url = URL.createObjectURL(file);
    img.src = url;
    img.onload = () => {
      hasImage = true;
      img.style.display = 'block';
      dropHint.style.display = 'none';
      canvasArea.classList.add('has-image');
      resetView();
      App.setStatus('Image loaded: ' + file.name);
    };
  }

  // ── Zoom (centered on cursor position or panel center) ───
  function applyZoom(delta, cursorX, cursorY) {
    if (!hasImage) return;
    const newScale = Math.min(8, Math.max(0.1, scale + delta));

    // If cursor position provided, zoom toward cursor
    if (cursorX !== undefined) {
      const rect = canvasArea.getBoundingClientRect();
      const cx = cursorX - rect.left - rect.width  / 2;
      const cy = cursorY - rect.top  - rect.height / 2;
      offsetX = cx - (cx - offsetX) * (newScale / scale);
      offsetY = cy - (cy - offsetY) * (newScale / scale);
    }

    scale = newScale;
    applyTransform();
  }

  // ── Apply CSS transform to image ─────────────────────────
  // This is like setTranslationX/Y + setScaleX/Y on an Android View
  function applyTransform() {
    img.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${scale})`;
    zoomDisplay.textContent = Math.round(scale * 100) + '%';
  }

  // ── Reset to fit-to-panel ────────────────────────────────
  function resetView() {
    scale = 1;
    offsetX = 0;
    offsetY = 0;
    img.style.filter = '';
    document.getElementById('btn-invert').classList.remove('active');
    applyTransform();
  }

  // ── Invert colours (helpful for CXR) ────────────────────
  let inverted = false;
  function toggleInvert() {
    inverted = !inverted;
    img.style.filter = inverted ? 'invert(1)' : '';
    document.getElementById('btn-invert').classList.toggle('active', inverted);
  }

  return { init };
})();
