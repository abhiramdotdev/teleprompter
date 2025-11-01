import { RETENTION_DAYS } from './lib/page-insight-store.js';
import { RedactionManager } from './lib/redaction-manager.js';

const suggestionsContainer = document.getElementById('suggestions');
const suggestionsEmpty = document.getElementById('suggestionsEmpty');
const suggestionStatus = document.getElementById('suggestionStatus');
const refreshSuggestionsBtn = document.getElementById('refreshSuggestionsBtn');
const clearCacheBtn = document.getElementById('clearCacheBtn');
const modelSectionEl = document.getElementById('modelSection');
const modelStatusEl = document.getElementById('modelStatus');
const modelDownloadBtn = document.getElementById('modelDownloadBtn');
const modelProgressEl = document.getElementById('modelProgress');
const modelProgressBarEl = document.getElementById('modelProgressBar');
const modelProgressLabelEl = document.getElementById('modelProgressLabel');
const redactionToggle = document.getElementById('redactionToggle');
const redactionInput = document.getElementById('redactionInput');
const addRedactionBtn = document.getElementById('addRedactionBtn');
const redactionList = document.getElementById('redactionList');
const undoRedactionBtn = document.getElementById('undoRedactionBtn');
const undoStatus = document.getElementById('undoStatus');
const fileUpload = document.getElementById('fileUpload');
const uploadFileBtn = document.getElementById('uploadFileBtn');
const fileStatus = document.getElementById('fileStatus');
const debounceTimeInput = document.getElementById('debounceTime');
const cacheValidityInput = document.getElementById('cacheValidity');
const maxSuggestionsInput = document.getElementById('maxSuggestions');
const saveSettingsBtn = document.getElementById('saveSettingsBtn');
const settingsStatus = document.getElementById('settingsStatus');

const redactionManager = new RedactionManager();
let modelApiConfig = null;
let modelDownloadInProgress = false;

console.log('[Sidepanel] Script loaded');
console.log('[Sidepanel] DOM ready state:', document.readyState);

async function init() {
  console.log('[Sidepanel] Init starting...');
  await Promise.all([
    initializeRedaction(),
    initializeSuggestions(),
    initializeModelDownload(),
    initializeSettings()
  ]);
  console.log('[Sidepanel] Initialization complete, registering handlers...');
  chrome.storage.onChanged.addListener(handleStorageChange);
  registerUIHandlers();
  console.log('[Sidepanel] All handlers registered');
}

async function initializeRedaction() {
  await redactionManager.init();
  updateRedactionUI();
}

async function initializeSuggestions() {
  const data = await getStorageValues(['latestSuggestions', 'latestSuggestionsMeta', 'contextQuestionBank', 'contextWindow']);
  
  // Merge suggestions and context questions
  const suggestions = data.latestSuggestions || [];
  const contextQuestions = data.contextQuestionBank || [];
  
  renderSuggestions(suggestions, contextQuestions, data.latestSuggestionsMeta?.updatedAt || null);
}

async function initializeContextQuestions() {
  // This function is no longer needed as we merged the display
  // Keeping it as a no-op for backwards compatibility
}

async function initializeSettings() {
  const data = await getStorageValues(['debounceTime', 'cacheValidity', 'maxSuggestions']);
  
  if (debounceTimeInput) {
    debounceTimeInput.value = data.debounceTime || 500;
  }
  if (cacheValidityInput) {
    cacheValidityInput.value = data.cacheValidity || 2;
  }
  if (maxSuggestionsInput) {
    maxSuggestionsInput.value = data.maxSuggestions || 5;
  }
}

async function initializeModelDownload() {
  hideModelSection();

  if (!modelStatusEl || !modelDownloadBtn) {
    return;
  }

  modelApiConfig = detectModelApi();

  if (!modelApiConfig) {
    hideModelSection();
    return;
  }

  modelDownloadBtn.textContent = modelApiConfig.actionLabel;
  modelDownloadBtn.addEventListener('click', handleModelDownloadClick);

  try {
    await refreshModelAvailability();
  } catch (error) {
    console.error('Error checking model availability:', error);
    hideModelSection();
  }
}

