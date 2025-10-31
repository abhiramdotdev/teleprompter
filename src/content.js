/**
 * Content Script for ChatGPT Integration
 * Detects textarea and shows prompt suggestions popup
 */

import { PromptSuggestionEngine } from './lib/prompt-suggestion-engine.js';
import { RedactionManager } from './lib/redaction-manager.js';

const suggestionEngine = new PromptSuggestionEngine();
const redactionManager = new RedactionManager();

const ASSISTANT_CONFIGS = [
  {
    hostnames: ['perplexity.ai', '*.perplexity.ai'],
    selectors: ['#ask-input[contenteditable="true"]']
  },
  {
    hostnames: ['claude.ai', '*.claude.ai'],
    selectors: ['div[contenteditable="true"][data-testid="chat-input"]']
  },
  {
    hostnames: ['gemini.google.com', '*.gemini.google.com'],
    selectors: ['div.ql-editor[contenteditable="true"]']
  },
  {
    hostnames: ['chatgpt.com', 'www.chatgpt.com', 'chat.openai.com'],
    selectors: ['div[contenteditable="true"]#prompt-textarea', 'textarea[name="prompt-textarea"]']
  }
];

function normalizeWhitespace(value) {
  if (!value) {
    return '';
  }
  return value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function getElementText(element) {
  if (!element) {
    return '';
  }

  if (element.contentEditable === 'true' || element.isContentEditable) {
    return element.textContent || '';
  }

  if ('value' in element) {
    return element.value || '';
  }

  return '';
}

function getElementPlaceholder(element) {
  if (!element) {
    return '';
  }

  const directPlaceholder = element.getAttribute('data-placeholder')
    || element.dataset?.placeholder
    || element.getAttribute('placeholder');

  if (directPlaceholder) {
    return normalizeWhitespace(directPlaceholder);
  }

  const placeholderNode = element.querySelector?.('[data-placeholder]');
  if (placeholderNode) {
    return normalizeWhitespace(placeholderNode.textContent || '');
  }

  if (element.dataset?.promptSuggesterPlaceholder) {
    return normalizeWhitespace(element.dataset.promptSuggesterPlaceholder);
  }

  return '';
}

function hostnameMatches(host, pattern) {
  if (!host || !pattern) {
    return false;
  }

  if (pattern === '*') {
    return true;
  }

  if (!pattern.includes('*')) {
    return host === pattern;
  }

  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  const regex = new RegExp(`^${escaped}$`, 'i');
  return regex.test(host);
}

const SUGGESTION_SHARE_KEY = 'latestSuggestions';
const SUGGESTION_META_KEY = 'latestSuggestionsMeta';
const CACHE_DURATION = 10 * 60 * 1000; // 10 minutes
const QUESTION_BANK_KEY = 'contextQuestionBank';

let popupElement = null;
let currentTextarea = null;
let isFetching = false;
let activeRequestId = 0;
let userDismissed = false;
let lastPublishedSignature = '';
let supportLogged = false;
let questionBank = []; // Local cache of question bank
let autocompleteTimeout = null;

// Initialize redaction manager
redactionManager.init();

// Load question bank
async function loadQuestionBank() {
  return new Promise((resolve) => {
    chrome.storage.local.get([QUESTION_BANK_KEY], (result) => {
      if (chrome.runtime.lastError) {
        console.error('Error loading question bank:', chrome.runtime.lastError);
        resolve([]);
        return;
      }
      
      const bank = Array.isArray(result[QUESTION_BANK_KEY]) ? result[QUESTION_BANK_KEY] : [];
      console.info('[Content] Loaded question bank', { count: bank.length });
      questionBank = bank;
      resolve(bank);
    });
  });
}

// Listen for question bank updates
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') {
    return;
  }

  if (changes.latestPageInsight) {
    suggestionEngine.invalidateCache();
  }

  if (changes[QUESTION_BANK_KEY]) {
    questionBank = Array.isArray(changes[QUESTION_BANK_KEY].newValue) 
      ? changes[QUESTION_BANK_KEY].newValue 
      : [];
    console.info('[Content] Question bank updated', { count: questionBank.length });
  }
});

// Initialize question bank on load
loadQuestionBank();

/**
 * Get cached suggestions from storage
 */
