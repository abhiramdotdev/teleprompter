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
  // Remove zero-width characters to avoid treating caret markers as input
  const stripped = value.replace(/[\u200B-\u200D\uFEFF]/g, '');
  return stripped.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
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
const AI_COMPLETION_DEBOUNCE_MS = 600;
let aiCompletionTimeout = null;
let aiCompletionRequestId = 0;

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
  
  // Detect if page prefers dark mode
  const isDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const bgColor = isDark ? 'rgba(17, 24, 39, 0.85)' : 'rgba(255, 255, 255, 0.85)';
  const borderColor = isDark ? 'rgba(31, 41, 55, 0.8)' : 'rgba(227, 230, 248, 0.8)';
  const textPrimary = isDark ? '#e5e7ff' : '#1f2937';
  const textSecondary = isDark ? '#9ca3c4' : '#6b7280';
  
  popup.style.cssText = `
    position: fixed;
    display: none;
    background: ${bgColor};
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border: 1px solid ${borderColor};
    border-radius: 12px;
    box-shadow: 0 8px 32px rgba(15, 23, 42, 0.18);
    z-index: 999999;
    max-height: 320px;
    overflow-y: auto;
    min-width: 280px;
    max-width: 420px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    transition: opacity 0.2s ease, transform 0.2s ease;
  `;
  
  const header = document.createElement('div');
  header.className = 'prompt-suggester-header';
  header.style.cssText = `
    padding: 8px 12px;
    border-bottom: 1px solid ${borderColor};
    font-size: 11px;
    font-weight: 600;
    color: ${textSecondary};
    text-transform: uppercase;
    letter-spacing: 0.5px;
    position: sticky;
    top: 0;
    background: ${bgColor};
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
    color: ${textSecondary};
    font-size: 16px;
    line-height: 1;
    cursor: pointer;
    padding: 0 4px;
    transition: color 0.2s ease;
  `;
  
  closeButton.addEventListener('mouseover', () => {
    closeButton.style.color = textPrimary;
  });
  
  closeButton.addEventListener('mouseout', () => {
    closeButton.style.color = textSecondary;
  });

  closeButton.addEventListener('click', () => {
    userDismissed = true;
    hidePopup();
  });
  
  const content = document.createElement('div');
  content.id = 'promptSuggesterContent';
  
  // Prevent blur when clicking on popup
  popup.addEventListener('mousedown', (e) => {
    e.preventDefault();
  });
  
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
  
  const popupHeight = popupElement.offsetHeight || 320;
  const popupWidth = popupElement.offsetWidth || 300;
  const viewportHeight = window.innerHeight;
  const viewportWidth = document.documentElement.clientWidth;
  
  // Check if we should position above or below
  const spaceBelow = viewportHeight - rect.bottom;
  const spaceAbove = rect.top;
  const shouldPositionAbove = spaceBelow < popupHeight + 16 && spaceAbove > spaceBelow;
  
  let tentativeTop;
  if (shouldPositionAbove) {
    // Position above the input
    tentativeTop = rect.top + scrollTop - popupHeight - 8;
  } else {
    // Position below the input
    tentativeTop = rect.bottom + scrollTop + 8;
  }
  
  // Horizontal positioning
  let tentativeLeft = rect.left + scrollLeft;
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
    } else {
      // For very short input, keep showing base suggestions instead of hiding
      showSuggestions(element, reason);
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
        score: scoreQuestion(userInput, question),
        type: 'match'
      }))
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5); // Show up to 5 matches

    // Show autocomplete results
    if (!popupElement) {
      popupElement = createPopup();
    }

    currentTextarea = element;
    const contentDiv = popupElement.querySelector('#promptSuggesterContent');
    contentDiv.innerHTML = '';

    // Detect dark mode
    const isDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const bgHover = isDark ? 'rgba(31, 41, 55, 0.95)' : 'rgba(245, 247, 255, 0.95)';
    const borderColor = isDark ? 'rgba(31, 41, 55, 0.8)' : 'rgba(227, 230, 248, 0.8)';
    const textPrimary = isDark ? '#e5e7ff' : '#1f2937';
    const textSecondary = isDark ? '#9ca3c4' : '#6b7280';
    const accentColor = isDark ? '#818cf8' : '#4f46e5';

    // Show question bank matches immediately
    if (scoredQuestions.length > 0) {
      renderSuggestions(contentDiv, scoredQuestions, userInput, element, isDark, bgHover, borderColor, textPrimary, textSecondary, accentColor);
      
      positionPopup(element);
      
      // Smooth fade-in animation
      popupElement.style.opacity = '0';
      popupElement.style.transform = 'translateY(-4px)';
      popupElement.style.display = 'block';
      
      requestAnimationFrame(() => {
        popupElement.style.opacity = '1';
        popupElement.style.transform = 'translateY(0)';
      });
    }

    scheduleAICompletion({
      element,
      userInput,
      contentDiv,
      scoredQuestions,
      isDark,
      bgHover,
      borderColor,
      textPrimary,
      textSecondary,
      accentColor
    });

    // If no results at all, hide popup
    if (scoredQuestions.length === 0) {
      hidePopup();
    }
  }, 300); // 300ms debounce for smoother experience
}

