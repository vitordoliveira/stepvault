/**
 * StepVault — Local IndexedDB storage + License & Free-tier quota helpers.
 * 100% local-first: screenshots and SOP guides never leave the user's browser.
 */
(function (global) {
  const DB_NAME = 'stepvault_local_db';
  const DB_VERSION = 1;
  const STORE_GUIDES = 'guides';
  const FREE_EXPORTS_PER_MONTH = 3;
  // Replace with your live Gumroad product URLs once created
  const CHECKOUT_URLS = {
    monthly: 'https://symbionix.gumroad.com/l/stepvault-monthly',
    annual: 'https://symbionix.gumroad.com/l/stepvault-annual',
    lifetime: 'https://symbionix.gumroad.com/l/stepvault-lifetime'
  };
  const GUMROAD_PRODUCT_IDS = [
    'stepvault-monthly',
    'stepvault-annual',
    'stepvault-lifetime'
  ];

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_GUIDES)) {
          const store = db.createObjectStore(STORE_GUIDES, { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveGuide(guide) {
    const db = await openDb();
    const record = {
      ...guide,
      updatedAt: Date.now(),
      createdAt: guide.createdAt || Date.now()
    };
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_GUIDES, 'readwrite');
      tx.objectStore(STORE_GUIDES).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getGuide(id) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_GUIDES, 'readonly');
      const req = tx.objectStore(STORE_GUIDES).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function listGuides() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_GUIDES, 'readonly');
      const req = tx.objectStore(STORE_GUIDES).getAll();
      req.onsuccess = () => {
        const items = (req.result || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteGuide(id) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_GUIDES, 'readwrite');
      tx.objectStore(STORE_GUIDES).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  function currentMonthKey() {
    const d = new Date();
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  async function getAccountState() {
    const data = await chrome.storage.local.get(['sv_license', 'sv_exports']);
    const lic = data.sv_license || null;
    const isPro = Boolean(lic && lic.valid && (!lic.expiresAt || lic.expiresAt > Date.now()));
    const month = currentMonthKey();
    const exp = data.sv_exports && data.sv_exports.month === month ? data.sv_exports.count : 0;
    return {
      isPro,
      planLabel: isPro ? (lic.planLabel || 'Pro') : 'Free',
      licenseKeyMasked: lic && lic.key ? `${lic.key.slice(0, 6)}••••${lic.key.slice(-4)}` : '',
      exportsUsed: exp,
      exportsLimit: FREE_EXPORTS_PER_MONTH,
      exportsRemaining: isPro ? Infinity : Math.max(0, FREE_EXPORTS_PER_MONTH - exp)
    };
  }

  async function recordExportUsage() {
    const state = await getAccountState();
    if (state.isPro) return { allowed: true, isPro: true };
    if (state.exportsUsed >= FREE_EXPORTS_PER_MONTH) {
      return { allowed: false, isPro: false, remaining: 0 };
    }
    const month = currentMonthKey();
    const nextCount = state.exportsUsed + 1;
    await chrome.storage.local.set({ sv_exports: { month, count: nextCount } });
    return { allowed: true, isPro: false, remaining: Math.max(0, FREE_EXPORTS_PER_MONTH - nextCount) };
  }

  async function activateLicenseKey(rawKey) {
    const key = String(rawKey || '').trim();
    if (key.length < 8) {
      return { ok: false, error: 'Please enter a valid license key.' };
    }
    try {
      for (const productPermalink of GUMROAD_PRODUCT_IDS) {
        const res = await fetch('https://api.gumroad.com/v2/licenses/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: new URLSearchParams({
            product_permalink: productPermalink,
            license_key: key,
            increment_uses_count: 'false'
          })
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok && json && json.success && !(json.purchase && json.purchase.refunded) && !(json.purchase && json.purchase.chargebacked)) {
          const planLabel = (json.purchase && json.purchase.product_name) ? String(json.purchase.product_name) : 'StepVault Pro';
          const lic = {
            key,
            valid: true,
            planLabel,
            validatedAt: Date.now(),
            expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000
          };
          await chrome.storage.local.set({ sv_license: lic });
          return { ok: true, planLabel };
        }
      }
      return { ok: false, error: 'License key could not be verified. Check your Gumroad receipt email.' };
    } catch (_) {
      return { ok: false, error: 'Network error validating license key. Please try again.' };
    }
  }

  async function clearLicense() {
    await chrome.storage.local.remove('sv_license');
  }

  global.StepVaultStore = {
    FREE_EXPORTS_PER_MONTH,
    CHECKOUT_URLS,
    saveGuide,
    getGuide,
    listGuides,
    deleteGuide,
    getAccountState,
    recordExportUsage,
    activateLicenseKey,
    clearLicense
  };
})(typeof self !== 'undefined' ? self : window);