async function getCachedSuggestions() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['cachedSuggestions', 'cacheTimestamp'], (result) => {
      if (chrome.runtime.lastError) {
        console.error('Error reading from storage:', chrome.runtime.lastError);
        resolve(null);
        return;
      }
      
      const { cachedSuggestions, cacheTimestamp } = result;
      
      if (cachedSuggestions && cacheTimestamp) {
        const age = Date.now() - cacheTimestamp;
  console.info('[Content] Found cached suggestions', { cachedSuggestions, age });
        if (age < CACHE_DURATION) {
          resolve(cachedSuggestions);
          return;
        } else {
          console.info('[Content] Cache expired, will regenerate');
        }
      } else {
  console.info('[Content] No cached suggestions found');
      }
      
      resolve(null);
    });
  });
}

/**
 * Save suggestions to storage
 */
async function saveCachedSuggestions(suggestions) {
  console.info('[Content] Saving cached suggestions', { suggestions });
  return new Promise((resolve) => {
    chrome.storage.local.set({
      cachedSuggestions: suggestions,
      cacheTimestamp: Date.now()
    }, () => {
      if (chrome.runtime.lastError) {
        console.error('Error saving to storage:', chrome.runtime.lastError);
      }
      resolve();
    });
  });
}

async function clearCachedSuggestions() {
  console.info('[Content] Clearing cached suggestions');
  return new Promise((resolve) => {
    chrome.storage.local.remove(['cachedSuggestions', 'cacheTimestamp'], () => {
      if (chrome.runtime.lastError) {
        console.error('Error clearing cached suggestions:', chrome.runtime.lastError);
      }
      resolve();
    });
  });
}

async function clearPublishedSuggestions() {
  console.info('[Content] Clearing published suggestions');
  return new Promise((resolve) => {
    chrome.storage.local.remove([SUGGESTION_SHARE_KEY, SUGGESTION_META_KEY], () => {
      if (chrome.runtime.lastError) {
        console.error('Error clearing published suggestions:', chrome.runtime.lastError);
      }
      resolve();
    });
  });
}

function getAssistantConfig() {
  const host = window.location.hostname;
  const config = ASSISTANT_CONFIGS.find((item) => item.hostnames.some((pattern) => hostnameMatches(host, pattern))) || null;

  if (!supportLogged) {
    const slug = host.replace(/^www\./, '');
    const supported = Boolean(config);
    console.info(`[PromptSuggester] Site "${slug}" supported: ${supported}`);
    supportLogged = true;
  }

  return config;
}

function findAssistantInput() {
  const config = getAssistantConfig();

  if (config) {
    for (const selector of config.selectors) {
      const element = document.querySelector(selector);
      if (element) {
        return element;
      }
    }
  }

  return findChatGPTInput();
}

function findChatGPTInput() {
  let inputElement = document.querySelector('div[contenteditable="true"]#prompt-textarea');

  if (!inputElement) {
    inputElement = document.querySelector('textarea[name="prompt-textarea"]');
  }

  if (!inputElement) {
    const parent = document.querySelector('[class*="prosemirror"]');
    if (parent) {
      inputElement = parent.querySelector('div[contenteditable="true"]');
    }
  }

  return inputElement;
}

function isInputEmpty(element) {
  if (!element) {
    return true;
  }

  const text = normalizeWhitespace(getElementText(element));
  if (!text) {
    return true;
  }

  const placeholder = getElementPlaceholder(element);
  return Boolean(placeholder) && text === placeholder;
}

function publishSuggestions(suggestions) {
  const normalized = Array.isArray(suggestions) ? suggestions : [];
  const signature = JSON.stringify(normalized);
  const payload = { [SUGGESTION_META_KEY]: { updatedAt: Date.now() } };

  if (signature !== lastPublishedSignature) {
    payload[SUGGESTION_SHARE_KEY] = normalized;
    lastPublishedSignature = signature;
  }

  console.info('[Content] Publishing suggestions to storage', {
    keys: Object.keys(payload),
    count: normalized.length,
    suggestions: normalized
  });

  chrome.storage.local.set(payload, () => {
    if (chrome.runtime.lastError) {
      console.error('Error publishing suggestions:', chrome.runtime.lastError);
    } else {
      console.info('[Content] Storage update complete', { keys: Object.keys(payload) });
    }
  });

  try {
    chrome.runtime.sendMessage({
      type: 'SUGGESTIONS_UPDATED',
      suggestions: normalized
    }).catch(() => {});
  } catch (error) {
    // Ignore messaging errors.
  }

  return normalized;
}

