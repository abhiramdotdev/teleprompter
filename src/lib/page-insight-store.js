/**
 * PageInsightStore now proxies persistence to the background service worker so
 * insights live at the extension scope instead of the page scope.
 */

export const RETENTION_DAYS = 10;
export const RETENTION_WINDOW_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;

const MESSAGE_TYPE = 'INSIGHT_STORE';
const REQUEST_TIMEOUT_MS = 3000;

function sendToBackground(action, payload = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      console.error(`[PageInsightStore] ${action} timed out.`);
      resolve({ ok: false });
    }, REQUEST_TIMEOUT_MS);

    chrome.runtime.sendMessage({ type: MESSAGE_TYPE, action, payload }, (response) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeoutId);
      if (chrome.runtime.lastError) {
        console.error(`[PageInsightStore] ${action} error:`, chrome.runtime.lastError);
        resolve({ ok: false });
        return;
      }
      resolve(response || { ok: true });
    });
  });
}

export class PageInsightStore {
  async save(insight) {
    if (!insight || typeof insight !== 'object') {
      return { ok: false, error: 'invalid_insight' };
    }
    return sendToBackground('save', { insight });
  }

  async latest() {
    const response = await sendToBackground('latest');
    return response?.insight || null;
  }

  async list(limit = 20) {
    const response = await sendToBackground('list', { limit });
    return Array.isArray(response?.insights) ? response.insights : [];
  }

  async clear() {
    return sendToBackground('clear');
  }
}

export const pageInsightStore = new PageInsightStore();
