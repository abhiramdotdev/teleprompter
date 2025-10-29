/**
 * Background Service Worker
 * Handles message passing and background tasks for the extension
 */

import { HistoryManager } from './lib/history-manager.js';

const historyManager = new HistoryManager();
const SUPPORTED_HOSTS = [
  'chatgpt.com',
  'chat.openai.com',
  'www.perplexity.ai',
  'perplexity.ai',
  'claude.ai',
  'gemini.google.com'
];

const CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const DEFAULT_LIMITS = Object.freeze({ history: 40, bookmarks: 20, readingList: 20 });

const activityCache = {
  snapshot: null,
  timestamp: 0
};

function clearCaches() {
  activityCache.snapshot = null;
  activityCache.timestamp = 0;
}

function cacheIsFresh() {
  return Boolean(activityCache.snapshot) && Date.now() - activityCache.timestamp < CACHE_TTL;
}

function normalizeLimit(value, fallback) {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  const parsed = Math.max(0, Math.floor(value));
  return parsed > 0 ? parsed : fallback;
}

function resolveLimits(requested = {}) {
  return {
    history: normalizeLimit(requested.history, DEFAULT_LIMITS.history),
    bookmarks: normalizeLimit(requested.bookmarks, DEFAULT_LIMITS.bookmarks),
    readingList: normalizeLimit(requested.readingList, DEFAULT_LIMITS.readingList)
  };
}

async function getSnapshot(limits) {
  if (cacheIsFresh()) {
    return sliceSnapshot(activityCache.snapshot, limits);
  }

  const freshSnapshot = await historyManager.getActivitySnapshot(DEFAULT_LIMITS);
  activityCache.snapshot = freshSnapshot;
  activityCache.timestamp = Date.now();
  return sliceSnapshot(freshSnapshot, limits);
}

function sliceSnapshot(snapshot, limits) {
  const { history, bookmarks, readingList, generatedAt } = snapshot || {};

  return {
    history: Array.isArray(history) ? history.slice(0, limits.history) : [],
    bookmarks: Array.isArray(bookmarks) ? bookmarks.slice(0, limits.bookmarks) : [],
    readingList: Array.isArray(readingList) ? readingList.slice(0, limits.readingList) : [],
    generatedAt: generatedAt || Date.now()
  };
}

// Listen for messages from content scripts
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === 'GET_ACTIVITY_SNAPSHOT') {
    handleActivitySnapshotRequest(request, sendResponse);
    return true;
  }

  if (request.type === 'GET_HISTORY') {
    // Legacy support for older in-flight requests.
    handleLegacyHistoryRequest(request, sendResponse);
    return true;
  }

  if (request.type === 'CLEAR_CACHE') {
    clearCaches();
    sendResponse({ success: true });
    return true;
  }
});

chrome.runtime.onInstalled.addListener(() => {
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
});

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

/**
 * Handle activity snapshot requests with caching
 */
async function handleActivitySnapshotRequest(request, sendResponse) {
  try {
    const limits = resolveLimits(request.limits);
    const snapshot = await getSnapshot(limits);
    sendResponse({ success: true, data: snapshot, fromCache: cacheIsFresh() });
  } catch (error) {
    console.error('Error collecting activity snapshot:', error);
    sendResponse({ success: false, error: error.message });
  }
}

async function handleLegacyHistoryRequest(request, sendResponse) {
  try {
    const { action, limit } = request;

    if (action === 'getTopSearches') {
      const topSearches = await historyManager.getTopSearches(limit || 10);
      sendResponse({ success: true, data: topSearches, fromCache: false });
      return;
    }

    if (action === 'getAllGoogleSearches') {
      const allSearches = await historyManager.getAllGoogleSearches();
      sendResponse({ success: true, data: allSearches, fromCache: false });
      return;
    }

    if (action === 'getSearchesFromLastMonth') {
      const monthSearches = await historyManager.getSearchesFromLastMonth();
      sendResponse({ success: true, data: monthSearches, fromCache: false });
      return;
    }

    sendResponse({ success: false, error: 'Unknown history action' });
  } catch (error) {
    console.error('Legacy history request error:', error);
    sendResponse({ success: false, error: error.message });
  }
}

const clearListener = () => clearCaches();

if (chrome.history) {
  chrome.history.onVisitRemoved?.addListener(clearListener);
  chrome.history.onVisited?.addListener(clearListener);
}

if (chrome.bookmarks) {
  chrome.bookmarks.onCreated.addListener(clearListener);
  chrome.bookmarks.onRemoved.addListener(clearListener);
  chrome.bookmarks.onChanged.addListener(clearListener);
}

if (chrome.readingList) {
  chrome.readingList.onEntryAdded.addListener(clearListener);
  chrome.readingList.onEntryRemoved.addListener(clearListener);
  chrome.readingList.onEntryUpdated.addListener(clearListener);
}