/**
 * Create and inject the suggestion popup
 */
function createPopup() {
  const popup = document.createElement('div');
  popup.className = 'prompt-suggester-popup';
  popup.style.cssText = `
    position: fixed;
    display: none;
    background: var(--main-surface-primary, #fff);
    border: 1px solid var(--border-light, #e5e7eb);
    border-radius: 8px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
    z-index: 999999;
    max-height: 300px;
    overflow-y: auto;
    min-width: 250px;
    max-width: 400px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  `;
  
  const header = document.createElement('div');
  header.className = 'prompt-suggester-header';
  header.style.cssText = `
    padding: 8px 12px;
    border-bottom: 1px solid var(--border-light, #e5e7eb);
    font-size: 11px;
    font-weight: 600;
    color: var(--text-secondary, #6b7280);
    text-transform: uppercase;
    letter-spacing: 0.5px;
    position: sticky;
    top: 0;
    background: var(--main-surface-primary, #fff);
    display: flex;
    align-items: center;
    justify-content: space-between;
  `;

  const headerLabel = document.createElement('span');
  headerLabel.textContent = 'Suggestions';

  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.textContent = '×';
  closeButton.style.cssText = `
    border: none;
    background: transparent;
    color: var(--text-secondary, #6b7280);
    font-size: 16px;
    line-height: 1;
    cursor: pointer;
    padding: 0 4px;
  `;

  closeButton.addEventListener('click', () => {
    userDismissed = true;
    hidePopup();
  });
  
  const content = document.createElement('div');
  content.id = 'promptSuggesterContent';
  
  header.appendChild(headerLabel);
  header.appendChild(closeButton);
  popup.appendChild(header);
  popup.appendChild(content);
  document.body.appendChild(popup);
  return popup;
}

function positionPopup(target) {
  if (!popupElement || !target) {
    return;
  }

  const rect = target.getBoundingClientRect();
  const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
  const scrollLeft = window.pageXOffset || document.documentElement.scrollLeft;
  const tentativeTop = rect.bottom + scrollTop + 8;
  let tentativeLeft = rect.left + scrollLeft;

  const popupWidth = popupElement.offsetWidth || 300;
  const viewportWidth = document.documentElement.clientWidth;
  const maxLeft = scrollLeft + viewportWidth - popupWidth - 16;
  const minLeft = scrollLeft + 16;

  if (tentativeLeft > maxLeft) {
    tentativeLeft = maxLeft;
  }

  if (tentativeLeft < minLeft) {
    tentativeLeft = minLeft;
  }

  popupElement.style.left = `${tentativeLeft}px`;
  popupElement.style.top = `${tentativeTop}px`;
}

/**
 * Get cursor position coordinates for contenteditable or textarea
 */
function getCursorCoordinates(element) {
  // Handle contenteditable div (ProseMirror)
  if (element.contentEditable === 'true' || element.isContentEditable) {
    const selection = window.getSelection();
    if (!selection.rangeCount) {
      const rect = element.getBoundingClientRect();
      return {
        top: rect.top,
        left: rect.left,
        height: 20
      };
    }
    
    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    const elementRect = element.getBoundingClientRect();
    
    // If rect has no dimensions (empty selection), use caret position
    if (rect.width === 0 && rect.height === 0) {
      const tempSpan = document.createElement('span');
      tempSpan.textContent = '\u200B'; // Zero-width space
      range.insertNode(tempSpan);
      const spanRect = tempSpan.getBoundingClientRect();
      tempSpan.remove();
      
      return {
        top: spanRect.top,
        left: spanRect.left,
        height: spanRect.height || 20
      };
    }
    
    return {
      top: rect.top,
      left: rect.left,
      height: rect.height || 20
    };
  }
  
  // Handle traditional textarea
  const { selectionStart } = element;
  const textBeforeCursor = element.value.substring(0, selectionStart);
  
  const mirror = document.createElement('div');
  const computed = window.getComputedStyle(element);
  
  const properties = [
    'boxSizing', 'width', 'height', 'overflowX', 'overflowY',
    'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
    'fontFamily', 'fontSize', 'fontWeight', 'lineHeight',
    'letterSpacing', 'whiteSpace', 'wordWrap', 'wordBreak'
  ];
  
  properties.forEach(prop => {
    mirror.style[prop] = computed[prop];
  });
  
  mirror.style.position = 'absolute';
  mirror.style.visibility = 'hidden';
  mirror.style.top = '0';
  mirror.style.left = '0';
  mirror.style.overflow = 'auto';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.wordWrap = 'break-word';
  
  document.body.appendChild(mirror);
  
  mirror.textContent = textBeforeCursor;
  
  const span = document.createElement('span');
  span.textContent = element.value.substring(selectionStart) || '.';
  mirror.appendChild(span);
  
  const textareaRect = element.getBoundingClientRect();
  const spanRect = span.getBoundingClientRect();
  const mirrorRect = mirror.getBoundingClientRect();
  
  const coordinates = {
    top: textareaRect.top + (spanRect.top - mirrorRect.top) - element.scrollTop,
    left: textareaRect.left + (spanRect.left - mirrorRect.left) - element.scrollLeft,
    height: parseFloat(computed.lineHeight)
  };
  
  document.body.removeChild(mirror);
  
  return coordinates;
}