/**
 * Render suggestion items
 */
function renderSuggestions(container, suggestions, userInput, element, isDark, bgHover, borderColor, textPrimary, textSecondary, accentColor) {
  suggestions.forEach((item, index) => {
    const suggestionItem = document.createElement('div');
    suggestionItem.className = 'prompt-suggester-item';
    
    if (item.type === 'completion') {
      // AI completion - show with special styling
      const contentContainer = document.createElement('div');
      
      const label = document.createElement('div');
      label.style.cssText = `
        font-size: 10px;
        color: ${accentColor};
        font-weight: 600;
        margin-bottom: 4px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
      `;
      label.textContent = '✨ AI Suggestion';
      
      const textDiv = document.createElement('div');
      textDiv.innerHTML = `<span style="color: ${textSecondary};">${escapeHtml(userInput)}</span><span style="color: ${textPrimary};"> ${escapeHtml(item.completion)}</span>`;
      
      contentContainer.appendChild(label);
      contentContainer.appendChild(textDiv);
      suggestionItem.appendChild(contentContainer);
    } else {
      // Question bank match - show with highlighting
      const highlighted = highlightMatches(item.text, userInput);
      suggestionItem.innerHTML = highlighted;
    }
    
    suggestionItem.style.cssText = `
      padding: 10px 12px;
      cursor: pointer;
      font-size: 13px;
      color: ${textPrimary};
      transition: all 0.15s ease;
      border-bottom: ${index < suggestions.length - 1 ? `1px solid ${borderColor}` : 'none'};
      line-height: 1.4;
    `;

    suggestionItem.addEventListener('mouseenter', () => {
      suggestionItem.style.backgroundColor = bgHover;
      suggestionItem.style.transform = 'translateX(2px)';
    });

    suggestionItem.addEventListener('mouseleave', () => {
      suggestionItem.style.backgroundColor = 'transparent';
      suggestionItem.style.transform = 'translateX(0)';
    });

    suggestionItem.addEventListener('click', () => {
      // Insert the suggestion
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

    container.appendChild(suggestionItem);
  });
}

function scheduleAICompletion({
  element,
  userInput,
  contentDiv,
  scoredQuestions,
  isDark,
  bgHover,
  borderColor,
  textPrimary,
  textSecondary,
  accentColor
}) {
  if (!contentDiv) {
    return;
  }

  if (aiCompletionTimeout) {
    clearTimeout(aiCompletionTimeout);
    aiCompletionTimeout = null;
  }

  const currentRequestId = ++aiCompletionRequestId;

  // Remove any lingering loader when scheduling a new completion request
  const existingLoader = contentDiv.querySelector('#ai-completion-loader');
  if (existingLoader) {
    existingLoader.remove();
  }

  if (userInput.length < 5) {
    return;
  }

  aiCompletionTimeout = setTimeout(async () => {
    let loadingTimeout = null;

    const showLoader = () => {
      // Double-check we're still the active request
      if (currentRequestId !== aiCompletionRequestId) {
        return;
      }

      if (!popupElement || popupElement.style.display !== 'block') {
        return;
      }

      // Remove any existing loader before adding a new one
      const existingLoaderInside = contentDiv.querySelector('#ai-completion-loader');
      if (existingLoaderInside) {
        existingLoaderInside.remove();
      }

      const loadingDiv = document.createElement('div');
      loadingDiv.id = 'ai-completion-loader';
      loadingDiv.style.cssText = `
        padding: 10px 12px;
        display: flex;
        align-items: center;
        gap: 8px;
        border-top: 1px solid ${borderColor};
        font-size: 11px;
        color: ${textSecondary};
      `;

      const spinner = document.createElement('div');
      spinner.style.cssText = `
        width: 12px;
        height: 12px;
        border: 2px solid ${borderColor};
        border-top-color: ${accentColor};
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
      `;

      const text = document.createElement('span');
      text.textContent = 'Generating AI suggestion...';

      loadingDiv.appendChild(spinner);
      loadingDiv.appendChild(text);
      contentDiv.insertBefore(loadingDiv, contentDiv.firstChild);
    };

    loadingTimeout = setTimeout(showLoader, 500);

    try {
      const aiCompletion = await generateCompletion(userInput);
      clearTimeout(loadingTimeout);

      if (currentRequestId !== aiCompletionRequestId) {
        return;
      }

      const loader = contentDiv.querySelector('#ai-completion-loader');
      if (loader) {
        loader.remove();
      }

      if (aiCompletion && aiCompletion.length > 0 && popupElement && popupElement.style.display === 'block') {
        const aiSuggestion = {
          text: userInput + ' ' + aiCompletion,
          type: 'completion',
          completion: aiCompletion
        };

        const allSuggestions = [aiSuggestion, ...scoredQuestions];
        contentDiv.innerHTML = '';
        renderSuggestions(contentDiv, allSuggestions, userInput, element, isDark, bgHover, borderColor, textPrimary, textSecondary, accentColor);
        
        // Reposition popup after adding AI suggestion
        positionPopup(element);
      }
    } catch (error) {
      clearTimeout(loadingTimeout);

      if (currentRequestId === aiCompletionRequestId) {
        const loader = contentDiv.querySelector('#ai-completion-loader');
        if (loader) {
          loader.remove();
        }
      }

      console.error('[AI Completion] Error:', error);
    } finally {
      if (currentRequestId === aiCompletionRequestId) {
        aiCompletionTimeout = null;
      }
    }
  }, AI_COMPLETION_DEBOUNCE_MS);
}

/**
 * Highlight matching words in the suggestion
 */
function highlightMatches(text, userInput) {
  const inputWords = userInput.toLowerCase().split(/\s+/).filter(w => w.length >= 3);
  
  if (inputWords.length === 0) {
    return escapeHtml(text);
  }
  
  // Detect dark mode for accent color
  const isDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const accentColor = isDark ? '#818cf8' : '#4f46e5';
  
  let highlighted = escapeHtml(text);
  
  inputWords.forEach(word => {
    const regex = new RegExp(`(${escapeRegex(word)})`, 'gi');
    highlighted = highlighted.replace(regex, `<strong style="font-weight: 600; color: ${accentColor};">$1</strong>`);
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
  if (popupElement && popupElement.style.display !== 'none') {
    // Smooth fade-out animation
    popupElement.style.opacity = '0';
    popupElement.style.transform = 'translateY(-4px)';
    
    setTimeout(() => {
      if (popupElement) {
        popupElement.style.display = 'none';
      }
    }, 200); // Match transition duration
  }
}

/**
 * Apply redaction to text if enabled
 * Returns an object with { text, redacted, method }
 */
async function applyRedaction(text) {
  if (!text || text.trim() === '') {
    return { text, redacted: false };
  }
  
  console.log('[Redaction] Applying redaction to text (length:', text.length, ')');
  
  try {
    const result = await redactionManager.redactText(text);
    console.log('[Redaction] Result:', result);
    return result;
  } catch (error) {
    console.error('[Redaction] Error applying redaction:', error);
    return { text, redacted: false, error: error.message };
  }
}

/**
 * Handle input changes and apply redaction
 */
let redactionTimeout = null;
let lastRedactedValue = '';
let lastProcessedText = '';
let redactionIndicator = null;
let aiSession = null; // Cache AI session for completions

/**
 * Get or create AI session for completions
 */
async function getAISession() {
  if (aiSession) {
    return aiSession;
  }

  try {
    if (!window.LanguageModel) {
      console.log('[AI Completion] LanguageModel API not available');
      return null;
    }

    const availability = await window.LanguageModel.availability();
    if (availability === 'no' || availability === 'unavailable') {
      console.log('[AI Completion] Model not available:', availability);
      return null;
    }

    // Ensure question bank is loaded
    if (!questionBank || questionBank.length === 0) {
      await loadQuestionBank();
    }

    // Get question bank examples for context
    const exampleQuestions = questionBank.length > 0
      ? questionBank.slice(0, 15).map(q => `  - ${q.text}`).join('\n')
      : '  - What is this page about?\n  - Summarize the main points\n  - What are the key features?';

    aiSession = await window.LanguageModel.create({
      initialPrompts: [
        { 
          role: 'system', 
          content: `You are a helpful assistant that completes user queries naturally and intelligently. Your goal is to complete partial sentences or questions into full, coherent, and contextually relevant statements.

Here are examples of typical questions users ask:
${exampleQuestions}

When given a partial query, analyze the context and pattern, then provide a completion that:
1. Forms a complete, grammatically correct sentence
2. Aligns with similar questions from the examples above
3. Is natural and conversational
4. Focuses on information-seeking or analytical queries

Only provide the completion text (the words that come after the user's input). Do not repeat the user's input. Keep completions concise and natural.`
        }
      ]
    });

    console.log('[AI Completion] Session created successfully with question bank context');
    return aiSession;
  } catch (error) {
    console.error('[AI Completion] Error creating session:', error);
    return null;
  }
}

/**
 * Generate AI completion for partial query
 */
async function generateCompletion(partialQuery) {
  try {
    const session = await getAISession();
    if (!session) {
      return null;
    }

    const prompt = `Complete this query naturally (provide only the completion, not the full query): "${partialQuery}"`;
    const result = await session.prompt(prompt);
    
    if (result && result.trim()) {
      // Clean up the result - remove quotes and the original query if repeated
      let completion = result.trim()
        .replace(/^["']|["']$/g, '') // Remove surrounding quotes
        .replace(new RegExp(`^${escapeRegex(partialQuery)}\\s*`, 'i'), ''); // Remove repeated input
      
      return completion;
    }
    
    return null;
  } catch (error) {
    console.error('[AI Completion] Error generating completion:', error);
    return null;
  }
}

/**
 * Create or get the redaction loading indicator
 */
function getRedactionIndicator() {
  if (redactionIndicator && document.body.contains(redactionIndicator)) {
    return redactionIndicator;
  }

  const indicator = document.createElement('div');
  indicator.id = 'redaction-indicator';
  
  // Detect if page prefers dark mode
  const isDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const bgColor = isDark ? '#111827' : '#ffffff';
  const textColor = isDark ? '#e5e7ff' : '#1f2937';
  const accentColor = isDark ? '#818cf8' : '#4f46e5';
  const borderColor = isDark ? '#1f2937' : '#e3e6f8';
  
  indicator.style.cssText = `
    position: fixed;
    bottom: 20px;
    right: 20px;
    background: ${bgColor};
    color: ${textColor};
    padding: 12px 18px;
    border-radius: 12px;
    border: 1px solid ${borderColor};
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    font-size: 13px;
    font-weight: 500;
    z-index: 2147483647;
    display: none;
    align-items: center;
    gap: 10px;
    transition: opacity 0.3s ease, transform 0.3s ease;
    opacity: 0;
    transform: translateY(10px);
  `;

  // Add spinner
  const spinner = document.createElement('div');
  spinner.style.cssText = `
    width: 16px;
    height: 16px;
    border: 2px solid ${isDark ? 'rgba(229, 231, 255, 0.3)' : 'rgba(79, 70, 229, 0.3)'};
    border-top-color: ${accentColor};
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  `;

  // Add animation keyframes
  const style = document.createElement('style');
  style.textContent = `
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
  `;
  document.head.appendChild(style);

  const text = document.createElement('span');
  text.textContent = 'Redacting sensitive data...';

  indicator.appendChild(spinner);
  indicator.appendChild(text);
  document.body.appendChild(indicator);

  redactionIndicator = indicator;
  return indicator;
}

/**
 * Show redaction indicator
 */
function showRedactionIndicator() {
  const indicator = getRedactionIndicator();
  indicator.style.display = 'flex';
  // Trigger reflow
  void indicator.offsetWidth;
  indicator.style.opacity = '1';
  indicator.style.transform = 'translateY(0)';
}

/**
 * Hide redaction indicator
 */
function hideRedactionIndicator(success = true, message = null) {
  const indicator = getRedactionIndicator();
  
  if (message) {
    // Show success/error message briefly
    const text = indicator.querySelector('span');
    const spinner = indicator.querySelector('div');
    
    if (spinner) spinner.style.display = 'none';
    if (text) text.textContent = message;
    
    // Detect dark mode for success/error colors
    const isDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    
    if (success) {
      indicator.style.background = isDark ? '#065f46' : '#d1fae5';
      indicator.style.color = isDark ? '#d1fae5' : '#065f46';
      indicator.style.borderColor = isDark ? '#047857' : '#a7f3d0';
    } else {
      indicator.style.background = isDark ? '#991b1b' : '#fee2e2';
      indicator.style.color = isDark ? '#fee2e2' : '#991b1b';
      indicator.style.borderColor = isDark ? '#dc2626' : '#fca5a5';
    }
    
    setTimeout(() => {
      indicator.style.opacity = '0';
      indicator.style.transform = 'translateY(10px)';
      setTimeout(() => {
        indicator.style.display = 'none';
        // Reset to default styles
        const bgColor = isDark ? '#111827' : '#ffffff';
        const textColor = isDark ? '#e5e7ff' : '#1f2937';
        const borderColor = isDark ? '#1f2937' : '#e3e6f8';
        indicator.style.background = bgColor;
        indicator.style.color = textColor;
        indicator.style.borderColor = borderColor;
        if (spinner) spinner.style.display = 'block';
      }, 300);
    }, 2000);
  } else {
    indicator.style.opacity = '0';
    indicator.style.transform = 'translateY(10px)';
    setTimeout(() => {
      indicator.style.display = 'none';
    }, 300);
  }
}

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
    
    // Show loading indicator
    showRedactionIndicator();
    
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

      console.log('[Redaction] Current text (length:', currentText.length, ')');

      // Skip if text hasn't changed or is same as last processed
      if (!currentText || currentText.trim() === '') {
        console.log('[Redaction] Skipping - text is empty');
        hideRedactionIndicator();
        return;
      }
      
      if (currentText === lastProcessedText) {
        console.log('[Redaction] Skipping - text unchanged from last processing');
        hideRedactionIndicator();
        return;
      }

      // Skip if already redacted
      if (currentText === lastRedactedValue) {
        console.log('[Redaction] Skipping - text already redacted');
        hideRedactionIndicator();
        return;
      }

      lastProcessedText = currentText;
      console.log('[Redaction] Processing new text...');

      // Apply redaction
      const result = await applyRedaction(currentText);
      
      // Only update if text actually changed
      if (result.redacted) {
        console.log('[Redaction] Text was modified, updating element');
        lastRedactedValue = result.text;
        
        // Update element with redacted text
        if (element.contentEditable === 'true' || element.isContentEditable) {
          // For contenteditable, preserve cursor position
          const selection = window.getSelection();
          const range = selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
          const cursorOffset = range ? range.startOffset : 0;
          
          console.log('[Redaction] Updating contenteditable, cursor at:', cursorOffset);
          element.textContent = result.text;
          
          // Restore cursor position
          try {
            const newRange = document.createRange();
            const textNode = element.firstChild || element;
            const offset = Math.min(cursorOffset, result.text.length);
            newRange.setStart(textNode, offset);
            newRange.collapse(true);
            selection.removeAllRanges();
            selection.addRange(newRange);
          } catch (error) {
            console.error('[Redaction] Error restoring cursor:', error);
          }
          
          // Trigger input events
          element.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          const cursorPos = element.selectionStart || 0;
          element.value = result.text;
          element.setSelectionRange(cursorPos, cursorPos);
          element.dispatchEvent(new Event('input', { bubbles: true }));
        }
        
        console.log('[Redaction] Text updated successfully');
        
        // Show success message
        const methodLabel = result.method === 'ai' ? 'AI-powered' : 'Pattern-based';
        hideRedactionIndicator(true, `✓ Redacted (${methodLabel})`);
      } else {
        console.log('[Redaction] No sensitive data found');
        hideRedactionIndicator(true, '✓ No sensitive data detected');
      }
    } catch (error) {
      console.error('[Redaction] Error processing text:', error);
      hideRedactionIndicator(false, '✗ Redaction failed');
    }
  }, 10000); // 10 second debounce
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
      
      // Reset userDismissed flag when focusing on empty input
      // This must happen BEFORE calling maybeShowSuggestions
      if (isInputEmpty(event.target)) {
        userDismissed = false;
        // Immediately show suggestions for empty input
        maybeShowSuggestions(event.target, 'auto');
      } else {
        // Small delay for non-empty inputs to ensure element is ready
        setTimeout(() => {
          if (document.activeElement === event.target) {
            maybeShowSuggestions(event.target, 'auto');
          }
        }, 50);
      }
    });
    
    element.addEventListener('click', (event) => {
      // Show suggestions on click if input is empty
      if (isInputEmpty(event.target)) {
        userDismissed = false;
        if (document.activeElement === event.target) {
          maybeShowSuggestions(event.target, 'auto');
        }
      }
    });

    element.addEventListener('blur', (event) => {
      setTimeout(() => {
        // Don't hide if we're clicking on the popup itself
        const relatedTarget = event.relatedTarget || document.activeElement;
        if (popupElement && popupElement.contains(relatedTarget)) {
          return;
        }
        
        if (popupElement && popupElement.style.display === 'block') {
          hidePopup();
        }
      }, 200);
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
        // Reset userDismissed when input becomes empty
        userDismissed = false;
        maybeShowSuggestions(target, 'auto');
      } else if (text.length >= 3) {
        // Show autocomplete for queries with 3+ characters
        maybeShowSuggestions(target, 'auto');
      } else {
        // For very short input, continue showing base suggestions
        maybeShowSuggestions(target, 'auto');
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

    // Show suggestions on initial attach if input is empty
    const emptyOnAttach = isInputEmpty(element);
    if (emptyOnAttach) {
      userDismissed = false; // Reset flag for empty input on attach
      maybeShowSuggestions(element, 'auto');
    }
    
    // Also show if the element is currently focused
    if (document.activeElement === element && emptyOnAttach) {
      // Give it a small delay to ensure the element is fully ready
      setTimeout(() => {
        if (isInputEmpty(element)) {
          userDismissed = false;
          maybeShowSuggestions(element, 'auto');
        }
      }, 100);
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
document.addEventListener('click', (event) => {
  if (!popupElement || popupElement.style.display === 'none') {
    return;
  }

  const rawTarget = event.target;
  const target = rawTarget?.nodeType === Node.TEXT_NODE ? rawTarget.parentElement : rawTarget;

  if (!target) {
    return;
  }

  // Ignore clicks inside the popup itself
  if (popupElement === target || popupElement.contains(target)) {
    return;
  }

  // Ignore clicks on the current textarea/contenteditable
  if (currentTextarea) {
    const normalizedTarget = target.nodeType === Node.TEXT_NODE ? target.parentElement : target;
    if (currentTextarea === normalizedTarget || currentTextarea.contains?.(normalizedTarget)) {
      return;
    }
  }

  hidePopup();
});

// Initialize on page load
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupTextareaListener);
} else {
  setupTextareaListener();
}
