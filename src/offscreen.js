/**
 * Offscreen Document for Background Page Processing
 * Handles DOM-intensive operations independent of tab lifecycle
 */

console.info('[Offscreen] Script starting to load...');

import { PageContextProcessor } from './lib/page-context-processor.js';

console.info('[Offscreen] Offscreen document initialized');

const processor = new PageContextProcessor();
const processingQueue = new Map(); // url -> {status, startedAt, result}

// Listen for processing requests from background
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.info('[Offscreen] Message listener triggered', {
    hasMessage: !!message,
    target: message?.target,
    type: message?.type,
    hasSender: !!sender
  });
  
  if (message.target !== 'offscreen') {
    console.info('[Offscreen] Message not for offscreen, ignoring', { target: message.target });
    return;
  }

  console.info('[Offscreen] Received message:', message.type);

  switch (message.type) {
    case 'PROCESS_PAGE':
      console.info('[Offscreen] Starting PROCESS_PAGE handler');
      handleProcessPage(message.data)
        .then(result => {
          console.info('[Offscreen] PROCESS_PAGE completed successfully');
          sendResponse({ success: true, result });
        })
        .catch(error => {
          console.error('[Offscreen] PROCESS_PAGE failed:', {
            errorName: error.name,
            errorMessage: error.message,
            errorStack: error.stack
          });
          sendResponse({ success: false, error: error.message });
        });
      return true; // Keep channel open for async response

    case 'CHECK_STATUS':
      const status = processingQueue.get(message.url);
      sendResponse({ 
        success: true, 
        status: status || { status: 'not-found' }
      });
      return false;

    case 'CLEAR_QUEUE':
      processingQueue.clear();
      sendResponse({ success: true });
      return false;

    default:
      console.warn('[Offscreen] Unknown message type:', message.type);
      sendResponse({ success: false, error: 'Unknown message type' });
      return false;
  }
});

/**
 * Process a page in the background
 */
async function handleProcessPage(data) {
  const { url, html, title, timestamp } = data;

  console.info('[Offscreen] Starting page processing', {
    url,
    htmlLength: html?.length || 0,
    title,
    queueSize: processingQueue.size
  });

  // Check if already processing
  const existing = processingQueue.get(url);
  if (existing && existing.status === 'processing') {
    console.info('[Offscreen] Already processing this URL', { url });
    return {
      status: 'in-progress',
      startedAt: existing.startedAt,
      message: 'Processing already in progress for this URL'
    };
  }

  // Mark as processing
  processingQueue.set(url, {
    status: 'processing',
    startedAt: Date.now(),
    url,
    title
  });

  try {
    // Validate HTML content
    if (!html || typeof html !== 'string' || html.trim().length === 0) {
      throw new Error('Invalid or empty HTML content');
    }

    // Create a temporary DOM element to parse HTML
    const tempDiv = document.createElement('div');
    try {
      tempDiv.innerHTML = html;
    } catch (parseError) {
      console.error('[Offscreen] Failed to parse HTML:', parseError);
      throw new Error(`HTML parsing failed: ${parseError.message}`);
    }

    // Simulate document context for processor
    const originalDoc = window.document;
    const originalLocation = window.location;

    // Create mock document context
    const mockDocument = {
      ...originalDoc,
      body: tempDiv,
      title: title || '',
      querySelector: (selector) => tempDiv.querySelector(selector),
      querySelectorAll: (selector) => tempDiv.querySelectorAll(selector)
    };

    const mockWindow = {
      ...window,
      document: mockDocument,
      location: { href: url }
    };

    // Process with mocked context
    const result = await processWithContext(mockWindow, mockDocument, url, title);

    // Mark as completed
    processingQueue.set(url, {
      status: 'completed',
      startedAt: processingQueue.get(url).startedAt,
      completedAt: Date.now(),
      url,
      title,
      result
    });

    console.info('[Offscreen] Processing completed', {
      url,
      hasSummary: !!result?.summary,
      followUpsCount: result?.followUps?.length || 0
    });

    // Send result back to background
    chrome.runtime.sendMessage({
      target: 'background',
      type: 'PROCESSING_COMPLETE',
      url,
      result
    });

    // Clean up old completed entries after 5 minutes
    setTimeout(() => {
      const entry = processingQueue.get(url);
      if (entry && entry.status === 'completed') {
        processingQueue.delete(url);
      }
    }, 5 * 60 * 1000);

    return {
      status: 'completed',
      result
    };

  } catch (error) {
    console.error('[Offscreen] Processing error:', error);

    processingQueue.set(url, {
      status: 'failed',
      startedAt: processingQueue.get(url)?.startedAt || Date.now(),
      failedAt: Date.now(),
      url,
      title,
      error: error.message
    });

    // Clean up failed entries after 1 minute
    setTimeout(() => {
      processingQueue.delete(url);
    }, 60 * 1000);

    throw error;
  }
}

