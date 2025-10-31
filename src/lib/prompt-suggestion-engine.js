/**
 * PromptSuggestionEngine builds prompt ideas from recently captured page insights.
 */

import { pageInsightStore, RETENTION_DAYS } from './page-insight-store.js';
import { sanitizeQuestion } from './question-utils.js';

const CACHE_TTL = 2 * 60 * 1000; // Refresh suggestions frequently without excessive recomputation.
const MAX_SUGGESTIONS = 5;
const MAX_RECENT_INSIGHTS = 20;

export class PromptSuggestionEngine {
  constructor() {
    this.cache = {
      suggestions: [],
      timestamp: 0,
      signature: ''
    };
    this.summarizer = null;
  }

  async generateSuggestions(context = '') {
    try {
      const insights = await this._loadRecentInsights();
      const signature = this._buildSignature(insights);

      if (this._cacheIsFresh(signature)) {
        console.info('[PromptSuggestionEngine] Using cached suggestions', {
          count: this.cache.suggestions.length,
          signature
        });
        return this.cache.suggestions;
      }

      const suggestions = this._buildSuggestionsFromInsights(insights, context);
      this._writeCache(suggestions, signature);

      console.info('[PromptSuggestionEngine] Generated suggestions from insights', {
        totalInsights: insights.length,
        suggestionCount: suggestions.length
      });

      return suggestions;
    } catch (error) {
      console.error('PromptSuggestionEngine#generateSuggestions error:', error);
      const fallback = this._fallbackSuggestions();
      this._writeCache(fallback, 'fallback');
      return fallback;
    }
  }

