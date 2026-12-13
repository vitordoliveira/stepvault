/**
 * StepVault Content Recorder — injected ONLY into the active tab during recording.
 * Captures human-readable click/input steps, hides HUD cleanly before screenshots,
 * and auto-detects sensitive input fields for local redaction.
 */
(function () {
  if (window.__STEPVAULT_INSTALLED__) return;
  window.__STEPVAULT_INSTALLED__ = true;

  let isRecording = false;
  let isPaused = false;
  let stepCount = 0;
  let hudEl = null;
  let lastCaptureTs = 0;

  const SENSITIVE_NAME_RX = /(pass|pwd|secret|token|card|cc-|cvv|cvc|ssn|cpf|cnpj|email|phone|tel|iban|account)/i;

  function cleanLabel(str) {
    return String(str || '').replace(/\s+/g, ' ').trim().slice(0, 64);
  }

  function describeElement(el) {
    if (!el || el.nodeType !== 1) return 'element';
    const tag = el.tagName.toLowerCase();
    const aria = cleanLabel(el.getAttribute('aria-label'));
    const title = cleanLabel(el.getAttribute('title'));
    const placeholder = cleanLabel(el.getAttribute('placeholder'));
    const text = cleanLabel(el.innerText || el.textContent);
    const label = aria || title || placeholder || text;

    if (tag === 'input' || tag === 'textarea') {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      if (type === 'submit' || type === 'button') return label ? `Click "${label}"` : 'Click submit button';
      if (type === 'checkbox') return label ? `Toggle "${label}"` : 'Toggle checkbox';
      return label ? `Click "${label}" field` : 'Click input field';
    }
    if (tag === 'select') return label ? `Open "${label}" dropdown` : 'Open dropdown menu';
    if (tag === 'a') return label ? `Click "${label}" link` : 'Click link';
    if (tag === 'button' || el.getAttribute('role') === 'button') {
      return label ? `Click "${label}"` : 'Click button';
    }
    return label ? `Click "${label}"` : `Click ${tag}`;
  }

  function detectSensitiveRedactions() {
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    const boxes = [];
    const inputs = document.querySelectorAll('input, textarea');
    for (const inp of inputs) {
      const type = (inp.getAttribute('type') || 'text').toLowerCase();
      const name = (inp.getAttribute('name') || '') + ' ' + (inp.getAttribute('id') || '') + ' ' + (inp.getAttribute('placeholder') || '');
      const val = String(inp.value || '');
      const isSensitive =
        type === 'password' ||
        type === 'email' ||
        type === 'tel' ||
        (val.length >= 4 && SENSITIVE_NAME_RX.test(name));
      if (!isSensitive) continue;
      const r = inp.getBoundingClientRect();
      if (r.width < 12 || r.height < 10 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
      boxes.push({
        xPct: Math.max(0, r.left / vw),
        yPct: Math.max(0, r.top / vh),
        wPct: Math.min(1, r.width / vw),
        hPct: Math.min(1, r.height / vh),
        auto: true
      });
      if (boxes.length >= 12) break;
    }
    return boxes;
  }

  function ensureHud() {
    if (hudEl && document.body.contains(hudEl)) return hudEl;
    hudEl = document.createElement('div');
    hudEl.id = 'stepvault-recorder-hud';
    hudEl.setAttribute('data-stepvault-hud', '1');
    Object.assign(hudEl.style, {
      position: 'fixed',
      bottom: '20px',
      right: '20px',
      zIndex: '2147483647',
      display: 'flex',
      alignItems: 'center',
      gap: '10px',
      padding: '9px 14px',
      borderRadius: '999px',
      background: '#0F1115',
      color: '#FFFFFF',
      border: '1px solid rgba(255,255,255,0.16)',
      boxShadow: '0 12px 32px rgba(0,0,0,0.28)',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      fontSize: '12.5px',
      fontWeight: '600',
      lineHeight: '1',
      userSelect: 'none'
    });
    hudEl.innerHTML = `
      <span id="sv-dot" style="width:8px;height:8px;border-radius:50%;background:#EF4444;display:inline-block"></span>
      <span id="sv-status">Recording · 0 steps</span>
      <button type="button" id="sv-pause" style="background:rgba(255,255,255,0.12);color:#fff;border:none;border-radius:999px;padding:5px 10px;font-size:11.5px;font-weight:600;cursor:pointer">Pause</button>
      <button type="button" id="sv-stop" style="background:#10B981;color:#06281E;border:none;border-radius:999px;padding:5px 11px;font-size:11.5px;font-weight:700;cursor:pointer">Done</button>
    `;
    document.body.appendChild(hudEl);
    hudEl.querySelector('#sv-pause').addEventListener('click', (ev) => {
      ev.stopPropagation();
      chrome.runtime.sendMessage({ type: 'SV_TOGGLE_PAUSE' });
    });
    hudEl.querySelector('#sv-stop').addEventListener('click', (ev) => {
      ev.stopPropagation();
      chrome.runtime.sendMessage({ type: 'SV_STOP' });
    });
    return hudEl;
  }

  function syncHud() {
    if (!isRecording) {
      if (hudEl) hudEl.remove();
      hudEl = null;
      return;
    }
    const el = ensureHud();
    const dot = el.querySelector('#sv-dot');
    const st = el.querySelector('#sv-status');
    const pauseBtn = el.querySelector('#sv-pause');
    if (dot) dot.style.background = isPaused ? '#94A3B8' : '#EF4444';
    if (st) st.textContent = isPaused ? `Paused · ${stepCount} steps` : `Recording · ${stepCount} ${stepCount === 1 ? 'step' : 'steps'}`;
    if (pauseBtn) pauseBtn.textContent = isPaused ? 'Resume' : 'Pause';
  }

  function sendCapture(actionText, clientX, clientY) {
    const now = Date.now();
    if (now - lastCaptureTs < 280) return;
    lastCaptureTs = now;

    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    const xPct = typeof clientX === 'number' ? Math.max(0, Math.min(1, clientX / vw)) : null;
    const yPct = typeof clientY === 'number' ? Math.max(0, Math.min(1, clientY / vh)) : null;
    const autoRedactions = detectSensitiveRedactions();

    if (hudEl) hudEl.style.visibility = 'hidden';
    requestAnimationFrame(() => {
      setTimeout(() => {
        chrome.runtime.sendMessage(
          {
            type: 'SV_CAPTURE_STEP',
            payload: { action: actionText, xPct, yPct, autoRedactions }
          },
          () => {
            if (hudEl) hudEl.style.visibility = 'visible';
          }
        );
      }, 35);
    });
  }

  document.addEventListener('click', (e) => {
    if (!isRecording || isPaused) return;
    if (hudEl && hudEl.contains(e.target)) return;
    const target = e.target.closest('button, a, input, select, textarea, [role="button"], [role="menuitem"], [role="tab"]') || e.target;
    sendCapture(describeElement(target), e.clientX, e.clientY);
  }, true);

  document.addEventListener('change', (e) => {
    if (!isRecording || isPaused) return;
    if (hudEl && hudEl.contains(e.target)) return;
    const el = e.target;
    if (!el || !['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) return;
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    const label = cleanLabel(el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || 'field');
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (el.tagName === 'SELECT') {
      const opt = el.options && el.selectedIndex >= 0 ? cleanLabel(el.options[el.selectedIndex].text) : '';
      sendCapture(opt ? `Select "${opt}" in "${label}"` : `Select option in "${label}"`, cx, cy);
    } else if (type === 'password' || SENSITIVE_NAME_RX.test(label)) {
      sendCapture(`Enter sensitive info in "${label}" (auto-blurred)`, cx, cy);
    } else if (type !== 'checkbox' && type !== 'radio') {
      sendCapture(`Type in "${label}"`, cx, cy);
    }
  }, true);

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'SV_HUD_SYNC') {
      isRecording = Boolean(msg.recording);
      isPaused = Boolean(msg.paused);
      stepCount = Number(msg.count || 0);
      syncHud();
    } else if (msg.type === 'SV_HUD_REMOVE') {
      isRecording = false;
      syncHud();
    }
  });
})();