function registerUIHandlers() {
  if (refreshSuggestionsBtn) {
    refreshSuggestionsBtn.addEventListener('click', handleRefreshSuggestionsClick);
  }

  if (clearCacheBtn) {
    clearCacheBtn.addEventListener('click', handleClearCacheClick);
  }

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

  // Handle undo redaction
  if (undoRedactionBtn) {
    undoRedactionBtn.addEventListener('click', handleUndoRedaction);
  }

  // Handle example pattern clicks
  document.addEventListener('click', (event) => {
    if (event.target.classList.contains('example-pattern')) {
      const pattern = event.target.dataset.pattern;
      if (pattern) {
        redactionInput.value = pattern;
        handleAddPattern();
      }
    }
  });

  // Handle file upload
  console.log('[FileUpload] Registering file upload handlers');
  console.log('[FileUpload] uploadFileBtn:', uploadFileBtn);
  console.log('[FileUpload] fileUpload:', fileUpload);
  
  if (!uploadFileBtn) {
    console.error('[FileUpload] uploadFileBtn element not found!');
  }
  if (!fileUpload) {
    console.error('[FileUpload] fileUpload element not found!');
  }
  
  uploadFileBtn.addEventListener('click', () => {
    console.log('[FileUpload] Upload button clicked');
    fileUpload.click();
  });

  fileUpload.addEventListener('change', (event) => {
    console.log('[FileUpload] Change event fired!', event);
    handleFileUpload(event).catch(error => {
      console.error('[FileUpload] Unhandled error in handleFileUpload:', error);
      fileStatus.textContent = `✗ Error: ${error.message}`;
      fileStatus.style.color = '#eb3349';
      uploadFileBtn.disabled = false;
    });
  });

  // Handle settings
  if (saveSettingsBtn) {
    saveSettingsBtn.addEventListener('click', handleSaveSettings);
  }

  // Handle tab switching
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const tabName = tab.dataset.tab;
      switchTab(tabName);
    });
  });
}

function switchTab(tabName) {
  // Update tab buttons
  document.querySelectorAll('.tab').forEach(tab => {
    if (tab.dataset.tab === tabName) {
      tab.classList.add('active');
    } else {
      tab.classList.remove('active');
    }
  });

  // Update tab content
  document.querySelectorAll('.tab-content').forEach(content => {
    content.classList.remove('active');
  });

  const contentId = tabName + 'Tab';
  const activeContent = document.getElementById(contentId);
  if (activeContent) {
    activeContent.classList.add('active');
  }
}