/**
 * Show loading state in popup
 */
function showLoading() {
  if (!popupElement) {
    popupElement = createPopup();
  }
  
  const contentDiv = popupElement.querySelector('#promptSuggesterContent');
  contentDiv.innerHTML = `
    <div style="padding: 20px; text-align: center; color: var(--text-secondary, #6b7280);">
      <div style="display: inline-block; width: 20px; height: 20px; border: 2px solid var(--border-light, #e5e7eb); border-top-color: var(--text-primary, #1f2937); border-radius: 50%; animation: spin 0.8s linear infinite;"></div>
      <div style="margin-top: 8px; font-size: 12px;">Loading suggestions...</div>
    </div>
  `;
  
  // Add keyframe animation if not already added
  if (!document.getElementById('prompt-suggester-spinner-style')) {
    const style = document.createElement('style');
    style.id = 'prompt-suggester-spinner-style';
    style.textContent = `
      @keyframes spin {
        to { transform: rotate(360deg); }
      }
    `;
    document.head.appendChild(style);
  }
  
  popupElement.style.display = 'block';
}

/**
 * Show suggestions at cursor position
 */
async function showSuggestions(element, reason = 'auto') {
  if (!element) {
    return;
  }

  if (!popupElement) {
    popupElement = createPopup();
  }

  if (reason === 'manual') {
    userDismissed = false;
  }

  const requestId = ++activeRequestId;
  currentTextarea = element;

  popupElement.style.display = 'block';
  showLoading();
  positionPopup(element);

  let suggestions = await getCachedSuggestions();

  if (!suggestions) {
    if (isFetching) {
      return;
    }

    isFetching = true;

    try {
      suggestions = await suggestionEngine.generateSuggestions();
      if (suggestions && suggestions.length > 0) {
        await saveCachedSuggestions(suggestions);
      }
    } catch (error) {
      console.error('Error generating suggestions:', error);
      suggestions = [];
    } finally {
      isFetching = false;
    }
  }

  if (requestId !== activeRequestId) {
    return;
  }

  const normalized = publishSuggestions(suggestions || []);

  if (!normalized.length) {
    hidePopup();
    return;
  }

  const contentDiv = popupElement.querySelector('#promptSuggesterContent');
  contentDiv.innerHTML = '';

  normalized.slice(0, 5).forEach((suggestion) => {
    const item = document.createElement('div');
    item.className = 'prompt-suggester-item';
    item.textContent = suggestion;
    item.style.cssText = `
      padding: 10px 12px;
      cursor: pointer;
      font-size: 13px;
      color: var(--text-primary, #1f2937);
      transition: background-color 0.15s ease;
      border-bottom: 1px solid var(--border-xlight, #f3f4f6);
    `;

    item.addEventListener('mouseenter', () => {
      item.style.backgroundColor = 'var(--surface-hover, #f9fafb)';
    });

    item.addEventListener('mouseleave', () => {
      item.style.backgroundColor = 'transparent';
    });

    item.addEventListener('click', () => {
      insertSuggestion(element, suggestion);
    });

    contentDiv.appendChild(item);
  });

  positionPopup(element);
  popupElement.style.display = 'block';
}

