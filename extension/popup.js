(async function () {
  const btnRecord = document.getElementById('btnRecord');
  const errBox = document.getElementById('errBox');
  const guideList = document.getElementById('guideList');
  const planPill = document.getElementById('planPill');
  const quotaText = document.getElementById('quotaText');
  const btnOpenVault = document.getElementById('btnOpenVault');
  const btnUpgrade = document.getElementById('btnUpgrade');

  let recState = { recording: false, paused: false, count: 0 };

  function showErr(msg) {
    if (!msg) { errBox.style.display = 'none'; return; }
    errBox.textContent = msg;
    errBox.style.display = 'block';
  }

  function renderRecordButton() {
    if (recState.recording) {
      btnRecord.className = 'btn stop';
      btnRecord.textContent = `Stop & Edit Guide (${recState.count} ${recState.count === 1 ? 'step' : 'steps'})`;
    } else {
      btnRecord.className = 'btn primary';
      btnRecord.textContent = 'Start Recording Guide';
    }
  }

  async function refresh() {
    const [state, account, guides] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'SV_GET_STATE' }).catch(() => ({ recording: false, count: 0 })),
      StepVaultStore.getAccountState(),
      StepVaultStore.listGuides().catch(() => [])
    ]);
    recState = state || { recording: false, count: 0 };
    renderRecordButton();

    if (account.isPro) {
      planPill.textContent = account.planLabel || 'Pro';
      planPill.className = 'pill pro';
      quotaText.textContent = 'Unlimited exports · White-label';
      btnUpgrade.textContent = 'License';
    } else {
      planPill.textContent = `Free · ${account.exportsRemaining}/${account.exportsLimit}`;
      planPill.className = 'pill';
      quotaText.textContent = `${account.exportsRemaining} of ${account.exportsLimit} free exports left`;
      btnUpgrade.textContent = 'Upgrade ($9/mo)';
    }

    if (!guides.length) {
      guideList.innerHTML = '<div class="empty">No local guides yet. Click "Start Recording Guide" on any tab.</div>';
      return;
    }

    guideList.innerHTML = '';
    guides.slice(0, 6).forEach((g) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'item';
      const stepsLen = Array.isArray(g.steps) ? g.steps.length : 0;
      const dateStr = new Date(g.updatedAt || g.createdAt || Date.now()).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      btn.innerHTML = `
        <div>
          <strong></strong>
          <span>${stepsLen} ${stepsLen === 1 ? 'step' : 'steps'} · ${dateStr}</span>
        </div>
        <span style="font-weight:600">Open →</span>
      `;
      btn.querySelector('strong').textContent = g.title || 'Untitled Guide';
      btn.addEventListener('click', () => {
        chrome.tabs.create({ url: chrome.runtime.getURL(`editor.html?id=${encodeURIComponent(g.id)}`) });
        window.close();
      });
      guideList.appendChild(btn);
    });
  }

  btnRecord.addEventListener('click', async () => {
    showErr('');
    if (recState.recording) {
      await chrome.runtime.sendMessage({ type: 'SV_STOP' });
      window.close();
      return;
    }
    const res = await chrome.runtime.sendMessage({ type: 'SV_START' });
    if (!res || !res.ok) {
      showErr((res && res.error) || 'Unable to start recording on this tab.');
      return;
    }
    window.close();
  });

  btnOpenVault.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('editor.html') });
    window.close();
  });

  btnUpgrade.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('editor.html?upgrade=1') });
    window.close();
  });

  await refresh();
})();
