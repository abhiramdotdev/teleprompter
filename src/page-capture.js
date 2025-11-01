/**
 * Page Capture Script - Delegates processing to background worker
 * No longer processes content directly - all work moved to offscreen document
 */

const CAPTURE_FLAG = '__promptSuggesterCapture';
const MIN_TIME_ON_PAGE = 10000; // 10 seconds
const MAX_WAIT_TIME = 30000; // 30 seconds maximum
const PROCESSED_URLS_KEY = 'processedUrls';
const URL_CACHE_DURATION = 24 * 60 * 60 * 1000; // 24 hours

if (!window[CAPTURE_FLAG]) {
  window[CAPTURE_FLAG] = true;

  let pageLoadTime = Date.now();
  let userEngaged = false;
  let processingScheduled = false;

  // Check if this URL was recently processed or is currently processing
  async function wasRecentlyProcessedOrQueued() {
    return new Promise((resolve) => {
      chrome.storage.local.get([PROCESSED_URLS_KEY], (result) => {
        if (chrome.runtime.lastError) {
          resolve(false);
          return;
        }

        const processedUrls = result[PROCESSED_URLS_KEY] || {};
        const currentUrl = window.location.href;
        const lastProcessed = processedUrls[currentUrl];

        if (lastProcessed && (Date.now() - lastProcessed < URL_CACHE_DURATION)) {
          console.info('[PageCapture] Skipping - URL processed recently', {
            url: currentUrl,
            lastProcessed: new Date(lastProcessed).toISOString()
          });
          resolve(true);
          return;
        }

        // Also check if currently being processed
        chrome.runtime.sendMessage({
          type: 'CHECK_PROCESSING_STATUS',
          url: currentUrl
        }, (response) => {
          if (chrome.runtime.lastError) {
            resolve(false);
            return;
          }

          if (response?.status === 'processing') {
            console.info('[PageCapture] Skipping - URL currently being processed', {
              url: currentUrl,
              queuedAt: response.queuedAt
            });
            resolve(true);
          } else {
            resolve(false);
          }
        });
      });
    });
  }

  // Mark URL as processed
  function markUrlAsProcessed() {
    chrome.storage.local.get([PROCESSED_URLS_KEY], (result) => {
      const processedUrls = result[PROCESSED_URLS_KEY] || {};
      const currentUrl = window.location.href;
      processedUrls[currentUrl] = Date.now();

      // Clean up old entries
      const now = Date.now();
      Object.keys(processedUrls).forEach((url) => {
        if (now - processedUrls[url] > URL_CACHE_DURATION) {
          delete processedUrls[url];
        }
      });

      chrome.storage.local.set({ [PROCESSED_URLS_KEY]: processedUrls });
    });
  }

  const kickoff = async () => {
    if (processingScheduled) {
      return;
    }
    processingScheduled = true;

    // Check if already processed or queued
    const alreadyHandled = await wasRecentlyProcessedOrQueued();
    if (alreadyHandled) {
      return;
    }

    console.info('[PageCapture] Delegating to background for processing', {
      timeOnPage: Date.now() - pageLoadTime,
      userEngaged,
      url: window.location.href
    });

    try {
      // Capture HTML and delegate to background
      const html = document.documentElement.outerHTML;
      const title = document.title?.trim() || '';
      const url = window.location.href;

      console.info('[PageCapture] Captured content', {
        url,
        title,
        htmlLength: html?.length || 0,
        hasHtml: !!html
      });

      // Validate content before sending
      if (!html || html.trim().length === 0) {
        console.warn('[PageCapture] Skipping - empty HTML content');
        return;
      }

      if (html.length < 100) {
        console.warn('[PageCapture] Skipping - insufficient HTML content', { length: html.length });
        return;
      }

      console.info('[PageCapture] Sending to background for processing');

      // Send to background for queuing in offscreen document
      chrome.runtime.sendMessage({
        type: 'QUEUE_PAGE_PROCESSING',
        url,
        html,
        title
      }, (response) => {
        if (chrome.runtime.lastError) {
          console.error('[PageCapture] Failed to queue processing:', {
            error: chrome.runtime.lastError,
            errorMessage: chrome.runtime.lastError.message
          });
          return;
        }

        console.info('[PageCapture] Received response from background', {
          status: response?.status,
          message: response?.message
        });

        if (response?.status === 'queued') {
          console.info('[PageCapture] Processing queued successfully');
          markUrlAsProcessed();
        } else if (response?.status === 'in-progress') {
          console.info('[PageCapture] Already in progress:', response.message);
        } else if (response?.status === 'error') {
          console.error('[PageCapture] Processing error:', response.message);
        }
      });

    } catch (error) {
      console.error('[PageCapture] page capture error:', {
        errorName: error.name,
        errorMessage: error.message,
        errorStack: error.stack
      });
    }
  };

  // Track user engagement
  const engagementEvents = ['click', 'scroll', 'keypress', 'mousemove', 'touchstart'];
  
  function handleEngagement() {
    if (userEngaged) {
      return;
    }

    userEngaged = true;
    console.info('[PageCapture] User engagement detected');

    // If minimum time has elapsed, process immediately
    const timeOnPage = Date.now() - pageLoadTime;
    if (timeOnPage >= MIN_TIME_ON_PAGE) {
      console.info('[PageCapture] Min time elapsed, processing now');
      kickoff();
    } else {
      // Wait for remaining time
      const remainingTime = MIN_TIME_ON_PAGE - timeOnPage;
      console.info('[PageCapture] Waiting additional', remainingTime, 'ms');
      setTimeout(kickoff, remainingTime);
    }

    // Remove engagement listeners
    engagementEvents.forEach((event) => {
      document.removeEventListener(event, handleEngagement, { capture: true, passive: true });
    });
  }

  // Set up engagement tracking
  function setupEngagementTracking() {
    engagementEvents.forEach((event) => {
      document.addEventListener(event, handleEngagement, { capture: true, passive: true, once: true });
    });

    // Fallback: process after max wait time even without engagement
    setTimeout(() => {
      if (!userEngaged) {
        console.info('[PageCapture] Max wait time reached, processing without engagement');
        kickoff();
      }
    }, MAX_WAIT_TIME);
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setupEngagementTracking();
  } else {
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'complete' || document.readyState === 'interactive') {
        setupEngagementTracking();
      }
    }, { once: true });
  }
}
