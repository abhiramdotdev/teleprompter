/**
 * HistoryManager - wraps history, bookmark, and reading list retrieval.
 * Provides a single activity snapshot used across extension contexts.
 */

const DEFAULT_ACTIVITY_LIMITS = Object.freeze({ history: 40, bookmarks: 20, readingList: 20 });

export class HistoryManager {
  constructor() {
    this.googleSearchDomains = [
      'www.google.com',
      'google.com',
      'google.co.uk',
      'google.ca',
      'google.com.au'
    ];
    this.thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    this.hasDirectHistoryAccess = Boolean(chrome?.history?.search);
    this.hasDirectBookmarkAccess = Boolean(chrome?.bookmarks?.getTree);
    this.hasDirectReadingListAccess = Boolean(chrome?.readingList?.query);
  }

  async getActivitySnapshot(limits = {}) {
    const resolved = {
      history: this._normalizeLimit(limits.history, DEFAULT_ACTIVITY_LIMITS.history),
      bookmarks: this._normalizeLimit(limits.bookmarks, DEFAULT_ACTIVITY_LIMITS.bookmarks),
      readingList: this._normalizeLimit(limits.readingList, DEFAULT_ACTIVITY_LIMITS.readingList)
    };

    if (this.hasDirectHistoryAccess) {
      return this._getActivitySnapshotDirect(resolved);
    }

    return this._getActivitySnapshotViaMessage(resolved);
  }

  async getTopSearches(limit = 5) {
    try {
      const snapshot = await this.getSearchesFromLastMonthWithTimestamps();
      if (!Array.isArray(snapshot) || snapshot.length === 0) {
        return [];
      }

      const now = Date.now();
      const weighted = new Map();

      snapshot.forEach(({ query, timestamp }) => {
        if (!query) {
          return;
        }
        const ageInDays = (now - timestamp) / (24 * 60 * 60 * 1000);
        const recencyWeight = Math.exp(-ageInDays / 10);
        const current = weighted.get(query) || 0;
        weighted.set(query, current + recencyWeight);
      });

      return Array.from(weighted.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, this._normalizeLimit(limit, 5))
        .map(([query]) => query);
    } catch (error) {
      console.error('HistoryManager#getTopSearches error:', error);
      return [];
    }
  }

  async getAllGoogleSearches() {
    try {
      if (!this.hasDirectHistoryAccess) {
        const snapshot = await this.getActivitySnapshot({ history: 200, bookmarks: 0, readingList: 0 });
        return snapshot.history
          .filter((item) => item.isGoogleSearch && item.query)
          .map((item) => item.query);
      }

      const results = await chrome.history.search({ text: '', maxResults: 10000, startTime: 0 });
      return this._extractSearchQueries(results);
    } catch (error) {
      console.error('HistoryManager#getAllGoogleSearches error:', error);
      return [];
    }
  }

  async getSearchesFromLastMonth() {
    try {
      const data = await this.getSearchesFromLastMonthWithTimestamps();
      return data.map(({ query }) => query);
    } catch (error) {
      console.error('HistoryManager#getSearchesFromLastMonth error:', error);
      return [];
    }
  }

  async getSearchesFromLastMonthWithTimestamps() {
    try {
      if (!this.hasDirectHistoryAccess) {
        const snapshot = await this.getActivitySnapshot({ history: 300, bookmarks: 0, readingList: 0 });
        return snapshot.history
          .filter((item) => item.isGoogleSearch && item.query)
          .map((item) => ({ query: item.query, timestamp: item.lastVisitTime || Date.now() }));
      }

      const thirtyDaysAgo = Date.now() - this.thirtyDaysMs;
      const results = await chrome.history.search({ text: '', maxResults: 5000, startTime: thirtyDaysAgo });
      return this._extractSearchQueriesWithTimestamps(results);
    } catch (error) {
      console.error('HistoryManager#getSearchesFromLastMonthWithTimestamps error:', error);
      return [];
    }
  }

  async getSearchesByDateRange(startDate, endDate) {
    try {
      if (!(startDate instanceof Date) || !(endDate instanceof Date)) {
        return [];
      }

      if (!this.hasDirectHistoryAccess) {
        const snapshot = await this.getActivitySnapshot({ history: 500, bookmarks: 0, readingList: 0 });
        return snapshot.history
          .filter((item) => item.isGoogleSearch && item.query)
          .filter((item) => item.lastVisitTime >= startDate.getTime() && item.lastVisitTime <= endDate.getTime())
          .map((item) => item.query);
      }

      const results = await chrome.history.search({
        text: '',
        maxResults: 5000,
        startTime: startDate.getTime(),
        endTime: endDate.getTime()
      });
      return this._extractSearchQueries(results);
    } catch (error) {
      console.error('HistoryManager#getSearchesByDateRange error:', error);
      return [];
    }
  }

  async _getActivitySnapshotDirect(limits) {
    const [history, bookmarks, readingList] = await Promise.all([
      this._queryHistory(limits.history),
      this._queryBookmarks(limits.bookmarks),
      this._queryReadingList(limits.readingList)
    ]);

    return {
      history,
      bookmarks,
      readingList,
      generatedAt: Date.now()
    };
  }