async function handleFileUpload(event) {
  console.log('[FileUpload] Event triggered', event);
  const file = event.target.files[0];
  console.log('[FileUpload] File selected:', file);
  
  if (!file) {
    console.log('[FileUpload] No file selected');
    return;
  }

  // Check if redaction is enabled and has patterns
  if (!redactionManager.getEnabled()) {
    console.log('[FileUpload] Redaction not enabled');
    fileStatus.textContent = '⚠️ Enable redaction first';
    fileStatus.style.color = 'var(--tone-accent)';
    return;
  }

  if (redactionManager.getPatterns().length === 0) {
    console.log('[FileUpload] No redaction patterns');
    fileStatus.textContent = '⚠️ Add redaction patterns first';
    fileStatus.style.color = 'var(--tone-accent)';
    return;
  }

  console.log('[FileUpload] Starting file processing:', file.name);
  fileStatus.textContent = `Processing ${file.name}...`;
  fileStatus.style.color = 'var(--tone-accent)';
  uploadFileBtn.disabled = true;

  try {
    console.log('[FileUpload] Calling redactionManager.redactFile...');
    const result = await redactionManager.redactFile(file);
    console.log('[FileUpload] Redaction result:', result);
    
    if (result.redacted) {
      const methodText = result.chunks ? ` (${result.chunks} chunks)` : '';
      fileStatus.textContent = `✓ Redacted${methodText}! Click to download`;
      fileStatus.style.color = '#11998e';
      fileStatus.style.cursor = 'pointer';
      fileStatus.style.textDecoration = 'underline';
      
      fileStatus.onclick = () => {
        redactionManager.downloadRedactedFile(result);
        fileStatus.textContent = `✓ Downloaded ${result.filename}`;
        fileStatus.style.cursor = 'default';
        fileStatus.style.textDecoration = 'none';
        setTimeout(() => {
          fileStatus.textContent = '';
          fileUpload.value = '';
        }, 3000);
      };
    } else {
      fileStatus.textContent = '✓ No sensitive data found';
      fileStatus.style.color = 'var(--tone-subtle)';
      setTimeout(() => {
        fileStatus.textContent = '';
        fileUpload.value = '';
      }, 3000);
    }
  } catch (error) {
    console.error('File redaction error:', error);
    
    let errorMsg = '✗ Redaction failed';
    if (error.message.includes('not yet implemented')) {
      errorMsg = '⚠️ ' + error.message.split('.')[0];
    } else {
      errorMsg = '✗ ' + error.message;
    }
    
    fileStatus.textContent = errorMsg;
    fileStatus.style.color = '#eb3349';
    setTimeout(() => {
      fileStatus.textContent = '';
      fileUpload.value = '';
    }, 5000);
  } finally {
    uploadFileBtn.disabled = false;
  }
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

async function handleUndoRedaction() {
  if (!undoRedactionBtn || undoRedactionBtn.disabled) {
    return;
  }

  const undone = redactionManager.undoLastRedaction();
  
  if (undone) {
    // Show success message
    undoStatus.textContent = `✓ Undone (${new Date(undone.timestamp).toLocaleTimeString()})`;
    undoStatus.style.color = '#11998e';
    
    // Copy original text to clipboard for easy paste
    try {
      await navigator.clipboard.writeText(undone.originalText);
      undoStatus.textContent = `✓ Original text copied to clipboard`;
    } catch (error) {
      console.error('Failed to copy to clipboard:', error);
    }
    
    setTimeout(() => {
      undoStatus.textContent = '';
      updateRedactionUI();
    }, 3000);
  } else {
    undoStatus.textContent = '⚠️ No redaction history';
    undoStatus.style.color = 'var(--tone-accent)';
    
    setTimeout(() => {
      undoStatus.textContent = '';
    }, 2000);
  }
  
  updateRedactionUI();
}

async function handleSaveSettings() {
  if (!saveSettingsBtn) {
    return;
  }

  const debounceTime = parseInt(debounceTimeInput.value, 10);
  const cacheValidity = parseInt(cacheValidityInput.value, 10);
  const maxSuggestions = parseInt(maxSuggestionsInput.value, 10);

  // Validate inputs
  if (isNaN(debounceTime) || debounceTime < 100 || debounceTime > 5000) {
    settingsStatus.textContent = '⚠️ Debounce time must be between 100-5000ms';
    settingsStatus.style.color = '#eb3349';
    return;
  }

  if (isNaN(cacheValidity) || cacheValidity < 1 || cacheValidity > 60) {
    settingsStatus.textContent = '⚠️ Cache validity must be between 1-60 minutes';
    settingsStatus.style.color = '#eb3349';
    return;
  }

  if (isNaN(maxSuggestions) || maxSuggestions < 3 || maxSuggestions > 20) {
    settingsStatus.textContent = '⚠️ Max suggestions must be between 3-20';
    settingsStatus.style.color = '#eb3349';
    return;
  }

  saveSettingsBtn.disabled = true;
  saveSettingsBtn.textContent = 'Saving...';

  try {
    await new Promise((resolve) => {
      chrome.storage.sync.set({
        debounceTime,
        cacheValidity,
        maxSuggestions
      }, () => {
        if (chrome.runtime.lastError) {
          console.error('Error saving settings:', chrome.runtime.lastError);
        }
        resolve();
      });
    });

    settingsStatus.textContent = '✓ Settings saved successfully!';
    settingsStatus.style.color = '#11998e';

    // Notify content scripts to reload settings
    notifyContentScripts({ type: 'SETTINGS_UPDATED' });

    setTimeout(() => {
      settingsStatus.textContent = '';
    }, 3000);
  } catch (error) {
    console.error('Error saving settings:', error);
    settingsStatus.textContent = '✗ Failed to save settings';
    settingsStatus.style.color = '#eb3349';
  } finally {
    saveSettingsBtn.disabled = false;
    saveSettingsBtn.textContent = 'Save Settings';
  }
}

async function handleClearCacheClick() {
  if (!clearCacheBtn || clearCacheBtn.disabled) {
    return;
  }

  const originalLabel = clearCacheBtn.textContent;
  clearCacheBtn.disabled = true;
  clearCacheBtn.textContent = 'Clearing…';

  if (suggestionStatus) {
    suggestionStatus.textContent = 'Clearing cache…';
  }

  const success = await clearSuggestionsViaContentScript();

  if (success) {
    chrome.storage.local.remove(['latestSuggestions', 'latestSuggestionsMeta'], () => {
      if (chrome.runtime.lastError) {
        console.error('Failed to remove published suggestions:', chrome.runtime.lastError);
      }
    });
    renderSuggestions([], null);
    if (suggestionStatus) {
      suggestionStatus.textContent = 'Cache cleared';
      setTimeout(() => {
        if (suggestionStatus.textContent === 'Cache cleared') {
          suggestionStatus.textContent = 'Waiting for context…';
        }
      }, 2000);
    }
  } else if (suggestionStatus) {
    suggestionStatus.textContent = 'Failed to clear cache. Try again.';
  }

  clearCacheBtn.textContent = originalLabel;
  clearCacheBtn.disabled = false;
}

function updateRedactionUI() {
  const patterns = redactionManager.getPatterns();
  const enabled = redactionManager.getEnabled();
  const canUndo = redactionManager.canUndo();
  const historyCount = redactionManager.getHistoryCount();

  redactionToggle.checked = enabled;

  // Update undo button state
  if (undoRedactionBtn) {
    undoRedactionBtn.disabled = !canUndo;
    if (canUndo) {
      undoRedactionBtn.style.opacity = '1';
      undoRedactionBtn.style.cursor = 'pointer';
    } else {
      undoRedactionBtn.style.opacity = '0.5';
      undoRedactionBtn.style.cursor = 'not-allowed';
    }
  }

  // Show history count
  if (undoStatus && historyCount > 0) {
    undoStatus.textContent = `${historyCount} in history`;
    undoStatus.style.color = 'var(--tone-subtle)';
  }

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

  if (changes.latestSuggestions || changes.latestSuggestionsMeta || changes.contextQuestionBank) {
    const suggestions = changes.latestSuggestions
      ? changes.latestSuggestions.newValue || []
      : readSuggestionsFromDataset();

    const contextQuestions = changes.contextQuestionBank
      ? changes.contextQuestionBank.newValue || []
      : readContextQuestionsFromDataset();

    const updatedAt = changes.latestSuggestionsMeta
      ? changes.latestSuggestionsMeta.newValue?.updatedAt ?? null
      : readUpdatedAtFromDataset();

    renderSuggestions(suggestions, contextQuestions, updatedAt);
  }
}

function renderSuggestions(suggestions, contextQuestions, updatedAt) {
  suggestionsContainer.innerHTML = '';

  // Merge and deduplicate suggestions and context questions
  const allItems = [];
  const seen = new Set();

  // Add suggestions first (higher priority)
  if (Array.isArray(suggestions)) {
    suggestions.forEach((item) => {
      if (item && typeof item === 'string') {
        const key = item.toLowerCase().trim();
        if (!seen.has(key)) {
          seen.add(key);
          allItems.push(item);
        }
      }
    });
  }

  // Add context questions (avoid duplicates)
  if (Array.isArray(contextQuestions)) {
    contextQuestions.forEach((item) => {
      if (item && typeof item === 'string') {
        const key = item.toLowerCase().trim();
        if (!seen.has(key)) {
          seen.add(key);
          allItems.push(item);
        }
      }
    });
  }

  if (allItems.length === 0) {
    suggestionsEmpty.style.display = 'block';
    suggestionsContainer.dataset.items = '[]';
    suggestionsContainer.dataset.updatedAt = '';
    suggestionStatus.textContent = 'Waiting for context…';
    return;
  }

  suggestionsEmpty.style.display = 'none';
  suggestionsContainer.dataset.items = JSON.stringify(allItems);
  suggestionsContainer.dataset.updatedAt = updatedAt ? String(updatedAt) : '';

  allItems.forEach((suggestion) => {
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
    const items = JSON.parse(suggestionsContainer.dataset.items || '[]');
    return Array.isArray(items) ? items : [];
  } catch (error) {
    return [];
  }
}

function readContextQuestionsFromDataset() {
  // Since we merged, this now reads from the same dataset
  return readSuggestionsFromDataset();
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

async function refreshSuggestionsViaContentScript() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      return false;
    }
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'REFRESH_SUGGESTIONS' });
    return Boolean(response?.success);
  } catch (error) {
    console.error('Failed to refresh suggestions:', error);
    return false;
  }
}

