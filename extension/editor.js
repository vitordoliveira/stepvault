(async function () {
  const vaultList = document.getElementById('vaultList');
  const docMount = document.getElementById('docMount');
  const accountBadge = document.getElementById('accountBadge');
  const toastEl = document.getElementById('toast');
  const upgradeModal = document.getElementById('upgradeModal');
  const licenseInput = document.getElementById('licenseInput');
  const licenseMsg = document.getElementById('licenseMsg');

  document.getElementById('linkMonthly').href = StepVaultStore.CHECKOUT_URLS.monthly;
  document.getElementById('linkAnnual').href = StepVaultStore.CHECKOUT_URLS.annual;
  document.getElementById('linkLifetime').href = StepVaultStore.CHECKOUT_URLS.lifetime;

  let guides = [];
  let currentGuide = null;
  let account = null;
  let activeBlurStepId = null;

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.style.display = 'block';
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { toastEl.style.display = 'none'; }, 2400);
  }

  function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function slugify(s) {
    return String(s || 'stepvault-guide').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'stepvault-guide';
  }

  function openUpgradeModal() {
    upgradeModal.classList.add('open');
  }

  function closeUpgradeModal() {
    upgradeModal.classList.remove('open');
  }

  async function refreshAccount() {
    account = await StepVaultStore.getAccountState();
    if (account.isPro) {
      accountBadge.textContent = `${account.planLabel} · Unlimited`;
      accountBadge.className = 'badge pro';
    } else {
      accountBadge.textContent = `Free · ${account.exportsRemaining}/${account.exportsLimit} exports left`;
      accountBadge.className = 'badge';
    }
  }

  async function persistCurrent() {
    if (!currentGuide) return;
    currentGuide.steps.forEach((s, i) => { s.index = i + 1; });
    await StepVaultStore.saveGuide(currentGuide);
    await renderVaultList();
  }

  function pixelateRect(ctx, x, y, w, h) {
    if (w < 4 || h < 4) return;
    const block = Math.max(8, Math.round(Math.min(w, h) / 6));
    const sx = Math.max(0, Math.floor(x));
    const sy = Math.max(0, Math.floor(y));
    const sw = Math.min(ctx.canvas.width - sx, Math.ceil(w));
    const sh = Math.min(ctx.canvas.height - sy, Math.ceil(h));
    if (sw <= 0 || sh <= 0) return;

    const imgData = ctx.getImageData(sx, sy, sw, sh);
    const d = imgData.data;
    for (let py = 0; py < sh; py += block) {
      for (let px = 0; px < sw; px += block) {
        const idx = (py * sw + px) * 4;
        const r = d[idx], g = d[idx + 1], b = d[idx + 2], a = d[idx + 3];
        for (let dy = 0; dy < block && py + dy < sh; dy++) {
          for (let dx = 0; dx < block && px + dx < sw; dx++) {
            const o = ((py + dy) * sw + (px + dx)) * 4;
            d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = a;
          }
        }
      }
    }
    ctx.putImageData(imgData, sx, sy);
    ctx.strokeStyle = 'rgba(17, 19, 21, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(sx, sy, sw, sh);
  }

  function renderStepCanvas(canvas, step, draftRect) {
    return new Promise((resolve) => {
      if (!step.screenshot) {
        canvas.width = 900;
        canvas.height = 240;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#F1F1ED';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#646A73';
        ctx.font = '600 18px sans-serif';
        ctx.fillText('No screenshot captured for this step', 32, 125);
        resolve(canvas.toDataURL('image/png'));
        return;
      }
      const img = new Image();
      img.onload = () => {
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);

        const reds = Array.isArray(step.redactions) ? step.redactions : [];
        for (const r of reds) {
          pixelateRect(ctx, r.xPct * canvas.width, r.yPct * canvas.height, r.wPct * canvas.width, r.hPct * canvas.height);
        }

        if (draftRect) {
          ctx.fillStyle = 'rgba(15, 118, 110, 0.22)';
          ctx.strokeStyle = '#0F766E';
          ctx.lineWidth = 3;
          ctx.fillRect(draftRect.xPct * canvas.width, draftRect.yPct * canvas.height, draftRect.wPct * canvas.width, draftRect.hPct * canvas.height);
          ctx.strokeRect(draftRect.xPct * canvas.width, draftRect.yPct * canvas.height, draftRect.wPct * canvas.width, draftRect.hPct * canvas.height);
        }

        if (step.showHighlight !== false && typeof step.xPct === 'number' && typeof step.yPct === 'number') {
          const cx = step.xPct * canvas.width;
          const cy = step.yPct * canvas.height;
          const rad = Math.max(18, Math.round(canvas.width * 0.018));
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(220, 38, 38, 0.18)';
          ctx.fill();
          ctx.lineWidth = Math.max(3, Math.round(canvas.width * 0.0035));
          ctx.strokeStyle = '#DC2626';
          ctx.stroke();
        }
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = step.screenshot;
    });
  }

  async function renderVaultList() {
    guides = await StepVaultStore.listGuides();
    vaultList.innerHTML = '';
    if (!guides.length) {
      vaultList.innerHTML = '<div style="font-size:12px;color:var(--muted);padding:8px 4px">No guides recorded yet.</div>';
      return;
    }
    guides.forEach((g) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vault-item' + (currentGuide && currentGuide.id === g.id ? ' active' : '');
      const count = Array.isArray(g.steps) ? g.steps.length : 0;
      btn.innerHTML = `<strong></strong><span>${count} ${count === 1 ? 'step' : 'steps'}</span>`;
      btn.querySelector('strong').textContent = g.title || 'Untitled Guide';
      btn.addEventListener('click', () => {
        currentGuide = g;
        activeBlurStepId = null;
        renderVaultList();
        renderEditor();
      });
      vaultList.appendChild(btn);
    });
  }

  function renderEditor() {
    if (!currentGuide) {
      docMount.innerHTML = `
        <div class="empty-state">
          <strong style="font-size:17px;color:var(--ink)">Your Local StepVault is empty</strong>
          <p>Click the StepVault extension icon on any web page and press <b>Start Recording Guide</b>. All screenshots stay 100% local in your browser.</p>
        </div>`;
      return;
    }

    docMount.innerHTML = `
      <div class="doc-head">
        <input class="title-in" id="guideTitleIn" value="${esc(currentGuide.title)}" placeholder="Guide title">
        <textarea class="intro-in" id="guideIntroIn" rows="2" placeholder="Add a short summary for your team or client...">${esc(currentGuide.intro || '')}</textarea>
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--muted);padding-top:4px;border-top:1px solid var(--line)">
          <span>${currentGuide.steps.length} steps · Stored locally in IndexedDB</span>
          <button type="button" class="sm-btn danger" id="btnDeleteGuide">Delete guide</button>
        </div>
      </div>
      <div id="stepsWrap" style="display:grid;gap:18px"></div>
      ${account && !account.isPro ? '<div class="viral-footer">Created locally with <b>StepVault</b> — private step-by-step SOP recorder for Chrome</div>' : ''}
    `;

    document.getElementById('guideTitleIn').addEventListener('input', (e) => {
      currentGuide.title = e.target.value;
      persistCurrent();
    });
    document.getElementById('guideIntroIn').addEventListener('input', (e) => {
      currentGuide.intro = e.target.value;
      persistCurrent();
    });
    document.getElementById('btnDeleteGuide').addEventListener('click', async () => {
      await StepVaultStore.deleteGuide(currentGuide.id);
      guides = await StepVaultStore.listGuides();
      currentGuide = guides[0] || null;
      await renderVaultList();
      renderEditor();
      showToast('Guide deleted from local vault');
    });

    const stepsWrap = document.getElementById('stepsWrap');
    currentGuide.steps.forEach((step, idx) => {
      const card = document.createElement('article');
      card.className = 'step-card';
      const blurActive = activeBlurStepId === step.id;
      const redCount = Array.isArray(step.redactions) ? step.redactions.length : 0;

      card.innerHTML = `
        <div class="step-top">
          <div class="step-left">
            <span class="step-num">${idx + 1}</span>
            <input class="step-title-in" value="${esc(step.action)}" placeholder="Describe this step">
          </div>
          <div class="step-tools">
            <button type="button" class="sm-btn ${blurActive ? 'active' : ''}" data-act="blur">${blurActive ? 'Drawing Blur...' : 'Blur Region'}</button>
            ${redCount ? `<button type="button" class="sm-btn" data-act="clear-blur">Clear Blurs (${redCount})</button>` : ''}
            <button type="button" class="sm-btn" data-act="toggle-hl">${step.showHighlight !== false ? 'Hide Ring' : 'Show Ring'}</button>
            ${idx > 0 ? '<button type="button" class="sm-btn" data-act="up">↑</button>' : ''}
            ${idx < currentGuide.steps.length - 1 ? '<button type="button" class="sm-btn" data-act="down">↓</button>' : ''}
            <button type="button" class="sm-btn danger" data-act="del">Remove</button>
          </div>
        </div>
        ${blurActive ? '<div class="blur-hint">Click and drag anywhere on the screenshot below to permanently pixelate sensitive data.</div>' : ''}
        <div class="canvas-wrap ${blurActive ? 'blur-mode' : ''}"><canvas></canvas></div>
        <input class="note-in" value="${esc(step.note || '')}" placeholder="Optional note or tip for this step...">
      `;

      const canvas = card.querySelector('canvas');
      renderStepCanvas(canvas, step);

      card.querySelector('.step-title-in').addEventListener('input', (e) => {
        step.action = e.target.value;
        persistCurrent();
      });
      card.querySelector('.note-in').addEventListener('input', (e) => {
        step.note = e.target.value;
        persistCurrent();
      });

      // Interactive drag-to-blur on screenshot canvas
      let dragStart = null;
      canvas.addEventListener('mousedown', (e) => {
        if (activeBlurStepId !== step.id) return;
        const r = canvas.getBoundingClientRect();
        dragStart = {
          xPct: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
          yPct: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))
        };
      });
      canvas.addEventListener('mousemove', (e) => {
        if (!dragStart || activeBlurStepId !== step.id) return;
        const r = canvas.getBoundingClientRect();
        const cx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
        const cy = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
        renderStepCanvas(canvas, step, {
          xPct: Math.min(dragStart.xPct, cx),
          yPct: Math.min(dragStart.yPct, cy),
          wPct: Math.abs(cx - dragStart.xPct),
          hPct: Math.abs(cy - dragStart.yPct)
        });
      });
      window.addEventListener('mouseup', (e) => {
        if (!dragStart || activeBlurStepId !== step.id) return;
        const r = canvas.getBoundingClientRect();
        const cx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
        const cy = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
        const rect = {
          xPct: Math.min(dragStart.xPct, cx),
          yPct: Math.min(dragStart.yPct, cy),
          wPct: Math.abs(cx - dragStart.xPct),
          hPct: Math.abs(cy - dragStart.yPct)
        };
        dragStart = null;
        if (rect.wPct > 0.01 && rect.hPct > 0.01) {
          step.redactions = Array.isArray(step.redactions) ? step.redactions : [];
          step.redactions.push(rect);
          persistCurrent();
          renderEditor();
          showToast('Region permanently blurred');
        } else {
          renderStepCanvas(canvas, step);
        }
      });

      card.querySelectorAll('[data-act]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const act = btn.dataset.act;
          if (act === 'blur') {
            activeBlurStepId = activeBlurStepId === step.id ? null : step.id;
            renderEditor();
          } else if (act === 'clear-blur') {
            step.redactions = [];
            await persistCurrent();
            renderEditor();
          } else if (act === 'toggle-hl') {
            step.showHighlight = step.showHighlight === false;
            await persistCurrent();
            renderEditor();
          } else if (act === 'up' && idx > 0) {
            [currentGuide.steps[idx - 1], currentGuide.steps[idx]] = [currentGuide.steps[idx], currentGuide.steps[idx - 1]];
            await persistCurrent();
            renderEditor();
          } else if (act === 'down' && idx < currentGuide.steps.length - 1) {
            [currentGuide.steps[idx + 1], currentGuide.steps[idx]] = [currentGuide.steps[idx], currentGuide.steps[idx + 1]];
            await persistCurrent();
            renderEditor();
          } else if (act === 'del') {
            currentGuide.steps.splice(idx, 1);
            await persistCurrent();
            renderEditor();
          }
        });
      });

      stepsWrap.appendChild(card);
    });
  }

  async function checkExportGate() {
    const res = await StepVaultStore.recordExportUsage();
    await refreshAccount();
    if (!res.allowed) {
      openUpgradeModal();
      showToast('Free limit reached (3 exports/month) — upgrade to Pro');
      return false;
    }
    return true;
  }

  function buildMarkdown(isPro) {
    const lines = [`# ${currentGuide.title || 'Step-by-Step Guide'}`, ''];
    if (currentGuide.intro) lines.push(currentGuide.intro, '');
    currentGuide.steps.forEach((s, i) => {
      lines.push(`## ${i + 1}. ${s.action}`);
      if (s.note) lines.push('', s.note);
      if (s.url) lines.push('', `> Page: ${s.url}`);
      lines.push('');
    });
    if (!isPro) {
      lines.push('---', '*Created locally with StepVault — private SOP recorder for Chrome*');
    }
    return lines.join('\n');
  }

  async function buildStandaloneHtml(isPro) {
    const baked = [];
    for (const step of currentGuide.steps) {
      const off = document.createElement('canvas');
      const dataUrl = await renderStepCanvas(off, step);
      baked.push({ step, dataUrl });
    }
    const itemsHtml = baked.map(({ step, dataUrl }, i) => `
      <section style="background:#fff;border:1px solid #E5E5E0;border-radius:10px;padding:20px;margin-bottom:18px;page-break-inside:avoid">
        <h2 style="font-size:17px;margin:0 0 12px">${i + 1}. ${esc(step.action)}</h2>
        ${step.note ? `<p style="margin:0 0 12px;color:#555;font-size:14px">${esc(step.note)}</p>` : ''}
        <img src="${dataUrl}" alt="Step ${i + 1}" style="width:100%;border-radius:8px;border:1px solid #E5E5E0;display:block">
      </section>`).join('');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(currentGuide.title)}</title></head>
      <body style="margin:0;padding:36px 20px;background:#F7F7F5;color:#111315;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
        <div style="max-width:860px;margin:0 auto">
          <h1 style="font-size:28px;letter-spacing:-.03em;margin:0 0 8px">${esc(currentGuide.title)}</h1>
          ${currentGuide.intro ? `<p style="color:#646A73;margin:0 0 24px;font-size:15px">${esc(currentGuide.intro)}</p>` : ''}
          ${itemsHtml}
          ${!isPro ? '<p style="text-align:center;color:#646A73;font-size:12px;margin-top:24px">Created locally with <b>StepVault</b> — private step-by-step SOP recorder for Chrome</p>' : ''}
        </div>
      </body></html>`;
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  document.getElementById('btnCopyMd').addEventListener('click', async () => {
    if (!currentGuide) return;
    if (!(await checkExportGate())) return;
    await navigator.clipboard.writeText(buildMarkdown(account.isPro));
    showToast('Markdown copied to clipboard');
  });

  document.getElementById('btnExportMd').addEventListener('click', async () => {
    if (!currentGuide) return;
    if (!(await checkExportGate())) return;
    downloadFile(`${slugify(currentGuide.title)}.md`, buildMarkdown(account.isPro), 'text/markdown;charset=utf-8');
    showToast('Markdown downloaded');
  });

  document.getElementById('btnExportHtml').addEventListener('click', async () => {
    if (!currentGuide) return;
    if (!(await checkExportGate())) return;
    const html = await buildStandaloneHtml(account.isPro);
    downloadFile(`${slugify(currentGuide.title)}.html`, html, 'text/html;charset=utf-8');
    showToast('Standalone HTML downloaded');
  });

  document.getElementById('btnExportPdf').addEventListener('click', async () => {
    if (!currentGuide) return;
    if (!(await checkExportGate())) return;
    activeBlurStepId = null;
    renderEditor();
    setTimeout(() => window.print(), 180);
  });

  document.getElementById('btnOpenUpgrade').addEventListener('click', openUpgradeModal);
  document.getElementById('btnCloseModal').addEventListener('click', closeUpgradeModal);
  upgradeModal.addEventListener('click', (e) => { if (e.target === upgradeModal) closeUpgradeModal(); });

  document.getElementById('btnActivateKey').addEventListener('click', async () => {
    licenseMsg.textContent = 'Validating license key...';
    const res = await StepVaultStore.activateLicenseKey(licenseInput.value);
    if (res.ok) {
      await refreshAccount();
      renderEditor();
      licenseMsg.textContent = `Activated (${res.planLabel})! Unlimited exports unlocked.`;
      showToast('StepVault Pro activated');
      setTimeout(closeUpgradeModal, 900);
    } else {
      licenseMsg.textContent = res.error;
    }
  });

  await refreshAccount();
  guides = await StepVaultStore.listGuides();
  const params = new URLSearchParams(location.search);
  const reqId = params.get('id');
  currentGuide = (reqId && guides.find((g) => g.id === reqId)) || guides[0] || null;
  await renderVaultList();
  renderEditor();
  if (params.get('upgrade') === '1') openUpgradeModal();
})();
