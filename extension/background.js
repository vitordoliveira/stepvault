importScripts('storage.js');

let activeSession = null; // { guideId, tabId, title, startedAt, paused, steps: [] }

function makeGuideId() {
  return 'sv_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

function updateBadge() {
  if (!activeSession) {
    chrome.action.setBadgeText({ text: '' });
    return;
  }
  const text = activeSession.paused ? 'II' : String(activeSession.steps.length || 'REC');
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color: activeSession.paused ? '#64748B' : '#DC2626' });
}

async function injectRecorder(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js']
  });
}

async function startRecording(tab) {
  if (!tab || !tab.id) throw new Error('No active tab available.');
  if (!/^https?:\/\//i.test(tab.url || '')) {
    throw new Error('Open a standard web page (http/https) to record a guide.');
  }
  const host = (() => {
    try { return new URL(tab.url).hostname.replace(/^www\./, ''); } catch (_) { return 'Web App'; }
  })();
  activeSession = {
    guideId: makeGuideId(),
    tabId: tab.id,
    title: `How to use ${host}`,
    sourceHost: host,
    startedAt: Date.now(),
    paused: false,
    steps: []
  };
  updateBadge();
  await injectRecorder(tab.id);
  await chrome.tabs.sendMessage(tab.id, {
    type: 'SV_HUD_SYNC',
    recording: true,
    paused: false,
    count: 0
  }).catch(() => {});
  return { ok: true, guideId: activeSession.guideId };
}

async function captureStep(tabId, payload) {
  if (!activeSession || activeSession.paused || activeSession.tabId !== tabId) {
    return { ok: false };
  }
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) return { ok: false };

  let screenshot = '';
  try {
    screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  } catch (_) {
    screenshot = '';
  }

  const step = {
    id: 'st_' + Date.now().toString(36) + '_' + activeSession.steps.length,
    index: activeSession.steps.length + 1,
    action: String(payload.action || 'Click element').slice(0, 180),
    note: '',
    url: tab.url || '',
    pageTitle: tab.title || '',
    xPct: typeof payload.xPct === 'number' ? payload.xPct : null,
    yPct: typeof payload.yPct === 'number' ? payload.yPct : null,
    showHighlight: true,
    redactions: Array.isArray(payload.autoRedactions) ? payload.autoRedactions : [],
    screenshot,
    capturedAt: Date.now()
  };

  activeSession.steps.push(step);
  updateBadge();
  await chrome.tabs.sendMessage(tabId, {
    type: 'SV_HUD_SYNC',
    recording: true,
    paused: activeSession.paused,
    count: activeSession.steps.length
  }).catch(() => {});

  return { ok: true, count: activeSession.steps.length };
}

async function stopRecording(openEditor = true) {
  if (!activeSession) return { ok: false };
  const session = activeSession;
  activeSession = null;
  updateBadge();

  await chrome.tabs.sendMessage(session.tabId, { type: 'SV_HUD_REMOVE' }).catch(() => {});

  if (session.steps.length === 0) {
    return { ok: true, empty: true };
  }

  const guide = {
    id: session.guideId,
    title: session.title,
    intro: `Step-by-step guide recorded locally on ${session.sourceHost}.`,
    sourceHost: session.sourceHost,
    createdAt: session.startedAt,
    updatedAt: Date.now(),
    steps: session.steps
  };
  await StepVaultStore.saveGuide(guide);

  if (openEditor) {
    const editorUrl = chrome.runtime.getURL(`editor.html?id=${encodeURIComponent(guide.id)}`);
    await chrome.tabs.create({ url: editorUrl });
  }
  return { ok: true, guideId: guide.id, stepsCount: guide.steps.length };
}

// Re-inject HUD if the user navigates to another page within the same recorded tab
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!activeSession || activeSession.tabId !== tabId) return;
  if (changeInfo.status === 'complete' && /^https?:\/\//i.test(tab.url || '')) {
    injectRecorder(tabId)
      .then(() => chrome.tabs.sendMessage(tabId, {
        type: 'SV_HUD_SYNC',
        recording: true,
        paused: activeSession.paused,
        count: activeSession.steps.length
      }).catch(() => {}))
      .catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === 'SV_GET_STATE') {
        sendResponse({
          recording: Boolean(activeSession),
          paused: Boolean(activeSession && activeSession.paused),
          count: activeSession ? activeSession.steps.length : 0,
          tabId: activeSession ? activeSession.tabId : null
        });
        return;
      }
      if (msg.type === 'SV_START') {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        sendResponse(await startRecording(tab));
        return;
      }
      if (msg.type === 'SV_TOGGLE_PAUSE') {
        if (activeSession) {
          activeSession.paused = !activeSession.paused;
          updateBadge();
          await chrome.tabs.sendMessage(activeSession.tabId, {
            type: 'SV_HUD_SYNC',
            recording: true,
            paused: activeSession.paused,
            count: activeSession.steps.length
          }).catch(() => {});
        }
        sendResponse({ ok: true, paused: Boolean(activeSession && activeSession.paused) });
        return;
      }
      if (msg.type === 'SV_STOP') {
        sendResponse(await stopRecording(true));
        return;
      }
      if (msg.type === 'SV_CAPTURE_STEP') {
        const tabId = sender.tab ? sender.tab.id : (activeSession && activeSession.tabId);
        sendResponse(await captureStep(tabId, msg.payload || {}));
        return;
      }
      sendResponse({ ok: false });
    } catch (err) {
      sendResponse({ ok: false, error: err && err.message ? err.message : 'Unexpected error' });
    }
  })();
  return true;
});