async function clearSuggestionsViaContentScript() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      return false;
    }
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'CLEAR_CACHE' });
    return Boolean(response?.success);
  } catch (error) {
    console.error('Failed to clear suggestions cache:', error);
    return false;
  }
}

async function applySuggestionToActiveTab(suggestion) {
  const text = typeof suggestion === 'string' ? suggestion.trim() : '';
  if (!text) {
    return;
  }

  await notifyContentScripts({ type: 'APPLY_SUGGESTION', suggestion: text });
}

async function handleRefreshSuggestionsClick() {
  if (!refreshSuggestionsBtn || refreshSuggestionsBtn.disabled) {
    return;
  }

  const originalLabel = refreshSuggestionsBtn.textContent;
  refreshSuggestionsBtn.disabled = true;
  refreshSuggestionsBtn.textContent = 'Refreshing…';
  if (suggestionStatus) {
    suggestionStatus.textContent = 'Refreshing…';
  }

  const success = await refreshSuggestionsViaContentScript();

  refreshSuggestionsBtn.textContent = originalLabel;
  refreshSuggestionsBtn.disabled = false;

  if (!success) {
    if (suggestionStatus) {
      suggestionStatus.textContent = 'Refresh failed. Try again.';
    }
    return;
  }

  if (suggestionStatus) {
    suggestionStatus.textContent = 'Updated just now';
  }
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
  let result = '';

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    switch (char) {
      case '&':
        result += '&amp;';
        break;
      case '<':
        result += '&lt;';
        break;
      case '>':
        result += '&gt;';
        break;
      case '"':
        result += '&quot;';
        break;
      case '\'':
        result += '&#39;';
        break;
      default:
        result += char;
        break;
    }
  }

  return result;
}

