/**
 * Background Service Worker
 * Coordinates extension-wide state, side panel behavior, and global insight storage.
 */

import { RETENTION_DAYS, RETENTION_WINDOW_MS } from './lib/page-insight-store.js';
import { dedupeQuestions } from './lib/question-utils.js';

const SUPPORTED_HOSTS = [
  'chatgpt.com',
  'chat.openai.com',
  'www.perplexity.ai',
  'perplexity.ai',
  'claude.ai',
  'gemini.google.com'
];

const SUGGESTION_STORAGE_KEYS = Object.freeze([
  'cachedSuggestions',
  'cacheTimestamp',
  'latestSuggestions',
  'latestSuggestionsMeta'
]);

const INSIGHTS_STORAGE_KEY = 'extensionPageInsights';
const MAX_INSIGHTS = 60;

let insightsCache = null;
let cacheLoading = null;

function clearSuggestionStorage(reason) {
  chrome.storage?.local?.remove(SUGGESTION_STORAGE_KEYS, () => {
    if (chrome.runtime?.lastError) {
      console.error('[Background] Failed clearing suggestion storage:', chrome.runtime.lastError);
      return;
    }
    console.info(`[Background] Cleared suggestion storage (${reason}).`);
  });
}

async function loadInsights() {
  if (Array.isArray(insightsCache)) {
    return insightsCache;
  }
  if (cacheLoading) {
    return cacheLoading;
  }

  cacheLoading = readInsightsFromStorage()
    .then((stored) => sanitizeAndPruneInsights(Array.isArray(stored) ? stored : []))
    .then(async (pruned) => {
      insightsCache = pruned;
      await persistInsights(pruned);
      await updateSharedStorage(pruned);
      return pruned;
    })
    .catch((error) => {
      console.error('[Background] Failed loading insights cache:', error);
      insightsCache = [];
      return insightsCache;
    })
    .finally(() => {
      cacheLoading = null;
    });

  return cacheLoading;
}

function readInsightsFromStorage() {
  return new Promise((resolve) => {
    chrome.storage?.local?.get([INSIGHTS_STORAGE_KEY], (result) => {
      if (chrome.runtime?.lastError) {
        console.error('[Background] Failed reading insight storage:', chrome.runtime.lastError);
        resolve([]);
        return;
      }
      resolve(result?.[INSIGHTS_STORAGE_KEY] || []);
    });
  });
}

function persistInsights(insights) {
  return new Promise((resolve) => {
    chrome.storage?.local?.set({ [INSIGHTS_STORAGE_KEY]: insights }, () => {
      if (chrome.runtime?.lastError) {
        console.error('[Background] Failed writing insight storage:', chrome.runtime.lastError);
      }
      resolve();
    });
  });
}

function sanitizeAndPruneInsights(items) {
  const now = Date.now();
  const cutoff = now - RETENTION_WINDOW_MS;
  const seenUrls = new Set();

  const sanitized = [];

  items
    .map((item) => sanitizeInsight(item))
    .filter(Boolean)
    .sort((a, b) => (b.capturedAt || 0) - (a.capturedAt || 0))
    .forEach((item) => {
      if (item.capturedAt < cutoff) {
        return;
      }
      const urlKey = item.url || '';
      if (urlKey && seenUrls.has(urlKey)) {
        return;
      }
      if (urlKey) {
        seenUrls.add(urlKey);
      }
      sanitized.push(item);
    });

  return sanitized.slice(0, MAX_INSIGHTS);
}

function sanitizeInsight(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const capturedAt = Number.isFinite(raw.capturedAt) ? raw.capturedAt : Date.now();
  const summary = typeof raw.summary === 'string' ? raw.summary.trim().slice(0, 2000) : '';
  const category = typeof raw.category === 'string' ? raw.category.trim().slice(0, 120) : '';
  const sourceExcerpt = typeof raw.sourceExcerpt === 'string' ? raw.sourceExcerpt.slice(0, 4000) : '';
  const selection = typeof raw.selection === 'object' && raw.selection !== null ? raw.selection : null;

  const entities = Array.isArray(raw.entities)
    ? raw.entities
        .slice(0, 6)
        .map((entity) => {
          if (!entity || typeof entity !== 'object') {
            return null;
          }
          const name = typeof entity.name === 'string' ? entity.name.trim().slice(0, 120) : '';
          if (!name) {
            return null;
          }
          const meaning = typeof entity.meaning === 'string' ? entity.meaning.trim().slice(0, 200) : '';
          return { name, meaning };
        })
        .filter(Boolean)
    : [];

  const rawFollowUpCount = Array.isArray(raw.followUps) ? raw.followUps.length : 0;
  const followUps = dedupeQuestions(Array.isArray(raw.followUps) ? raw.followUps : [], 8);

  console.info('[Background] sanitizeInsight follow-ups', {
    rawCount: rawFollowUpCount,
    afterDedupeCount: followUps.length,
    samples: followUps.slice(0, 3)
  });

  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 200) : '';
  const url = typeof raw.url === 'string' ? raw.url.trim() : '';

  if (!url && !title && !summary) {
    return null;
  }

  return {
    url,
    title,
    capturedAt,
    summary,
    entities,
    category,
    followUps,
    sourceExcerpt,
    selection
  };
}

function buildQuestionBank(insights) {
  const questions = [];
  insights.forEach((insight) => {
    const followUps = Array.isArray(insight?.followUps) ? insight.followUps : [];
    followUps.forEach((question) => {
      questions.push(question);
    });
  });
  return dedupeQuestions(questions, 40);
}

