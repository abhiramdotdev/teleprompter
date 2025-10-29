import { HistoryManager } from './lib/history-manager.js';
import { RedactionManager } from './lib/redaction-manager.js';

const suggestionsContainer = document.getElementById('suggestions');
const suggestionsEmpty = document.getElementById('suggestionsEmpty');
const suggestionStatus = document.getElementById('suggestionStatus');
const historyCountEl = document.getElementById('historyCount');
const monthCountEl = document.getElementById('monthCount');
const redactionToggle = document.getElementById('redactionToggle');
const redactionInput = document.getElementById('redactionInput');
const addRedactionBtn = document.getElementById('addRedactionBtn');
const redactionList = document.getElementById('redactionList');

const historyManager = new HistoryManager();
const redactionManager = new RedactionManager();

async function init() {
  await Promise.all([initializeHistory(), initializeRedaction(), initializeSuggestions()]);
  chrome.storage.onChanged.addListener(handleStorageChange);
  registerUIHandlers();
}

async function initializeHistory() {
  try {
    const [allQueries, monthQueries] = await Promise.all([
      historyManager.getAllGoogleSearches(),
      historyManager.getSearchesFromLastMonth()
    ]);

    historyCountEl.textContent = allQueries.length;
    monthCountEl.textContent = monthQueries.length;
  } catch (error) {
    historyCountEl.textContent = '–';
    monthCountEl.textContent = '–';
    console.error('Error loading history stats:', error);
  }
}

async function initializeRedaction() {
  await redactionManager.init();
  updateRedactionUI();
}

async function initializeSuggestions() {
  const data = await getStorageValues(['latestSuggestions', 'latestSuggestionsMeta']);
  renderSuggestions(data.latestSuggestions || [], data.latestSuggestionsMeta?.updatedAt || null);
}

function registerUIHandlers() {
  redactionToggle.addEventListener('change', async () => {
    await redactionManager.setEnabled(redactionToggle.checked);
    updateRedactionUI();
    notifyContentScripts({ type: 'REDACTION_STATE_CHANGED', enabled: redactionToggle.checked });
  });

  addRedactionBtn.addEventListener('click', handleAddPattern);
  redactionInput.addEventListener('keypress', (event) => {
    if (event.key === 'Enter') {
      handleAddPattern();
    }
  });
}

async function handleAddPattern() {
  const pattern = redactionInput.value.trim();
  if (!pattern) {
    return;
  }

  const added = await redactionManager.addPattern(pattern);
  if (added) {
    redactionInput.value = '';
    updateRedactionUI();
    notifyContentScripts({ type: 'REDACTION_PATTERNS_UPDATED' });
  }
}

function updateRedactionUI() {
  const patterns = redactionManager.getPatterns();
  const enabled = redactionManager.getEnabled();

  redactionToggle.checked = enabled;

  if (patterns.length === 0) {
    redactionList.innerHTML = '<p class="empty-state">No patterns yet.</p>';
    return;
  }

  redactionList.innerHTML = patterns
    .map(
      (pattern, index) => `
        <div class="pattern-item">
          <span>${escapeHtml(pattern)}</span>
          <button type="button" data-index="${index}" aria-label="Remove pattern">×</button>
        </div>
      `
    )
    .join('');

  redactionList.querySelectorAll('button[data-index]').forEach((button) => {
    button.addEventListener('click', async (event) => {
      const index = Number(event.currentTarget.dataset.index);
      const removed = await redactionManager.removePattern(index);
      if (removed) {
        updateRedactionUI();
        notifyContentScripts({ type: 'REDACTION_PATTERNS_UPDATED' });
      }
    });
  });
}

function handleStorageChange(changes, areaName) {
  if (areaName !== 'local') {
    return;
  }

  if (changes.latestSuggestions || changes.latestSuggestionsMeta) {
    const suggestions = changes.latestSuggestions
      ? changes.latestSuggestions.newValue || []
      : readSuggestionsFromDataset();

    const updatedAt = changes.latestSuggestionsMeta
      ? changes.latestSuggestionsMeta.newValue?.updatedAt ?? null
      : readUpdatedAtFromDataset();

    renderSuggestions(suggestions, updatedAt);
  }
}

function renderSuggestions(suggestions, updatedAt) {
  suggestionsContainer.innerHTML = '';

  if (!Array.isArray(suggestions) || suggestions.length === 0) {
    suggestionsEmpty.style.display = 'block';
    suggestionsContainer.dataset.items = '[]';
    suggestionsContainer.dataset.updatedAt = '';
    suggestionStatus.textContent = 'Waiting for context…';
    return;
  }

  suggestionsEmpty.style.display = 'none';
  suggestionsContainer.dataset.items = JSON.stringify(suggestions);
  suggestionsContainer.dataset.updatedAt = updatedAt ? String(updatedAt) : '';

  suggestions.forEach((suggestion) => {
    const item = document.createElement('div');
    item.className = 'suggestion';
    item.textContent = suggestion;
    item.tabIndex = 0;
    item.addEventListener('click', () => applySuggestionToActiveTab(suggestion));
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        applySuggestionToActiveTab(suggestion);
      }
    });
    suggestionsContainer.appendChild(item);
  });

  suggestionStatus.textContent = formatUpdatedMessage(updatedAt);
}

function formatUpdatedMessage(timestamp) {
  if (!timestamp) {
    return 'Updated just now';
  }

  const diff = Date.now() - timestamp;
  if (diff < 30_000) {
    return 'Updated just now';
  }
  if (diff < 60_000) {
    return 'Updated less than a minute ago';
  }
  if (diff < 3_600_000) {
    const minutes = Math.round(diff / 60_000);
    return `Updated ${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  }

  const date = new Date(timestamp);
  return `Updated ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function readSuggestionsFromDataset() {
  try {
    return JSON.parse(suggestionsContainer.dataset.items || '[]');
  } catch (error) {
    return [];
  }
}

function readUpdatedAtFromDataset() {
  const raw = suggestionsContainer.dataset.updatedAt;
  if (!raw) {
    return null;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

async function notifyContentScripts(message) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await chrome.tabs.sendMessage(tab.id, message);
    }
  } catch (error) {
    // Ignore errors when the content script is not available.
  }
}

async function applySuggestionToActiveTab(suggestion) {
  const text = typeof suggestion === 'string' ? suggestion.trim() : '';
  if (!text) {
    return;
  }

  await notifyContentScripts({ type: 'APPLY_SUGGESTION', suggestion: text });
}

function getStorageValues(keys) {
  return new Promise((resolve) => {
    chrome.storage.local.get(keys, (result) => {
      if (chrome.runtime.lastError) {
        console.error('Storage error:', chrome.runtime.lastError);
        resolve({});
        return;
      }
      resolve(result);
    });
  });
}

function escapeHtml(value) {
  const text = String(value);
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

init();