function maybeShowSuggestions(element, reason = 'auto') {
  if (!element) {
    return;
  }

  if (reason === 'auto' && userDismissed) {
    return;
  }

  const isEmpty = isInputEmpty(element);
  
  if (isEmpty) {
    showSuggestions(element, reason);
  } else {
    // Check if we should show autocomplete
    const text = normalizeWhitespace(getElementText(element));
    if (text.length >= 3) {
      showAutocompleteSuggestions(element, text);
    }
  }
}

/**
 * Score a question against user input for fuzzy matching
 */
function scoreQuestion(userInput, question) {
  const inputWords = userInput.toLowerCase().split(/\s+/).filter(w => w.length >= 3);
  const questionWords = question.toLowerCase().split(/\s+/);
  
  if (inputWords.length === 0) {
    return 0;
  }
  
  let score = 0;
  
  inputWords.forEach(inputWord => {
    questionWords.forEach((qWord, qIndex) => {
      if (qWord === inputWord) {
        score += 10; // Exact match
        score += (questionWords.length - qIndex) * 0.1; // Position bonus (earlier = better)
      } else if (qWord.includes(inputWord)) {
        score += 5; // Partial match
      } else if (inputWord.includes(qWord) && qWord.length >= 3) {
        score += 3; // Reverse partial
      } else if (qWord.startsWith(inputWord)) {
        score += 7; // Prefix match
      }
    });
  });
  
  // Bonus for matching multiple words
  const matchedWords = inputWords.filter(inputWord => 
    questionWords.some(qWord => qWord.includes(inputWord) || inputWord.includes(qWord))
  );
  score += matchedWords.length * 2;
  
  return score;
}

/**
 * Show autocomplete suggestions filtered from question bank
 */
async function showAutocompleteSuggestions(element, userInput) {
  if (!element || !userInput || userInput.length < 3) {
    hidePopup();
    return;
  }

  // Clear any pending autocomplete timeout
  if (autocompleteTimeout) {
    clearTimeout(autocompleteTimeout);
  }

  // Debounce autocomplete by 150ms
  autocompleteTimeout = setTimeout(async () => {
    if (!questionBank || questionBank.length === 0) {
      await loadQuestionBank();
    }

    if (questionBank.length === 0) {
      hidePopup();
      return;
    }

    // Score and filter questions
    const scoredQuestions = questionBank
      .map(question => ({
        text: question,
        score: scoreQuestion(userInput, question)
      }))
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8); // Show up to 8 matches

    if (scoredQuestions.length === 0) {
      hidePopup();
      return;
    }

    // Show autocomplete results
    if (!popupElement) {
      popupElement = createPopup();
    }

    currentTextarea = element;
    const contentDiv = popupElement.querySelector('#promptSuggesterContent');
    contentDiv.innerHTML = '';

    // Add header for autocomplete mode
    const autocompleteHeader = document.createElement('div');
    autocompleteHeader.style.cssText = `
      padding: 8px 12px;
      font-size: 11px;
      color: var(--text-secondary, #6b7280);
      background: var(--surface-secondary, #f9fafb);
      border-bottom: 1px solid var(--border-light, #e5e7eb);
    `;
    autocompleteHeader.textContent = `${scoredQuestions.length} match${scoredQuestions.length === 1 ? '' : 'es'} from question bank`;
    contentDiv.appendChild(autocompleteHeader);

    scoredQuestions.forEach((item) => {
      const suggestionItem = document.createElement('div');
      suggestionItem.className = 'prompt-suggester-item';
      
      // Highlight matching terms
      const highlighted = highlightMatches(item.text, userInput);
      suggestionItem.innerHTML = highlighted;
      
      suggestionItem.style.cssText = `
        padding: 10px 12px;
        cursor: pointer;
        font-size: 13px;
        color: var(--text-primary, #1f2937);
        transition: background-color 0.15s ease;
        border-bottom: 1px solid var(--border-xlight, #f3f4f6);
      `;

      suggestionItem.addEventListener('mouseenter', () => {
        suggestionItem.style.backgroundColor = 'var(--surface-hover, #f9fafb)';
      });

      suggestionItem.addEventListener('mouseleave', () => {
        suggestionItem.style.backgroundColor = 'transparent';
      });

      suggestionItem.addEventListener('click', () => {
        // Clear the input and insert the full question
        if (element.contentEditable === 'true' || element.isContentEditable) {
          element.textContent = item.text;
          // Move cursor to end
          const range = document.createRange();
          const sel = window.getSelection();
          range.selectNodeContents(element);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
        } else {
          element.value = item.text;
        }
        
        element.dispatchEvent(new Event('input', { bubbles: true }));
        hidePopup();
        element.focus();
      });

      contentDiv.appendChild(suggestionItem);
    });

    positionPopup(element);
    popupElement.style.display = 'block';
  }, 150); // 150ms debounce
}

