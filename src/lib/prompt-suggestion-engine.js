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
      // Load question bank directly from storage
      const questionBank = await this._loadQuestionBank();
      const signature = this._buildQuestionBankSignature(questionBank);

      if (this._cacheIsFresh(signature)) {
        console.info('[PromptSuggestionEngine] Using cached suggestions', {
          count: this.cache.suggestions.length,
          signature
        });
        return this.cache.suggestions;
      }

      // Directly use questions from question bank (already well-constructed)
      const suggestions = this._buildSuggestionsFromQuestionBank(questionBank);
      this._writeCache(suggestions, signature);

      console.info('[PromptSuggestionEngine] Generated suggestions from question bank', {
        totalQuestions: questionBank.length,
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

  async _loadQuestionBank() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['contextQuestionBank'], (result) => {
        if (chrome.runtime.lastError) {
          console.error('Error loading question bank:', chrome.runtime.lastError);
          resolve([]);
          return;
        }
        
        const bank = Array.isArray(result.contextQuestionBank) ? result.contextQuestionBank : [];
        resolve(bank);
      });
    });
  }

  _buildQuestionBankSignature(questionBank) {
    if (!Array.isArray(questionBank) || questionBank.length === 0) {
      return 'empty';
    }
    // Use first 10 questions to create signature
    const parts = questionBank.slice(0, 10).map((q) => String(q).substring(0, 30));
    return parts.join('|');
  }

  _buildSuggestionsFromQuestionBank(questionBank) {
    if (!Array.isArray(questionBank) || questionBank.length === 0) {
      return this._fallbackSuggestions();
    }

    // Take top questions from the question bank (already well-constructed)
    // These questions have already been through sanitization and quality checks
    const suggestions = questionBank
      .slice(0, MAX_SUGGESTIONS * 2) // Take more than needed for deduplication
      .filter((q) => q && typeof q === 'string' && q.trim().length > 0)
      .map((q) => this._clip(q.trim()));

    // Deduplicate (case insensitive)
    const seen = new Set();
    const deduped = suggestions.filter((suggestion) => {
      const key = suggestion.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });

    // Return top MAX_SUGGESTIONS
    const result = deduped.slice(0, MAX_SUGGESTIONS);

    // Fill with fallback if not enough suggestions
    if (result.length < MAX_SUGGESTIONS) {
      const fallbacks = this._fallbackSuggestions();
      fallbacks.forEach((fallback) => {
        if (result.length < MAX_SUGGESTIONS && !result.includes(fallback)) {
          result.push(fallback);
        }
      });
    }

    return result;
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
    console.info('[PromptSuggestionEngine] Building suggestions from insights', {
      insightCount: Array.isArray(insights) ? insights.length : 0,
      firstInsightSummary: insights?.[0]?.summary?.slice(0, 100),
      firstInsightFollowUps: insights?.[0]?.followUps?.length || 0
    });

    // Collect ALL potential suggestions with metadata for ranking
    const candidateSuggestions = [];

    if (Array.isArray(insights) && insights.length > 0) {
      // Collect follow-ups with metadata
      insights.forEach((insight, index) => {
        const followUps = Array.isArray(insight?.followUps) ? insight.followUps : [];
        followUps.forEach((entry) => {
          const cleaned = sanitizeQuestion(typeof entry === 'string' ? entry : entry?.question);
          if (!cleaned) {
            return;
          }

          const score = Number.isFinite(entry?.score) ? entry.score : 0.5;
          const capturedAt = Number.isFinite(insight?.capturedAt) ? insight.capturedAt : 0;
          const ageInDays = (Date.now() - capturedAt) / (24 * 60 * 60 * 1000);

          candidateSuggestions.push({
            text: cleaned,
            type: 'followUp',
            category: insight?.category || 'general',
            entities: Array.isArray(insight?.entities) ? insight.entities.map(e => e.name) : [],
            capturedAt,
            ageInDays,
            baseScore: score,
            insightIndex: index
          });
        });
      });

      // Add summary-based suggestion
      if (insights[0]?.summary) {
        const summaryPrompt = this._latestSummaryPrompt(insights[0]);
        if (summaryPrompt) {
          candidateSuggestions.push({
            text: summaryPrompt,
            type: 'summary',
            category: insights[0]?.category || 'general',
            entities: Array.isArray(insights[0]?.entities) ? insights[0].entities.map(e => e.name) : [],
            capturedAt: insights[0]?.capturedAt || Date.now(),
            ageInDays: (Date.now() - (insights[0]?.capturedAt || Date.now())) / (24 * 60 * 60 * 1000),
            baseScore: 0.7,
            insightIndex: 0
          });
        }
      }

      // Add synthesis prompt
      if (insights.length >= 2) {
        const synthesisPrompt = this._synthesisPrompt(insights);
        if (synthesisPrompt) {
          candidateSuggestions.push({
            text: synthesisPrompt,
            type: 'synthesis',
            category: 'synthesis',
            entities: [],
            capturedAt: Date.now(),
            ageInDays: 0,
            baseScore: 0.6,
            insightIndex: -1
          });
        }
      }

      // Add entity prompts
      const entityPrompts = this._entityPrompts(insights, 3);
      entityPrompts.forEach((prompt, index) => {
        candidateSuggestions.push({
          text: prompt,
          type: 'entity',
          category: 'concept',
          entities: [],
          capturedAt: Date.now(),
          ageInDays: 0,
          baseScore: 0.65 - (index * 0.05),
          insightIndex: -1
        });
      });

      // Add category prompt
      const categoryPrompt = this._categoryPrompt(insights);
      if (categoryPrompt) {
        candidateSuggestions.push({
          text: categoryPrompt,
          type: 'category',
          category: 'synthesis',
          entities: [],
          capturedAt: Date.now(),
          ageInDays: 0,
          baseScore: 0.5,
          insightIndex: -1
        });
      }
    }

    console.info('[PromptSuggestionEngine] Collected candidate suggestions', {
      totalCandidates: candidateSuggestions.length,
      types: candidateSuggestions.reduce((acc, s) => {
        acc[s.type] = (acc[s.type] || 0) + 1;
        return acc;
      }, {})
    });

    // Rerank with diversity
    const rankedSuggestions = this._rerankWithDiversity(candidateSuggestions);
    
    console.info('[PromptSuggestionEngine] Reranked suggestions', {
      count: rankedSuggestions.length,
      categories: rankedSuggestions.map(s => s.category),
      types: rankedSuggestions.map(s => s.type)
    });

    // Extract just the text
    const suggestions = rankedSuggestions.map(s => this._clip(s.text));

    // Add contextual fallback if we have space and context
    if (context && suggestions.length < MAX_SUGGESTIONS) {
      suggestions.push('Blend this question with your recent browsing takeaways to get a sharper AI reply.');
    }

    // Fill remaining slots with fallback
    if (suggestions.length < MAX_SUGGESTIONS) {
      console.warn('[PromptSuggestionEngine] Using fallback suggestions to fill gap');
      this._fallbackSuggestions().forEach((fallback) => {
        if (suggestions.length < MAX_SUGGESTIONS && !suggestions.includes(fallback)) {
          suggestions.push(fallback);
        }
      });
    }

    return suggestions.slice(0, MAX_SUGGESTIONS);
  }

  /**
   * Rerank suggestions to maximize diversity across categories and entities
   */
  _rerankWithDiversity(candidates) {
    if (!Array.isArray(candidates) || candidates.length === 0) {
      return [];
    }

    // Calculate recency scores for all candidates
    candidates.forEach((candidate) => {
      const recencyScore = Math.exp(-candidate.ageInDays / 5); // Decay over 5 days
      candidate.recencyScore = recencyScore;
    });

    const selected = [];
    const categoryCounts = new Map();
    const entitySet = new Set();

    // Greedy selection with diversity scoring
    while (selected.length < MAX_SUGGESTIONS && candidates.length > 0) {
      let bestCandidate = null;
      let bestScore = -Infinity;
      let bestIndex = -1;

      candidates.forEach((candidate, index) => {
        // Calculate diversity bonuses
        const categoryCount = categoryCounts.get(candidate.category) || 0;
        const categoryBonus = 1 / (1 + categoryCount); // Prefer unseen categories

        // Entity overlap penalty
        const entityOverlap = candidate.entities.filter(e => entitySet.has(e)).length;
        const entityBonus = 1 / (1 + entityOverlap); // Prefer new entities

        // Combined score
        const finalScore = 
          candidate.baseScore * 0.3 +
          candidate.recencyScore * 0.4 +
          categoryBonus * 0.2 +
          entityBonus * 0.1;

        if (finalScore > bestScore) {
          bestScore = finalScore;
          bestCandidate = candidate;
          bestIndex = index;
        }
      });

      if (bestCandidate) {
        selected.push(bestCandidate);
        categoryCounts.set(bestCandidate.category, (categoryCounts.get(bestCandidate.category) || 0) + 1);
        bestCandidate.entities.forEach(e => entitySet.add(e));
        candidates.splice(bestIndex, 1);
      } else {
        break;
      }
    }

    return selected;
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