async function updateSharedStorage(insights) {
  const latest = insights[0] || null;
  const recent = insights.slice(0, 20);
  const questionBank = buildQuestionBank(recent);

  console.info('[Background] Updating shared storage', {
    insightCount: insights.length,
    latestUrl: latest?.url,
    latestSummary: latest?.summary?.slice(0, 100),
    latestFollowUps: latest?.followUps?.length || 0,
    questionBankSize: questionBank.length,
    questionBankSamples: questionBank.slice(0, 3)
  });

  return new Promise((resolve) => {
    chrome.storage?.local?.set(
      {
        latestPageInsight: latest,
        recentPageInsights: recent,
        contextQuestionBank: questionBank,
        contextWindow: {
          retentionDays: RETENTION_DAYS,
          updatedAt: Date.now(),
          pageCount: insights.length
        }
      },
      () => {
        if (chrome.runtime?.lastError) {
          console.error('[Background] Failed updating shared context storage:', chrome.runtime.lastError);
        } else {
          console.info('[Background] Successfully updated shared storage');
        }
        resolve();
      }
    );
  });
}

async function handleInsightAction(action, payload = {}) {
  switch (action) {
    case 'save':
      return handleSaveInsight(payload?.insight);
    case 'list':
      return handleListInsights(payload?.limit);
    case 'latest':
      return handleLatestInsight();
    case 'clear':
      return handleClearInsights();
    default:
      return { ok: false, error: 'unknown_action' };
  }
}

async function handleSaveInsight(rawInsight) {
  console.info('[Background] Received insight save request', {
    url: rawInsight?.url,
    hasSummary: !!rawInsight?.summary,
    hasEntities: Array.isArray(rawInsight?.entities) && rawInsight.entities.length > 0,
    hasFollowUps: Array.isArray(rawInsight?.followUps) && rawInsight.followUps.length > 0,
    followUpCount: Array.isArray(rawInsight?.followUps) ? rawInsight.followUps.length : 0,
    followUpSamples: Array.isArray(rawInsight?.followUps) ? rawInsight.followUps.slice(0, 3) : []
  });

  const sanitized = sanitizeInsight(rawInsight);
  if (!sanitized) {
    console.error('[Background] Insight sanitization failed');
    return { ok: false, error: 'invalid_insight' };
  }

  console.info('[Background] Sanitized insight', {
    url: sanitized.url,
    followUpCount: sanitized.followUps?.length || 0,
    followUpSamples: sanitized.followUps?.slice(0, 3)
  });

  const existing = await loadInsights();
  const cutoff = Date.now() - RETENTION_WINDOW_MS;
  const filtered = existing.filter((item) => item.url !== sanitized.url && item.capturedAt >= cutoff);
  filtered.unshift(sanitized);
  const trimmed = filtered.slice(0, MAX_INSIGHTS);

  insightsCache = trimmed;
  await persistInsights(trimmed);
  await updateSharedStorage(trimmed);

  console.info('[Background] Successfully saved insight', {
    totalInsights: trimmed.length,
    latestUrl: sanitized.url
  });

  return { ok: true, insight: sanitized };
}

async function handleListInsights(limit = 20) {
  const insights = await loadInsights();
  const capped = Math.max(1, Math.min(limit, MAX_INSIGHTS));
  return { ok: true, insights: insights.slice(0, capped) };
}

async function handleLatestInsight() {
  const insights = await loadInsights();
  return { ok: true, insight: insights[0] || null };
}

async function handleClearInsights() {
  insightsCache = [];
  await persistInsights([]);
  await updateSharedStorage([]);
  return { ok: true };
}

void loadInsights();

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request?.type === 'INSIGHT_STORE') {
    handleInsightAction(request.action, request.payload)
      .then((result) => {
        sendResponse(result);
      })
      .catch((error) => {
        console.error('[Background] Insight action failed:', error);
        sendResponse({ ok: false, error: 'internal_error' });
      });
    return true;
  }

  if (request.type === 'CLEAR_CACHE') {
    chrome.storage?.local?.remove(SUGGESTION_STORAGE_KEYS, () => {
      if (chrome.runtime?.lastError) {
        console.error('[Background] CLEAR_CACHE error:', chrome.runtime.lastError);
        sendResponse({ success: false, error: chrome.runtime.lastError.message });
        return;
      }
      console.info('[Background] Cleared cached suggestions via message request.');
      sendResponse({ success: true });
    });
    return true;
  }

  return undefined;
});

chrome.runtime.onInstalled.addListener((details) => {
  clearSuggestionStorage(`onInstalled:${details?.reason || 'unknown'}`);

  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
});

if (chrome.runtime?.onStartup) {
  chrome.runtime.onStartup.addListener(() => {
    clearSuggestionStorage('onStartup');
  });
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url && changeInfo.status !== 'complete') {
    return;
  }

  const urlToCheck = changeInfo.url || tab?.url;
  if (!urlToCheck || !chrome.sidePanel?.setOptions) {
    return;
  }

  let hostname = '';
  try {
    hostname = new URL(urlToCheck).hostname;
  } catch (error) {
    return;
  }

  const enabled = SUPPORTED_HOSTS.includes(hostname);
  const options = enabled
    ? { tabId, path: 'src/sidepanel.html', enabled: true }
    : { tabId, enabled: false };

  chrome.sidePanel.setOptions(options).catch(() => {});
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'open-side-panel' || !chrome.sidePanel?.open) {
    return;
  }

  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const targetWindowId = activeTab?.windowId;
    await chrome.sidePanel.open(targetWindowId ? { windowId: targetWindowId } : {});
  } catch (error) {
    console.error('Failed to open side panel:', error);
  }
});