/**
 * Highlight matching words in the suggestion
 */
function highlightMatches(text, userInput) {
  const inputWords = userInput.toLowerCase().split(/\s+/).filter(w => w.length >= 3);
  
  if (inputWords.length === 0) {
    return escapeHtml(text);
  }
  
  let highlighted = escapeHtml(text);
  
  inputWords.forEach(word => {
    const regex = new RegExp(`(${escapeRegex(word)})`, 'gi');
    highlighted = highlighted.replace(regex, '<strong style="font-weight: 600; color: var(--text-primary, #1f2937);">$1</strong>');
  });
  
  return highlighted;
}

/**
 * Escape HTML for safe insertion
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Escape special regex characters
 */
function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Insert suggestion into element (contenteditable or textarea)
 */
function insertSuggestion(element, suggestion) {
  // Handle contenteditable div (ProseMirror)
  if (element.contentEditable === 'true' || element.isContentEditable) {
    try {
      // Focus the element first
      element.focus();
      
      // Get current text
      const currentText = element.textContent || '';
      const prefix = currentText && currentText.trim() ? ' ' : '';
      const textToInsert = prefix + suggestion;
      
      // Try to insert at current selection
      const selection = window.getSelection();
      if (selection.rangeCount > 0) {
        const range = selection.getRangeAt(0);
        
        // Create a text node with the suggestion
        const textNode = document.createTextNode(textToInsert);
        
        // Insert the text node
        range.deleteContents();
        range.insertNode(textNode);
        
        // Move cursor to end of inserted text
        range.setStartAfter(textNode);
        range.setEndAfter(textNode);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      } else {
        // Fallback: append to end
        const textNode = document.createTextNode(textToInsert);
        element.appendChild(textNode);
        
        // Move cursor to end
        const newRange = document.createRange();
        newRange.setStartAfter(textNode);
        newRange.setEndAfter(textNode);
        selection.removeAllRanges();
        selection.addRange(newRange);
      }
      
      // Trigger multiple events to ensure ProseMirror updates
      element.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true }));
      element.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: false }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      
      // Force a re-render by triggering composition events
      element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      
    } catch (error) {
      console.error('Error inserting into contenteditable:', error);
      // Fallback: try setting textContent directly
      const currentText = element.textContent || '';
      const prefix = currentText && currentText.trim() ? ' ' : '';
      element.textContent = currentText + prefix + suggestion;
      
      // Move cursor to end
      element.focus();
      const range = document.createRange();
      const sel = window.getSelection();
      range.selectNodeContents(element);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    
    // Hide popup and ensure focus
    popupElement.style.display = 'none';
    setTimeout(() => element.focus(), 10);
    return;
  }
  
  // Handle traditional textarea
  const currentValue = element.value;
  element.value = currentValue + (currentValue ? ' ' : '') + suggestion;
  
  // Trigger input event
  element.dispatchEvent(new Event('input', { bubbles: true }));
  
  // Hide popup and focus
  popupElement.style.display = 'none';
  element.focus();
}

/**
 * Hide popup on click outside or Escape key
 */
function hidePopup() {
  if (popupElement) {
    popupElement.style.display = 'none';
  }
}

/**
 * Apply redaction to text if enabled
 */
async function applyRedaction(text) {
  if (!text || text.trim() === '') {
    return text;
  }
  
  console.log('[Redaction] Applying redaction to text (length:', text.length, ')');
  console.log('[Redaction] Input text:', text);
  
  try {
    const redactedText = await redactionManager.redactText(text);
    console.log('[Redaction] Redacted text:', redactedText);
    console.log('[Redaction] Text changed:', text !== redactedText);
    return redactedText;
  } catch (error) {
    console.error('[Redaction] Error applying redaction:', error);
    return text;
  }
}