function detectModelApi() {
  if ('Summarizer' in window) {
    return {
      api: window.Summarizer,
      displayName: 'Summarizer',
      actionLabel: 'Download summarizer model',
      readyLabel: 'Summarizer ready'
    };
  }

  if (window.LanguageModel) {
    return {
      api: window.LanguageModel,
      displayName: 'Language model',
      actionLabel: 'Download language model',
      readyLabel: 'Language model ready'
    };
  }

  return null;
}

async function refreshModelAvailability() {
  if (!modelApiConfig) {
    return;
  }

  const availability = await modelApiConfig.api.availability();
  applyModelAvailability(availability);
}

function applyModelAvailability(state) {
  switch (state) {
    case 'downloaded':
      hideModelSection();
      break;
    case 'downloading':
      showModelSection();
      modelStatusEl.textContent = `${modelApiConfig.displayName} is downloading…`;
      modelDownloadBtn.textContent = 'Show download progress';
      modelDownloadBtn.disabled = false;
      showModelProgress(0);
      break;
    case 'downloadable':
      showModelSection();
      modelStatusEl.textContent = `${modelApiConfig.displayName} needs to be downloaded before use.`;
      modelDownloadBtn.textContent = modelApiConfig.actionLabel;
      modelDownloadBtn.disabled = false;
      hideModelProgress();
      break;
    default:
      hideModelSection();
      break;
  }
}