  async summarizeContext(text) {
    if (!text) {
      return '';
    }

    try {
      if (!('Summarizer' in window)) {
        return this._shorten(text, 40);
      }

      const availability = await window.Summarizer.availability();
      if (availability === 'unavailable') {
        return this._shorten(text, 40);
      }

      if (!this.summarizer) {
        this.summarizer = await window.Summarizer.create({
          type: 'key-points',
          format: 'plain-text',
          length: 'short'
        });
      }

      return await this.summarizer.summarize(text);
    } catch (error) {
      console.error('PromptSuggestionEngine#summarizeContext error:', error);
      return this._shorten(text, 40);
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

    this.cache = { suggestions: [], timestamp: 0, signature: '' };
    this.summarizer = null;
  }

  invalidateCache() {
    this.cache = { suggestions: [], timestamp: 0, signature: '' };
  }

  async _loadRecentInsights() {
    const insights = await pageInsightStore.list(MAX_RECENT_INSIGHTS);
    return Array.isArray(insights) ? insights : [];
  }

  _buildSignature(insights) {
    if (!Array.isArray(insights) || insights.length === 0) {
      return 'empty';
    }
    const parts = insights
      .slice(0, 10)
      .map((item) => `${item?.url || ''}:${item?.capturedAt || 0}`);
    return parts.join('|');
  }

  _cacheIsFresh(signature) {
    if (!Array.isArray(this.cache.suggestions) || this.cache.suggestions.length === 0) {
      return false;
    }
    if (!signature || this.cache.signature !== signature) {
      return false;
    }
    return Date.now() - this.cache.timestamp < CACHE_TTL;
  }

  _writeCache(suggestions, signature) {
    this.cache = {
      suggestions: Array.isArray(suggestions) ? suggestions.slice(0, MAX_SUGGESTIONS) : [],
      timestamp: Date.now(),
      signature
    };
  }

  _buildSuggestionsFromInsights(insights, context) {
    const suggestions = [];
    const add = (text) => {
      const clipped = this._clip(text);
      if (!clipped || suggestions.includes(clipped)) {
        return;
      }
      suggestions.push(clipped);
    };

    console.info('[PromptSuggestionEngine] Building suggestions from insights', {
      insightCount: Array.isArray(insights) ? insights.length : 0,
      firstInsightSummary: insights?.[0]?.summary?.slice(0, 100),
      firstInsightFollowUps: insights?.[0]?.followUps?.length || 0
    });

    if (Array.isArray(insights) && insights.length > 0) {
      const topFollowUps = this._collectTopFollowUps(insights, 4);
      console.info('[PromptSuggestionEngine] Collected follow-ups', {
        count: topFollowUps.length,
        samples: topFollowUps.slice(0, 2)
      });
      topFollowUps.forEach(add);

      if (suggestions.length < MAX_SUGGESTIONS) {
        const latestSummaryPrompt = this._latestSummaryPrompt(insights[0]);
        if (latestSummaryPrompt) {
          console.info('[PromptSuggestionEngine] Added summary prompt:', latestSummaryPrompt.slice(0, 80));
          add(latestSummaryPrompt);
        }
      }

      if (suggestions.length < MAX_SUGGESTIONS) {
        const synthesisPrompt = this._synthesisPrompt(insights);
        if (synthesisPrompt) {
          console.info('[PromptSuggestionEngine] Added synthesis prompt');
          add(synthesisPrompt);
        }
      }

      if (suggestions.length < MAX_SUGGESTIONS) {
        const entityPrompts = this._entityPrompts(insights, 2);
        console.info('[PromptSuggestionEngine] Entity prompts', { count: entityPrompts.length });
        entityPrompts.forEach(add);
      }

      if (suggestions.length < MAX_SUGGESTIONS) {
        const categoryPrompt = this._categoryPrompt(insights);
        if (categoryPrompt) {
          console.info('[PromptSuggestionEngine] Added category prompt');
          add(categoryPrompt);
        }
      }
    }

    console.warn('[PromptSuggestionEngine] Suggestions before fallback', {
      count: suggestions.length,
      needsFallback: suggestions.length < MAX_SUGGESTIONS
    });

    if (context && suggestions.length < MAX_SUGGESTIONS) {
      add('Blend this question with your recent browsing takeaways to get a sharper AI reply.');
    }

    if (suggestions.length < MAX_SUGGESTIONS) {
      console.warn('[PromptSuggestionEngine] Using fallback suggestions to fill gap');
      this._fallbackSuggestions().forEach(add);
    }

    return suggestions.slice(0, MAX_SUGGESTIONS);
  }

  _collectTopFollowUps(insights, limit) {
    const scored = [];

    insights.forEach((insight, index) => {
      const followUps = Array.isArray(insight?.followUps) ? insight.followUps : [];
      followUps.forEach((entry) => {
        const cleaned = sanitizeQuestion(typeof entry === 'string' ? entry : entry?.question);
        if (!cleaned) {
          return;
        }

        const score = Number.isFinite(entry?.score) ? entry.score : 0.5;
        const capturedAt = Number.isFinite(insight?.capturedAt) ? insight.capturedAt : 0;
        const recencyBoost = Math.max(0, (insights.length - index) / insights.length);
        scored.push({
          question: cleaned,
          score: score + recencyBoost * 0.2,
          capturedAt
        });
      });
    });

    if (scored.length === 0) {
      return [];
    }

    const seen = new Set();
    const ranked = scored
      .sort((a, b) => {
        if (b.score !== a.score) {
          return b.score - a.score;
        }
        return (b.capturedAt || 0) - (a.capturedAt || 0);
      })
      .filter((item) => {
        const key = item.question.toLowerCase();
        if (seen.has(key)) {
          return false;
        }
        seen.add(key);
        return true;
      });

  return ranked.slice(0, limit).map((item) => item.question);
  }

  _latestSummaryPrompt(insight) {
    if (!insight?.summary) {
      return '';
    }

    const title = insight.title ? this._shorten(insight.title, 10) : '';
    const summary = this._shorten(insight.summary, 18);
    const label = title || insight.url || 'this page';
    return `Turn the takeaways from "${label}" into next steps: ${summary}`;
  }

  _synthesisPrompt(insights) {
    if (!Array.isArray(insights) || insights.length < 2) {
      return '';
    }

    const recentTitles = insights
      .slice(0, 3)
      .map((item) => item?.title || '')
      .filter(Boolean)
      .map((title) => this._shorten(title, 6));

    if (recentTitles.length < 2) {
      return '';
    }

    return `Find the common thread across: ${recentTitles.join(', ')}.`;
  }

  _entityPrompts(insights, limit) {
    const counts = new Map();

    insights.forEach((insight) => {
      const entities = Array.isArray(insight?.entities) ? insight.entities : [];
      entities.forEach((entity) => {
        if (!entity?.name) {
          return;
        }
        const key = entity.name.toLowerCase();
        const current = counts.get(key) || {
          name: entity.name,
          meaning: entity.meaning || '',
          hits: 0,
          latestCapturedAt: 0
        };
        current.hits += 1;
        current.meaning = entity.meaning || current.meaning;
        current.latestCapturedAt = Math.max(current.latestCapturedAt, insight?.capturedAt || 0);
        counts.set(key, current);
      });
    });

    const ranked = Array.from(counts.values())
      .sort((a, b) => {
        if (b.hits !== a.hits) {
          return b.hits - a.hits;
        }
        return (b.latestCapturedAt || 0) - (a.latestCapturedAt || 0);
      })
      .slice(0, limit);

    return ranked.map((entity) => {
      const detail = entity.meaning ? ` (${this._shorten(entity.meaning, 10)})` : '';
      return `Ask for a clear explanation of ${entity.name}${detail}.`;
    });
  }

  _categoryPrompt(insights) {
    const tally = new Map();

    insights.forEach((insight) => {
      if (!insight?.category) {
        return;
      }
      const key = insight.category.toLowerCase();
      tally.set(key, (tally.get(key) || 0) + 1);
    });

    if (tally.size === 0) {
      return '';
    }

    const [category, count] = Array.from(tally.entries())
      .sort((a, b) => b[1] - a[1])[0];

    if (count < 2) {
      return '';
    }

    return `Synthesize what the last ${count} ${category} pages taught you (tracked for ${RETENTION_DAYS} day span).`;
  }

  _fallbackSuggestions() {
    return [
      'List the riskiest assumptions and how you would validate each one.',
      'Draft a quick experiment that pressure-tests this takeaway.',
      'Collect concrete examples or data the assistant should factor in.',
      'Highlight the open questions you still need answered.',
      'Translate the insight into a sequence of next steps.'
    ];
  }

  _clip(text) {
    if (!text) {
      return '';
    }
    const words = String(text).trim().split(/\s+/);
    if (words.length <= 22) {
      return words.join(' ');
    }
    return `${words.slice(0, 22).join(' ')}...`;
  }

  _shorten(text, maxWords) {
    if (!text) {
      return '';
    }
    const words = String(text).trim().split(/\s+/);
    if (words.length <= maxWords) {
      return words.join(' ');
    }
    return `${words.slice(0, maxWords).join(' ')}...`;
  }
}