  async _getActivitySnapshotViaMessage(limits) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { type: 'GET_ACTIVITY_SNAPSHOT', limits },
        (response) => {
          if (chrome.runtime.lastError) {
            console.error('HistoryManager#getActivitySnapshot messaging error:', chrome.runtime.lastError);
            resolve(this._emptySnapshot());
            return;
          }

          if (response?.success) {
            resolve(response.data ?? this._emptySnapshot());
            return;
          }

          console.error('HistoryManager#getActivitySnapshot response error:', response?.error);
          resolve(this._emptySnapshot());
        }
      );
    });
  }

  async _queryHistory(limit) {
    if (!this.hasDirectHistoryAccess || limit === 0) {
      return [];
    }

    try {
      const startTime = Date.now() - this.thirtyDaysMs;
      const raw = await chrome.history.search({
        text: '',
        maxResults: Math.max(limit * 3, limit),
        startTime
      });

      return raw
        .filter((entry) => Boolean(entry?.url))
        .sort((a, b) => (b.lastVisitTime || 0) - (a.lastVisitTime || 0))
        .slice(0, limit)
        .map((entry) => this._mapHistoryEntry(entry));
    } catch (error) {
      console.error('HistoryManager#_queryHistory error:', error);
      return [];
    }
  }

  async _queryBookmarks(limit) {
    if (!this.hasDirectBookmarkAccess || limit === 0) {
      return [];
    }

    try {
      const candidates = await chrome.bookmarks.getRecent(Math.max(limit, 1));
      return candidates
        .filter((node) => Boolean(node.url))
        .sort((a, b) => (b.dateAdded || 0) - (a.dateAdded || 0))
        .slice(0, limit)
        .map((node) => ({
          type: 'bookmark',
          title: node.title || node.url,
          url: node.url,
          host: this._safeHostname(node.url),
          dateAdded: node.dateAdded || 0,
          lastUsed: node.dateLastUsed || 0
        }));
    } catch (error) {
      console.error('HistoryManager#_queryBookmarks error:', error);
      return [];
    }
  }

  async _queryReadingList(limit) {
    if (!this.hasDirectReadingListAccess || limit === 0) {
      return [];
    }

    try {
      const items = await chrome.readingList.query({});
      return items
        .sort((a, b) => (b.lastUpdateTime || 0) - (a.lastUpdateTime || 0))
        .slice(0, limit)
        .map((item) => ({
          type: 'readingList',
          title: item.title || item.url,
          url: item.url,
          host: this._safeHostname(item.url),
          creationTime: item.creationTime || 0,
          lastUpdateTime: item.lastUpdateTime || 0,
          hasBeenRead: Boolean(item.hasBeenRead)
        }));
    } catch (error) {
      console.error('HistoryManager#_queryReadingList error:', error);
      return [];
    }
  }

  _mapHistoryEntry(entry) {
    const urlInfo = this._parseUrl(entry.url);
    const isGoogleSearch = urlInfo.isGoogleSearch;
    const query = isGoogleSearch && urlInfo.urlObj ? this._getQueryFromUrl(urlInfo.urlObj) : null;

    return {
      type: 'history',
      title: entry.title || urlInfo.display,
      url: entry.url,
      host: urlInfo.host,
      lastVisitTime: entry.lastVisitTime || 0,
      visitCount: entry.visitCount || 0,
      typedCount: entry.typedCount || 0,
      isGoogleSearch,
      query
    };
  }

  _parseUrl(rawUrl) {
    try {
      const urlObj = new URL(rawUrl);
      const host = urlObj.hostname;
      return {
        urlObj,
        host,
        display: host,
        isGoogleSearch: this._isGoogleSearch(host)
      };
    } catch (error) {
      return {
        urlObj: null,
        host: '',
        display: rawUrl,
        isGoogleSearch: false
      };
    }
  }

  _safeHostname(rawUrl) {
    try {
      return new URL(rawUrl).hostname;
    } catch (error) {
      return '';
    }
  }

  _normalizeLimit(value, fallback) {
    if (!Number.isFinite(value)) {
      return fallback;
    }
    const parsed = Math.max(0, Math.floor(value));
    return parsed > 0 ? parsed : fallback;
  }

  _extractSearchQueries(results) {
    if (!Array.isArray(results)) {
      return [];
    }

    const queries = [];
    results.forEach((item) => {
      if (!item?.url) {
        return;
      }

      const urlInfo = this._parseUrl(item.url);
      if (!urlInfo.isGoogleSearch || !urlInfo.urlObj) {
        return;
      }

      const query = this._getQueryFromUrl(urlInfo.urlObj);
      if (query) {
        queries.push(query);
      }
    });
    return queries;
  }

  _extractSearchQueriesWithTimestamps(results) {
    if (!Array.isArray(results)) {
      return [];
    }

    const queries = [];
    results.forEach((item) => {
      if (!item?.url) {
        return;
      }

      const urlInfo = this._parseUrl(item.url);
      if (!urlInfo.isGoogleSearch || !urlInfo.urlObj) {
        return;
      }

      const query = this._getQueryFromUrl(urlInfo.urlObj);
      if (query) {
        queries.push({ query, timestamp: item.lastVisitTime || Date.now() });
      }
    });
    return queries;
  }

  _getQueryFromUrl(url) {
    if (!url) {
      return '';
    }

    const potentialParams = ['q', 'search'];
    for (const param of potentialParams) {
      const value = url.searchParams.get(param);
      if (value) {
        return decodeURIComponent(value)
          .trim()
          .replace(/\s+(inurl:|site:|intitle:|filetype:|cache:|link:)\S*/g, '')
          .trim();
      }
    }

    return '';
  }

  _isGoogleSearch(hostname) {
    if (!hostname) {
      return false;
    }
    return this.googleSearchDomains.some((domain) => hostname.endsWith(domain));
  }

  _emptySnapshot() {
    return {
      history: [],
      bookmarks: [],
      readingList: [],
      generatedAt: Date.now()
    };
  }
}