async function handleModelDownloadClick() {
  if (!modelApiConfig || modelDownloadInProgress) {
    return;
  }

  showModelSection();
  modelDownloadInProgress = true;
  modelDownloadBtn.disabled = true;
  modelDownloadBtn.textContent = 'Downloading…';
  showModelProgress(0);

  try {
    const session = await modelApiConfig.api.create({
      monitor(monitor) {
        monitor.addEventListener('downloadprogress', (event) => {
          const ratio = typeof event.loaded === 'number' ? event.loaded : 0;
          const percent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
          updateModelProgress(percent);
        });
      }
    });

    updateModelProgress(100);

    if (typeof session?.destroy === 'function') {
      session.destroy();
    }
  } catch (error) {
    console.error('Model download failed:', error);
    modelStatusEl.textContent = 'Model download failed. Please try again.';
    modelDownloadBtn.textContent = 'Retry download';
    modelDownloadBtn.disabled = false;
    hideModelProgress();
    modelDownloadInProgress = false;
    return;
  }

  modelDownloadInProgress = false;
  await refreshModelAvailability();
}

function showModelProgress(initialPercent = 0) {
  if (modelProgressEl) {
    modelProgressEl.hidden = false;
  }
  if (modelProgressLabelEl) {
    modelProgressLabelEl.hidden = false;
  }
  updateModelProgress(initialPercent);
}

function updateModelProgress(percent) {
  if (!modelProgressBarEl || !modelProgressLabelEl) {
    return;
  }

  const bounded = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  modelProgressBarEl.style.width = `${bounded}%`;
  modelProgressLabelEl.textContent = `${bounded}%`;
}

function hideModelProgress() {
  if (modelProgressEl) {
    modelProgressEl.hidden = true;
  }
  if (modelProgressLabelEl) {
    modelProgressLabelEl.hidden = true;
    modelProgressLabelEl.textContent = '';
  }
  if (modelProgressBarEl) {
    modelProgressBarEl.style.width = '0%';
  }
  if (modelProgressBarEl) {
    modelProgressBarEl.style.width = '0%';
  }
}

function showModelSection() {
  if (modelSectionEl) {
    modelSectionEl.hidden = false;
  }
}

function hideModelSection() {
  if (modelSectionEl) {
    modelSectionEl.hidden = true;
  }
  hideModelProgress();
}

// Wait for DOM to be ready before initializing
if (document.readyState === 'loading') {
  console.log('[Sidepanel] Waiting for DOMContentLoaded...');
  document.addEventListener('DOMContentLoaded', () => {
    console.log('[Sidepanel] DOMContentLoaded fired, calling init()');
    init();
  });
} else {
  console.log('[Sidepanel] DOM already ready, calling init() immediately');
  init();
}
