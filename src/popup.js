import { RETENTION_DAYS } from './lib/page-insight-store.js';
import { RedactionManager } from './lib/redaction-manager.js';

const statusEl = document.getElementById('status');
const pageCountEl = document.getElementById('pageCount');
const questionCountEl = document.getElementById('questionCount');
const contextMetaEl = document.getElementById('contextMeta');
const questionsListEl = document.getElementById('questionList');

const redactionToggle = document.getElementById('redactionToggle');
const redactionInput = document.getElementById('redactionInput');
const addRedactionBtn = document.getElementById('addRedactionBtn');
const redactionList = document.getElementById('redactionList');

const redactionManager = new RedactionManager();

async function init() {
  try {
    updateStatus('Loading browsing context…', 'info');
    await redactionManager.init();
    await refreshContextSummary();
    updateRedactionUI();
    registerRedactionHandlers();
    updateStatus('Ready!', 'success');
  } catch (error) {
    console.error('Error initializing popup:', error);
    updateStatus(`Error: ${error.message}`, 'error');
  }
}

async function refreshContextSummary() {
  const data = await readStorage(['contextWindow', 'contextQuestionBank']);
  const windowMeta = data.contextWindow || {};
  const questions = Array.isArray(data.contextQuestionBank) ? data.contextQuestionBank : [];

  const pageCount = Number.isFinite(windowMeta.pageCount) ? windowMeta.pageCount : 0;

  pageCountEl.textContent = pageCount;
  questionCountEl.textContent = questions.length;
  renderQuestions(questions);

  if (contextMetaEl) {
    contextMetaEl.textContent = formatContextMeta(windowMeta, questions.length);
  }
}

function renderQuestions(questions) {
  questionsListEl.innerHTML = '';
  const items = Array.isArray(questions) ? questions.filter(Boolean) : [];

  if (items.length === 0) {
    questionsListEl.innerHTML = '<p class="text-xs text-gray-400">Browse a page to generate cross-site questions.</p>';
    return;
  }

  items.slice(0, 15).forEach((question) => {
    const row = document.createElement('div');
    row.className = 'question-item';
    row.textContent = question;
    questionsListEl.appendChild(row);
  });
}

function formatContextMeta(meta, questionCount) {
  const retentionDays = Number.isFinite(meta?.retentionDays) ? meta.retentionDays : RETENTION_DAYS;
  const pagesTracked = Number.isFinite(meta?.pageCount) ? meta.pageCount : 0;
  const updatedAt = Number.isFinite(meta?.updatedAt) ? meta.updatedAt : null;

  const windowLabel = `Tracked last ${retentionDays} day${retentionDays === 1 ? '' : 's'}`;
  const pagesLabel = `${pagesTracked} page${pagesTracked === 1 ? '' : 's'} stored`;
  const freshness = questionCount === 0 ? 'Waiting for context…' : formatUpdated(updatedAt);

  return `${windowLabel} • ${pagesLabel} • ${freshness}`;
}

function formatUpdated(timestamp) {
  if (!timestamp) {
    return 'Updated just now';
  }

  const delta = Date.now() - timestamp;
  if (delta < 30_000) {
    return 'Updated just now';
  }
  if (delta < 60_000) {
    return 'Updated less than a minute ago';
  }
  if (delta < 3_600_000) {
    const minutes = Math.round(delta / 60_000);
    return `Updated ${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  }

  const date = new Date(timestamp);
  return `Updated ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function registerRedactionHandlers() {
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
    redactionList.innerHTML = '<p class="text-xs text-gray-400">No redaction patterns added…</p>';
    return;
  }

  redactionList.innerHTML = '';

  patterns.forEach((pattern, index) => {
    const row = document.createElement('div');
    row.className = 'pattern-item';

    const label = document.createElement('span');
    label.textContent = pattern;

    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.textContent = '×';
    removeButton.setAttribute('aria-label', 'Remove pattern');

    removeButton.addEventListener('click', async () => {
      const removed = await redactionManager.removePattern(index);
      if (removed) {
        updateRedactionUI();
        notifyContentScripts({ type: 'REDACTION_PATTERNS_UPDATED' });
      }
    });

    row.appendChild(label);
    row.appendChild(removeButton);
    redactionList.appendChild(row);
  });
}

function updateStatus(message, type) {
  if (!statusEl) {
    return;
  }

  statusEl.textContent = message;

  switch (type) {
    case 'success':
      statusEl.className = 'mb-4 p-3 bg-green-50 border border-green-200 rounded text-sm text-green-700';
      break;
    case 'error':
      statusEl.className = 'mb-4 p-3 bg-red-50 border border-red-200 rounded text-sm text-red-700';
      break;
    default:
      statusEl.className = 'mb-4 p-3 bg-blue-50 border border-blue-200 rounded text-sm text-blue-700';
      break;
  }
}

async function notifyContentScripts(message) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      await chrome.tabs.sendMessage(tab.id, message);
    }
  } catch (error) {
    // Ignore errors when the content script is not available in the current tab.
  }
}

function readStorage(keys) {
  return new Promise((resolve) => {
    chrome.storage.local.get(keys, (result) => {
      if (chrome.runtime.lastError) {
        console.error('Storage error:', chrome.runtime.lastError);
        resolve({});
        return;
      }
      resolve(result || {});
    });
  });
}

init();