/**
 * Process page with mocked context
 */
async function processWithContext(mockWindow, mockDocument, url, title) {
  // Use processor's internal methods with mocked context
  const capture = captureContent(mockDocument);
  
  if (!capture || !capture.text || capture.text.length < 400) {
    console.info('[Offscreen] Insufficient content', {
      textLength: capture?.text?.length || 0
    });
    return null;
  }

  // Generate insights using Prompt API
  const generated = await processor._generateInsightsWithPromptApi(
    capture.markdown,
    capture.text
  );

  if (!generated || !generated.summary) {
    console.error('[Offscreen] Failed to generate insights');
    return null;
  }

  const insight = {
    url,
    title: title || '',
    capturedAt: Date.now(),
    summary: generated.summary,
    entities: generated.entities || [],
    category: generated.category || '',
    followUps: generated.followUps || [],
    sourceExcerpt: capture.markdown.slice(0, 4000),
    selection: capture.selection
  };

  return insight;
}

/**
 * Capture content from DOM (similar to PageContextProcessor)
 */
function captureContent(document) {
  if (!document?.body) {
    return null;
  }

  const selection = selectMainElement(document);
  if (!selection?.element) {
    return null;
  }

  const html = selection.element.innerHTML || '';
  if (!html.trim()) {
    return null;
  }

  // Convert to markdown (simplified)
  const text = selection.element.textContent || '';
  const cleaned = text.replace(/\s+/g, ' ').trim();

  // Simple markdown conversion
  const markdown = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    text: cleaned,
    markdown,
    selection: {
      descriptor: selection.descriptor,
      reason: selection.reason,
      textLength: cleaned.length
    }
  };
}

/**
 * Select main content element (simplified)
 */
function selectMainElement(document) {
  const minLength = 200;
  const prioritySelectors = [
    'main',
    '[role="main"]',
    'article',
    '#main',
    '.main-content',
    '.article',
    '#content'
  ];

  for (const selector of prioritySelectors) {
    const candidate = document.querySelector(selector);
    if (!candidate) continue;

    const text = candidate.textContent || '';
    const length = text.replace(/\s+/g, ' ').trim().length;

    if (length >= minLength) {
      return {
        element: candidate,
        descriptor: describeElement(candidate),
        reason: `selector:${selector}`,
        textLength: length
      };
    }
  }

  // Fallback to body
  const body = document.body;
  if (body) {
    const text = body.textContent || '';
    return {
      element: body,
      descriptor: 'body',
      reason: 'fallback:body',
      textLength: text.replace(/\s+/g, ' ').trim().length
    };
  }

  return null;
}

/**
 * Describe element for logging
 */
function describeElement(element) {
  if (!element) return 'unknown';
  
  const tag = element.tagName ? element.tagName.toLowerCase() : 'node';
  const id = element.id ? `#${element.id}` : '';
  const classList = Array.from(element.classList || [])
    .slice(0, 2)
    .map(c => `.${c}`)
    .join('');
  
  return `${tag}${id}${classList}`;
}

console.info('[Offscreen] Ready to process pages');