/**
 * Handle input changes and apply redaction
 */
let redactionTimeout = null;
let lastRedactedValue = '';
let lastProcessedText = '';

async function handleInputChange(element) {
  // Skip if redaction is not enabled
  if (!redactionManager.getEnabled()) {
    return;
  }

  console.log('[Redaction] Input change detected, starting 10s timer');

  // Clear previous timeout
  if (redactionTimeout) {
    clearTimeout(redactionTimeout);
    console.log('[Redaction] Cleared previous timer');
  }

  // Debounce redaction (wait for user to stop typing for 10 seconds)
  redactionTimeout = setTimeout(async () => {
    console.log('[Redaction] Timer expired, processing text...');
    
    try {
      let currentText = '';
      
      // Get text based on element type
      if (element.contentEditable === 'true' || element.isContentEditable) {
        currentText = element.textContent || '';
        console.log('[Redaction] Extracted from contenteditable');
      } else {
        currentText = element.value || '';
        console.log('[Redaction] Extracted from textarea');
      }

      console.log('[Redaction] Current text (length:', currentText.length, '):', currentText);

      // Skip if text hasn't changed or is same as last processed
      if (!currentText || currentText.trim() === '') {
        console.log('[Redaction] Skipping - text is empty');
        return;
      }
      
      if (currentText === lastProcessedText) {
        console.log('[Redaction] Skipping - text unchanged from last processing');
        return;
      }

      // Skip if already redacted
      if (currentText === lastRedactedValue) {
        console.log('[Redaction] Skipping - text already redacted');
        return;
      }

      lastProcessedText = currentText;
      console.log('[Redaction] Processing new text...');

      // Apply redaction
      const redactedText = await applyRedaction(currentText);
      
      // Only update if text actually changed
      if (redactedText !== currentText) {
        console.log('[Redaction] Text was modified, updating element');
        lastRedactedValue = redactedText;
        
        // Update element with redacted text
        if (element.contentEditable === 'true' || element.isContentEditable) {
          // For contenteditable, preserve cursor position
          const selection = window.getSelection();
          const range = selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
          const cursorOffset = range ? range.startOffset : 0;
          
          console.log('[Redaction] Updating contenteditable, cursor at:', cursorOffset);
          element.textContent = redactedText;
          
          // Restore cursor position
          try {
            const newRange = document.createRange();
            const textNode = element.firstChild || element;
            const offset = Math.min(cursorOffset, redactedText.length);
            newRange.setStart(textNode, offset);
            newRange.collapse(true);
            selection.removeAllRanges();
            selection.addRange(newRange);
            console.log('[Redaction] Cursor restored to:', offset);
          } catch (e) {
            console.error('[Redaction] Failed to restore cursor:', e);
            element.focus();
          }
          
          // Trigger events for ProseMirror
          element.dispatchEvent(new InputEvent('input', { bubbles: true }));
          element.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          // For textarea, preserve cursor position
          const cursorPos = element.selectionStart;
          console.log('[Redaction] Updating textarea, cursor at:', cursorPos);
          element.value = redactedText;
          element.setSelectionRange(cursorPos, cursorPos);
          
          // Trigger input event
          element.dispatchEvent(new Event('input', { bubbles: true }));
        }
        
        // Update last processed to avoid re-processing
        lastProcessedText = redactedText;
        console.log('[Redaction] ✓ Redaction complete');
      } else {
        console.log('[Redaction] No changes needed - text unchanged after redaction');
      }
    } catch (error) {
      console.error('[Redaction] Error handling input change:', error);
    }
  }, 10000); // Wait 10 seconds after user stops typing
}

