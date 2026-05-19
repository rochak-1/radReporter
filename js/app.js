// app.js — Main application entry point
//
// The app now reads ALL configuration dynamically from JSON files via fetch().
// To add new findings or modules, just add JSON files — no code changes needed.
//
// ⚠️  Requires a local HTTP server (fetch() is blocked on file://).
//     Run: python -m http.server 8080
//     Then open: http://localhost:8080

// ── App ───────────────────────────────────────────────────────────────
const App = (() => {

  // ── Panel resize state ────────────────────────────────────
  let activeResizer    = null;
  let resizerIndex     = 0;
  let startX           = 0;
  let panelAStartWidth = 0;
  let panelBStartWidth = 0;

  // ── Init ──────────────────────────────────────────────────
  async function init() {
    setStatus('Initialising…');

    // 1. Init the image viewer
    Viewer.init();

    // 2. Load template + module index, then build the form
    try {
      const [template, moduleIndex] = await Promise.all([
        loadJSON('schemas/template.json'),
        loadJSON('modules/index.json')
      ]);

      await FormRenderer.buildFromTemplate(template, moduleIndex);
      setStatus('Ready');
    } catch (err) {
      setStatus('Error: ' + err.message);
      console.error('❌ Init failed:', err);

      const body = document.getElementById('findings-body');
      if (body) {
        body.innerHTML = `
          <div style="padding:20px;color:var(--danger);font-size:13px;line-height:1.7">
            <strong>⚠️ Could not load configuration files.</strong><br>
            This app must be served over HTTP (not opened as a local file).<br><br>
            <strong>Fix:</strong> Open a terminal in the project folder and run:<br>
            <code style="background:var(--surface-2);padding:4px 8px;border-radius:4px;display:inline-block;margin-top:4px">
              python -m http.server 8080
            </code><br><br>
            Then open <a href="http://localhost:8080" style="color:var(--accent)">http://localhost:8080</a>
          </div>`;
      }
    }

    // 3. Wire up panel resizers
    initResizers();

    // 4. Wire up toolbar buttons
    document.getElementById('btn-copy-report').addEventListener('click', () => {
      ReportGenerator.copyToClipboard();
    });

    document.getElementById('btn-clear').addEventListener('click', () => {
      if (confirm('Clear all findings and start fresh?')) location.reload();
    });
  }

  // ── JSON loader (fetch-only, no inline fallback) ───────────
  async function loadJSON(path) {
    const res = await fetch(path + '?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${path}`);
    return res.json();
  }

  // ── Panel resize logic ─────────────────────────────────────
  function initResizers() {
    const panels   = Array.from(document.querySelectorAll('.panel'));
    const resizers = Array.from(document.querySelectorAll('.resizer'));

    resizers.forEach((resizer, i) => {
      resizer.addEventListener('mousedown', e => {
        e.preventDefault();
        activeResizer    = resizer;
        resizerIndex     = i;
        startX           = e.clientX;
        panelAStartWidth = panels[i].getBoundingClientRect().width;
        panelBStartWidth = panels[i + 1].getBoundingClientRect().width;
        resizer.classList.add('dragging');
        document.body.style.cursor    = 'col-resize';
        document.body.style.userSelect = 'none';
      });
    });

    window.addEventListener('mousemove', e => {
      if (!activeResizer) return;
      const dx   = e.clientX - startX;
      const newA = Math.max(180, panelAStartWidth + dx);
      const newB = Math.max(180, panelBStartWidth - dx);
      panels[resizerIndex    ].style.flex = `0 0 ${newA}px`;
      panels[resizerIndex + 1].style.flex = `0 0 ${newB}px`;
    });

    window.addEventListener('mouseup', () => {
      if (activeResizer) {
        activeResizer.classList.remove('dragging');
        activeResizer = null;
        document.body.style.cursor    = '';
        document.body.style.userSelect = '';
      }
    });
  }

  // ── Status bar helper ──────────────────────────────────────
  function setStatus(msg) {
    const el = document.getElementById('status-msg');
    if (el) el.textContent = msg;
  }

  return { init, setStatus, loadJSON };
})();

// Boot the app when DOM is ready
document.addEventListener('DOMContentLoaded', () => App.init());
