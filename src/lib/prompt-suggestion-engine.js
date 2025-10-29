/**
 * PromptSuggestionEngine - builds prompt ideas from recent browsing signals.
 */

import { HistoryManager } from './history-manager.js';

const CACHE_TTL = 10 * 60 * 1000; // 10 minutes

export class PromptSuggestionEngine {
  constructor() {
    this.historyManager = new HistoryManager();
    this.cache = {
      suggestions: null,
      timestamp: 0
    };
    this.summarizer = null;
  }

  async generateSuggestions(context = '') {
    if (this._cacheIsFresh()) {
      return this.cache.suggestions;
    }

    try {
      const snapshot = await this.historyManager.getActivitySnapshot({ history: 60, bookmarks: 20, readingList: 20 });
      const suggestions = this._buildSuggestions(snapshot, context);
      this._writeCache(suggestions);
      return suggestions;
    } catch (error) {
      console.error('PromptSuggestionEngine#generateSuggestions error:', error);
      const fallback = this._fallbackSuggestions();
      this._writeCache(fallback);
      return fallback;
    }
  }

  async summarizeContext(text) {
    try {
      if (!text || !('Summarizer' in window)) {
        return this._shortenText(text, 40);
      }

      const availability = await window.Summarizer.availability();
      if (availability === 'unavailable') {
        return this._shortenText(text, 40);
      }

      if (!this.summarizer) {
        this.summarizer = await window.Summarizer.create({
          type: 'tldr',
          format: 'plain-text',
          length: 'short'
        });
      }

      return await this.summarizer.summarize(text);
    } catch (error) {
      console.error('PromptSuggestionEngine#summarizeContext error:', error);
      return this._shortenText(text, 40);
    }
  }

  destroy() {
    if (this.summarizer && typeof this.summarizer.destroy === 'function') {
      try {
        this.summarizer.destroy();
      } catch (error) {
        console.error('PromptSuggestionEngine#destroy error:', error);
      }
    }

    this.summarizer = null;
    this.cache.suggestions = null;
    this.cache.timestamp = 0;
  }

  _buildSuggestions(snapshot, context) {
    const suggestions = [];
    const seen = new Set();

    const add = (text) => {
      const clipped = this._clip(text);
      if (!clipped || seen.has(clipped)) {
        return;
      }
      seen.add(clipped);
      suggestions.push(clipped);
    };

    const history = Array.isArray(snapshot?.history) ? snapshot.history : [];
    const bookmarks = Array.isArray(snapshot?.bookmarks) ? snapshot.bookmarks : [];
    const readingList = Array.isArray(snapshot?.readingList) ? snapshot.readingList : [];

    const searches = history.filter((item) => item.isGoogleSearch && item.query)
      .sort((a, b) => (b.lastVisitTime || 0) - (a.lastVisitTime || 0));

    const latestSearch = searches[0] || null;
    const secondarySearch = searches[1] || null;

    const nonSearchHistory = history.filter((item) => !item.isGoogleSearch);
    const recentSite = nonSearchHistory[0] || null;

    const topBookmark = bookmarks[0] || null;
    const unreadReading = readingList.find((item) => item.hasBeenRead === false) || readingList[0] || null;

    const frequentHost = this._findFrequentHost(nonSearchHistory);

    if (latestSearch) {
      const latestLabel = this._shortenText(latestSearch.query, 8) || this._hostLabel(latestSearch.host);
      if (latestLabel) {
        add(`Extend "${latestLabel}" into a deeper prompt exploring next steps.`);
      }
    }

    if (frequentHost) {
      add(`Generate a focused checklist tailored to work on ${frequentHost} today.`);
    }

    if (topBookmark) {
      const bookmarkLabel = this._shortenText(topBookmark.title || topBookmark.host || topBookmark.url, 6);
      if (bookmarkLabel) {
        add(`Outline key takeaways from bookmarked "${bookmarkLabel}" before you resume.`);
      }
    }

    if (unreadReading) {
      const readingLabel = this._shortenText(unreadReading.title || unreadReading.host || unreadReading.url, 6);
      if (readingLabel) {
        add(`Draft highlights from reading list item "${readingLabel}" to speed review.`);
      }
    }

    if (recentSite) {
      const hostLabel = this._hostLabel(recentSite.host) || this._shortenText(recentSite.title || recentSite.url, 4);
      if (hostLabel) {
        add(`Ask for guidance specific to ${hostLabel} based on the page you just opened.`);
      }
    }

    if (secondarySearch) {
      const secondaryLabel = this._shortenText(secondarySearch.query, 8) || this._hostLabel(secondarySearch.host);
      if (secondaryLabel) {
        add(`Compare approaches for "${secondaryLabel}" and pick the best fit.`);
      }
    }

    if (context && suggestions.length < 5) {
      add(`Transform the current context into action items so you can move faster.`);
    }

    const fallback = this._fallbackSuggestions();
    for (const item of fallback) {
      if (suggestions.length >= 5) {
        break;
      }
      add(item);
    }

    return suggestions.slice(0, 5);
  }

  _findFrequentHost(entries) {
    if (!Array.isArray(entries) || entries.length === 0) {
      return '';
    }

    const tally = new Map();
    entries.forEach((entry) => {
      if (!entry?.host) {
        return;
      }
      const host = this._hostLabel(entry.host);
      if (!host) {
        return;
      }
      tally.set(host, (tally.get(host) || 0) + 1);
    });

    const [host] = Array.from(tally.entries())
      .filter(([key]) => !key.endsWith('google.com'))
      .sort((a, b) => b[1] - a[1])[0] || [];

    return host || '';
  }

  _hostLabel(hostname) {
    if (!hostname) {
      return '';
    }
    return hostname.replace(/^www\./, '');
  }

  _clip(text) {
    if (!text) {
      return '';
    }
    const words = text.split(/\s+/);
    if (words.length <= 18) {
      return text.trim();
    }
    return words.slice(0, 18).join(' ').trim();
  }

  _shortenText(text, maxWords) {
    if (!text) {
      return '';
    }
    const words = String(text).trim().split(/\s+/);
    if (words.length <= maxWords) {
      return words.join(' ');
    }
  return `${words.slice(0, maxWords).join(' ')}...`;
  }

  _fallbackSuggestions() {
    return [
      'Clarify what you are solving before writing the prompt.',
      'List assumptions that might break your current plan.',
      'Draft validation steps so you can test the outcome quickly.',
      'Identify data or examples to attach to your next prompt.',
      'Spot gaps in understanding and ask the assistant to fill them.'
    ];
  }

  _cacheIsFresh() {
    return Boolean(this.cache.timestamp && this.cache.suggestions && Date.now() - this.cache.timestamp < CACHE_TTL);
  }

  _writeCache(suggestions) {
    this.cache.suggestions = Array.isArray(suggestions) ? suggestions.slice(0, 5) : this._fallbackSuggestions();
    this.cache.timestamp = Date.now();
  }
}