/**
 * Listen for messages from popup
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'REDACTION_STATE_CHANGED') {
    redactionManager.setEnabled(message.enabled);
    console.log('Redaction enabled:', message.enabled);
  } else if (message.type === 'REDACTION_PATTERNS_UPDATED') {
    redactionManager.loadSettings();
    console.log('Redaction patterns updated');
  } else if (message.type === 'APPLY_SUGGESTION' && message.suggestion) {
    const target = (currentTextarea && currentTextarea.isConnected)
      ? currentTextarea
      : findAssistantInput();

    if (target) {
      currentTextarea = target;
      userDismissed = false;
      insertSuggestion(target, message.suggestion);
    }
  } else if (message.type === 'REFRESH_SUGGESTIONS') {
    (async () => {
      try {
        suggestionEngine.invalidateCache();
        await clearCachedSuggestions();
        console.info('[Content] Refreshing suggestions on demand');
        const refreshed = await suggestionEngine.generateSuggestions();
        const normalized = publishSuggestions(refreshed || []);
        if (normalized.length) {
          await saveCachedSuggestions(normalized);
        }
        console.info('[Content] Refresh complete', { count: normalized.length });
        sendResponse({ success: true, count: normalized.length });
      } catch (error) {
        console.error('Error refreshing suggestions on demand:', error);
        sendResponse({ success: false, error: error.message });
      }
    })();
    return true;
  } else if (message.type === 'CLEAR_CACHE') {
    (async () => {
      try {
        suggestionEngine.invalidateCache();
        await clearCachedSuggestions();
        await clearPublishedSuggestions();
        lastPublishedSignature = '';
        console.info('[Content] Cleared suggestion cache and published keys');
        sendResponse({ success: true });
      } catch (error) {
        console.error('Error clearing suggestions cache:', error);
        sendResponse({ success: false, error: error.message });
      }
    })();
    return true;
  }
});

/**
 * Detect and hook into assistant input fields
 */
function setupTextareaListener() {
  const attachListeners = (element) => {
    if (!element) {
      return;
    }

    if (element.dataset.promptSuggesterBound === 'true') {
      currentTextarea = element;
      return;
    }

    element.dataset.promptSuggesterBound = 'true';

    if (!element.dataset.promptSuggesterPlaceholder) {
      const hasPlaceholderSource = element.hasAttribute('data-placeholder')
        || element.dataset?.placeholder !== undefined
        || element.hasAttribute('placeholder')
        || Boolean(element.querySelector?.('[data-placeholder]'));

      if (hasPlaceholderSource) {
        const placeholderText = normalizeWhitespace(getElementText(element));
        if (placeholderText) {
          element.dataset.promptSuggesterPlaceholder = placeholderText;
        }
      }
    }
    currentTextarea = element;

    element.addEventListener('focus', (event) => {
      currentTextarea = event.target;
      maybeShowSuggestions(event.target, 'auto');
    });

    element.addEventListener('blur', () => {
      setTimeout(() => {
        if (popupElement && popupElement.style.display === 'block') {
          hidePopup();
        }
      }, 180);
    });

    element.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        userDismissed = true;
        hidePopup();
      }

      const manualTrigger = (event.ctrlKey || event.metaKey) && event.key === ' ';
      if (manualTrigger) {
        event.preventDefault();
        userDismissed = false;
        showSuggestions(event.target, 'manual');
      }
    });

    element.addEventListener('input', (event) => {
      const target = event.target;
      const text = normalizeWhitespace(getElementText(target));
      
      if (isInputEmpty(target)) {
        maybeShowSuggestions(target, 'auto');
      } else if (text.length >= 3) {
        // Show autocomplete for queries with 3+ characters
        maybeShowSuggestions(target, 'auto');
      } else {
        hidePopup();
      }
      
      handleInputChange(target);
    });

    element.addEventListener('paste', (event) => {
      if (!redactionManager.getEnabled()) {
        return;
      }

      setTimeout(() => {
        handleInputChange(event.target);
      }, 120);
    });

    const emptyOnAttach = isInputEmpty(element);
    if (emptyOnAttach) {
      maybeShowSuggestions(element, 'auto');
      if (document.activeElement === element) {
        maybeShowSuggestions(element, 'auto');
      }
    }
  };

  const tryAttach = () => {
    const inputElement = findAssistantInput();
    if (inputElement) {
      attachListeners(inputElement);
    } else {
      setTimeout(tryAttach, 1000);
    }
  };

  tryAttach();

  const observer = new MutationObserver(() => {
    const inputElement = findAssistantInput();
    if (inputElement) {
      attachListeners(inputElement);
    }

    if (currentTextarea && !currentTextarea.isConnected) {
      currentTextarea = null;
      userDismissed = false;
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
}

/**
 * Handle global click to hide popup
 */
document.addEventListener('click', (e) => {
  if (popupElement && e.target !== popupElement && !popupElement.contains(e.target)) {
    hidePopup();
  }
});

// Initialize on page load
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupTextareaListener);
} else {
  setupTextareaListener();
}
