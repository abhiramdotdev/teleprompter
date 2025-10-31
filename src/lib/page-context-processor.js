/**
 * PageContextProcessor builds lightweight insights from the active page.
 */

import TurndownService from 'turndown';
import { promptTemplates } from './prompt-templates.js';
import { sanitizeQuestion } from './question-utils.js';

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for', 'from',
  'had', 'has', 'have', 'in', 'into', 'is', 'it', 'its', 'of', 'on', 'or',
  'that', 'the', 'their', 'there', 'this', 'to', 'was', 'were', 'will', 'with',
  'your', 'you', 'about'
]);

const MIN_TEXT_LENGTH = 400;
const MAX_EXCERPT = 6000;
const MAX_SOURCE_EXCERPT = 4000;

export class PageContextProcessor {
  constructor() {
    this.segmenter = typeof Intl?.Segmenter === 'function'
      ? new Intl.Segmenter('en', { granularity: 'word' })
      : null;
    this.summarizer = null;
    this.insightGenerator = null;
    this.followUpGenerator = null;
    this.turndown = new TurndownService({
      headingStyle: 'atx',
      bulletListMarker: '-',
      codeBlockStyle: 'fenced'
    });
    this.turndown.remove('script');
    this.turndown.remove('style');
    this.turndown.remove('noscript');
  }

  async processCurrentPage() {
    try {
      console.info('[PageContextProcessor] Starting capture for', window.location.href);
      const capture = this._captureContent();
      if (!capture || !capture.text || capture.text.length < MIN_TEXT_LENGTH) {
        console.info('[PageContextProcessor] Skipping capture (insufficient text).');
        return;
      }

      const text = capture.text;
      const sentences = this._splitSentences(text);
      if (sentences.length === 0) {
        console.info('[PageContextProcessor] Skipping capture (no sentences).');
        return;
      }

      const generated = await this._generateInsightsWithPromptApi(capture.markdown, text);

      // Exit if Prompt API failed - no fallback
      if (!generated) {
        console.error('[PageContextProcessor] Prompt API failed to generate insights. Exiting without fallback.');
        return;
      }

      const summary = generated?.summary || '';
      const entities = Array.isArray(generated?.entities) ? generated.entities : [];
      const category = typeof generated?.category === 'string' ? generated.category : '';
      const followUps = Array.isArray(generated?.followUps) ? generated.followUps : [];

      console.info('[PageContextProcessor] Prompt API results', {
        hasSummary: !!summary,
        entityCount: entities.length,
        hasCategory: !!category,
        followUpCount: followUps.length
      });

      // Validate that we have minimum required data
      if (!summary) {
        console.error('[PageContextProcessor] No summary from Prompt API. Exiting.');
        return;
      }

      const sanitizedFollowUps = followUps
        .map((item) => sanitizeQuestion(item?.question || item))
        .filter(Boolean);

      console.info('[PageContextProcessor] Insight components assembled', {
        summaryPreview: summary.slice(0, 160),
        entityNames: entities.map((item) => item?.name).filter(Boolean),
        category,
        followUpsCount: sanitizedFollowUps.length
      });

      const insight = {
        url: window.location.href,
        title: document.title?.trim() || '',
        capturedAt: Date.now(),
        summary,
        entities,
        category,
        followUps: sanitizedFollowUps,
        sourceExcerpt: capture.markdown.slice(0, MAX_SOURCE_EXCERPT),
        selection: capture.selection
      };

      await this._persistInsight(insight);
    } catch (error) {
      console.error('PageContextProcessor#processCurrentPage error:', error);
    }
  }

  _captureContent() {
    if (!document?.body) {
      return null;
    }

    const selection = this._selectMainElement();
    if (!selection?.element) {
      return null;
    }

    const html = selection.element.innerHTML || '';
    if (!html.trim()) {
      return null;
    }

    let markdown = '';
    try {
      markdown = this.turndown.turndown(html);
    } catch (error) {
      console.error('PageContextProcessor#_captureContent turndown error:', error);
      return null;
    }
    const plain = this._markdownToPlain(markdown);
    const text = plain.replace(/\s+/g, ' ').trim();

    console.info('[PageContextProcessor] Selected main content', {
      descriptor: selection.descriptor,
      reason: selection.reason,
      textLength: text.length,
      markdownPreview: markdown.slice(0, 160)
    });

    return {
      text,
      markdown,
      selection: {
        descriptor: selection.descriptor,
        reason: selection.reason,
        textLength: selection.textLength
      }
    };
  }

  _selectMainElement() {
    const minLength = 200;
    const prioritySelectors = [
      'main',
      '[role="main"]',
      'article',
      '#main',
      '.main',
      '.main-content',
      '.article',
      '.article-body',
      '#content',
      '.content',
      '.post',
      '.post-content',
      '.entry-content'
    ];

    for (const selector of prioritySelectors) {
      const candidate = document.querySelector(selector);
      if (!candidate) {
        continue;
      }
      const length = this._textLength(candidate);
      if (length >= minLength) {
        return {
          element: candidate,
          descriptor: this._describeElement(candidate),
          reason: `selector:${selector}`,
          textLength: length
        };
      }
    }

    const fuzzyKeywords = ['content', 'main', 'article', 'story', 'post', 'read', 'body', 'summary'];
    let best = null;
    const candidates = document.querySelectorAll('main, article, section, div');

    candidates.forEach((element) => {
      if (!element) {
        return;
      }

      const length = this._textLength(element);
      if (length < minLength) {
        return;
      }

      const descriptorText = `${element.tagName || ''} ${element.id || ''} ${typeof element.className === 'string' ? element.className : ''}`.toLowerCase();
      const matchesKeyword = fuzzyKeywords.some((keyword) => descriptorText.includes(keyword));
      if (!matchesKeyword) {
        return;
      }

      if (!best || length > best.textLength) {
        best = {
          element,
          descriptor: this._describeElement(element),
          reason: `fuzzy:${keywordMatch(descriptorText, fuzzyKeywords)}`,
          textLength: length
        };
      }
    });

    if (best) {
      return best;
    }

    const body = document.body;
    if (!body) {
      return null;
    }

    const length = this._textLength(body);
    return {
      element: body,
      descriptor: this._describeElement(body),
      reason: 'fallback:body',
      textLength: length
    };

    function keywordMatch(text, keywords) {
      for (const keyword of keywords) {
        if (text.includes(keyword)) {
          return keyword;
        }
      }
      return 'unknown';
    }
  }

  _textLength(element) {
    if (!element) {
      return 0;
    }
    const raw = element.innerText || element.textContent || '';
    return raw.replace(/\s+/g, ' ').trim().length;
  }

  _describeElement(element) {
    if (!element) {
      return 'unknown';
    }
    const tag = element.tagName ? element.tagName.toLowerCase() : 'node';
    const id = element.id ? `#${element.id}` : '';
    const classList = Array.from(element.classList || []).map((item) => `.${item}`).join('');
    return `${tag}${id}${classList}`;
  }

  _markdownToPlain(markdown) {
    if (!markdown) {
      return '';
    }

    return markdown
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`[^`]*`/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[#>*_~`-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  _splitSentences(text) {
    return text
      .split(/(?<=[.!?])\s+/)
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }

  async _summarize(text) {
    if (!text) {
      return '';
    }

    try {
      const summarizer = await this._ensureSummarizer();
      if (!summarizer) {
        return this._fallbackSummary(text);
      }
      return await summarizer.summarize(text);
    } catch (error) {
      return this._fallbackSummary(text);
    }
  }

  async _ensureSummarizer() {
    if (this.summarizer) {
      return this.summarizer;
    }

    if (!('Summarizer' in window) || typeof window.Summarizer?.availability !== 'function') {
      return null;
    }

    const availability = await window.Summarizer.availability();
    if (availability === 'unavailable') {
      return null;
    }

    this.summarizer = await window.Summarizer.create({
      type: 'key-points',
      format: 'markdown',
      length: 'short'
    });

    return this.summarizer;
  }

  _fallbackSummary(text) {
    return text.split('.').slice(0, 2).join('. ').trim();
  }

  async _buildEntities(sentences) {
    const text = sentences.join(' ');
    const counts = new Map();

    const words = this.segmenter
      ? Array.from(this.segmenter.segment(text)).map((item) => {
          if (!item.isWordLike) {
            return '';
          }
          return item.segment.toLowerCase();
        })
      : text.toLowerCase().match(/[a-z0-9]+/g) || [];

    for (const word of words) {
      if (!word || word.length < 3 || STOP_WORDS.has(word)) {
        continue;
      }
      counts.set(word, (counts.get(word) || 0) + 1);
    }

    const ranked = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name]) => name);

    const topEntities = [];

    for (const name of ranked) {
      const sentence = sentences.find((line) => line.toLowerCase().includes(name));
      const label = this._restoreCasing(name, sentence);
      const meaning = await this._summarizeEntity(label, sentence || '');
      if (label) {
        topEntities.push({
          name: label,
          meaning
        });
      }
    }

    return topEntities;
  }

  async _summarizeEntity(name, sentence) {
    if (!sentence) {
      return '';
    }

    try {
      const summarizer = await this._ensureSummarizer();
      if (!summarizer) {
        return sentence.trim();
      }
      const payload = `${name}: ${sentence}`;
      return await summarizer.summarize(payload);
    } catch (error) {
      return sentence.trim();
    }
  }

  _restoreCasing(name, sentence) {
    if (!sentence) {
      return name;
    }

    const regex = new RegExp(`\\b${name}\\b`, 'i');
    const match = sentence.match(regex);
    if (match && match[0]) {
      return match[0];
    }

    if (!name) {
      return '';
    }

    return name.charAt(0).toUpperCase() + name.slice(1);
  }

  _fallbackCategory(text) {
    if (!text) {
      return 'general insight';
    }

    const sample = String(text).slice(0, 600).toLowerCase();

    if (sample.includes('tutorial') || sample.includes('how to') || sample.includes('step-by-step')) {
      return 'tutorial';
    }

    if (sample.includes('news') || sample.includes('breaking') || sample.includes('report')) {
      return 'news analysis';
    }

    if (sample.includes('pricing') || sample.includes('feature') || sample.includes('product')) {
      return 'product overview';
    }

    if (sample.includes('review') || sample.includes('rating') || sample.includes('comparison')) {
      return 'product review';
    }

    if (sample.includes('research') || sample.includes('study') || sample.includes('dataset')) {
      return 'research summary';
    }

    return 'general insight';
  }

  async _buildFollowUps(fullText, summary, entities, category) {
    const questions = [];
    const firstLine = summary?.split(/\n|\r/)?.[0]?.trim() || '';
    const summarySnippet = this._clipForPrompt(firstLine, 100);

    // Only add questions if we have actual content to work with
    if (summarySnippet && summarySnippet.length > 20) {
      questions.push(`What evidence directly supports "${summarySnippet}"?`);
      questions.push(`How would you apply "${summarySnippet}" to solve a specific problem?`);
      
      // Add a synthesis question
      if (entities.length > 0) {
        const topEntity = entities[0]?.name;
        if (topEntity) {
          questions.push(`How does ${topEntity} relate to the core claim: ${summarySnippet}?`);
        }
      }
    }

    // Entity-specific questions with real context
    entities.slice(0, 2).forEach((entity) => {
      if (!entity?.name || entity.name.length < 3) {
        return;
      }
      
      const meaningSnippet = entity?.meaning ? this._clipForPrompt(entity.meaning, 80) : '';
      if (meaningSnippet && meaningSnippet.length > 15) {
        questions.push(`What practical implications does ${entity.name} have given that: ${meaningSnippet}?`);
      } else if (summarySnippet) {
        questions.push(`How does ${entity.name} impact the key finding about ${summarySnippet.slice(0, 50)}?`);
      }
    });

    // Add critical thinking questions tied to actual content
    if (summarySnippet && summarySnippet.length > 20) {
      questions.push(`What would invalidate the claim that ${summarySnippet}?`);
      questions.push(`What data or examples would strengthen ${summarySnippet}?`);
    }

    // Filter out questions that are still too generic
    const filtered = questions
      .map((item) => sanitizeQuestion(item))
      .filter((q) => {
        if (!q) return false;
        // Reject if it's just a template without real content
        const hasContent = entities.some(e => e?.name && q.includes(e.name)) || 
                          (summarySnippet && q.includes(summarySnippet.slice(0, 20)));
        return hasContent && q.length > 30;
      });

    return filtered.slice(0, 6);
  }

  async _generateInsightsWithPromptApi(markdown) {
    if (typeof window.LanguageModel === 'undefined') {
      console.warn('[PageContextProcessor] Prompt API not available (LanguageModel not found in window scope)');
      return null;
    }

    try {
      // Check availability first
      const availability = await window.LanguageModel.availability();
      console.info('[PageContextProcessor] Prompt API availability:', availability);
      
      if (availability === 'unavailable') {
        console.warn('[PageContextProcessor] Prompt API reports unavailable');
        return null;
      }

      if (availability === 'after-download' || availability === 'downloadable') {
        console.info('[PageContextProcessor] Model needs download, triggering...');
      }

      if (!this.insightGenerator) {
        console.info('[PageContextProcessor] Creating insight generator with Prompt API');
        const params = await window.LanguageModel.params();
        console.info('[PageContextProcessor] Model params:', params);
        
        // Ensure valid topK and temperature values per Chrome AI docs
        const temperature = Math.min(Math.max(params.defaultTemperature * 0.8, 0), params.maxTemperature || 2);
        const topK = Math.min(Math.max(params.defaultTopK || 3, 1), params.maxTopK || 128);
        
        console.info('[PageContextProcessor] Using session params:', { temperature, topK });
        
        this.insightGenerator = await window.LanguageModel.create({
          temperature,
          topK,
          initialPrompts: [
            { role: 'system', content: promptTemplates.summary.systemPrompt }
          ]
        });
        console.info('[PageContextProcessor] Insight generator created successfully');
      }

      const excerpt = markdown.length > MAX_EXCERPT ? markdown.slice(0, MAX_EXCERPT) : markdown;
      const summaryPrompt = this._fillTemplate(promptTemplates.summary.userTemplate, {
        content: excerpt
      });

      console.info('[PageContextProcessor] Calling Prompt API for summary...', {
        promptLength: summaryPrompt.length,
        excerptLength: excerpt.length
      });

      const summaryOutput = await this.insightGenerator.prompt(summaryPrompt);
      console.info('[PageContextProcessor] Received summary output:', {
        outputLength: summaryOutput?.length || 0,
        outputPreview: summaryOutput?.slice(0, 200)
      });

      const parsedSummary = this._parseInsightOutput(summaryOutput);

      if (!parsedSummary) {
        return null;
      }

      const cleanSummary = typeof parsedSummary.summary === 'string' ? parsedSummary.summary.trim() : '';
      const cleanedEntities = Array.isArray(parsedSummary.entities)
        ? parsedSummary.entities
            .map((item) => ({
              name: typeof item?.name === 'string' ? item.name.trim() : '',
              meaning: typeof item?.meaning === 'string' ? item.meaning.trim() : ''
            }))
            .filter((item) => item.name)
            .slice(0, 5)
        : [];
      const category = typeof parsedSummary.category === 'string' ? parsedSummary.category.trim() : '';

      console.info('[PageContextProcessor] Prompt API summary result', {
        summaryPreview: cleanSummary.slice(0, 160),
        entities: cleanedEntities.map((entity) => entity.name),
        category
      });

      let followUps = [];

      try {
        if (!this.followUpGenerator) {
          const params = await window.LanguageModel.params();
          
          // Ensure valid topK and temperature values per Chrome AI docs
          const temperature = Math.min(Math.max(params.defaultTemperature * 0.9, 0), params.maxTemperature || 2);
          const topK = Math.min(Math.max(params.defaultTopK || 3, 1), params.maxTopK || 128);
          
          console.info('[PageContextProcessor] Using follow-up session params:', { temperature, topK });
          
          this.followUpGenerator = await window.LanguageModel.create({
            temperature,
            topK,
            initialPrompts: [
              { role: 'system', content: promptTemplates.followUps.systemPrompt }
            ]
          });
        }

        const followUpContext = {
          summary: cleanSummary.slice(0, 800),
          entities: cleanedEntities.map((item) => ({
            name: item.name,
            meaning: item.meaning.slice(0, 120)
          })),
          category
        };

        const followUpPrompt = this._fillTemplate(promptTemplates.followUps.userTemplate, {
          context: JSON.stringify(followUpContext, null, 2)
        });

        const followUpOutput = await this.followUpGenerator.prompt(followUpPrompt);
        const parsedFollowUps = this._parseInsightOutput(followUpOutput);

        if (Array.isArray(parsedFollowUps?.followUps)) {
          const MIN_SCORE = 0.65;

          followUps = parsedFollowUps.followUps
            .filter((item) => {
              if (typeof item === 'string') {
                return true;
              }
              if (typeof item === 'object' && item !== null) {
                const score = typeof item.score === 'number' ? item.score : 0;
                return score >= MIN_SCORE;
              }
              return false;
            })
            .map((item) => {
              const question = typeof item === 'string' ? item : item?.question;
              const score = typeof item?.score === 'number' ? item.score : 1;
              return {
                question: sanitizeQuestion(question),
                score
              };
            })
            .filter((item) => item.question)
            .sort((a, b) => (b.score || 0) - (a.score || 0))
            .slice(0, 7)
            .map((item) => item.question);

          console.info('[PageContextProcessor] Generated follow-ups', {
            followUps,
            raw: parsedFollowUps
          });
        }
      } catch (followUpError) {
        console.error('PageContextProcessor#_generateInsightsWithPromptApi follow-up error:', followUpError);
      }

      return {
        summary: cleanSummary,
        entities: cleanedEntities,
        category,
        followUps
      };
    } catch (error) {
      console.error('PageContextProcessor#_generateInsightsWithPromptApi error:', error);
      return null;
    }
  }

  _clipForPrompt(text, maxLength = 140) {
    if (!text) {
      return '';
    }
    const safe = String(text).trim();
    if (safe.length <= maxLength) {
      return safe;
    }
    return `${safe.slice(0, Math.max(0, maxLength - 3))}...`;
  }

  _fillTemplate(template, data) {
    return template.replace(/{{(.*?)}}/g, (_, key) => data[key.trim()] || '');
  }

  _parseInsightOutput(raw) {
    if (!raw) {
      return null;
    }

    const match = String(raw).match(/\{[\s\S]*\}/);
    if (!match) {
      return null;
    }

    try {
      return JSON.parse(match[0]);
    } catch (error) {
      console.error('PageContextProcessor#_parseInsightOutput error:', error);
      return null;
    }
  }

  async _persistInsight(insight) {
    try {
      const response = await this._sendInsightToBackground(insight);
      if (!response?.ok) {
        console.warn('[PageContextProcessor] Background rejected insight', response);
      } else {
        console.info('[PageContextProcessor] Stored insight via background worker', {
          url: insight.url,
          summaryPreview: insight.summary?.slice(0, 120) || '',
          followUps: Array.isArray(insight.followUps) ? insight.followUps.length : 0
        });
      }
    } catch (error) {
      console.error('PageContextProcessor#_persistInsight error:', error);
    }
  }

  _sendInsightToBackground(insight) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(
        {
          type: 'INSIGHT_STORE',
          action: 'save',
          payload: { insight }
        },
        (response) => {
          if (chrome.runtime.lastError) {
            console.error('PageContextProcessor#_sendInsightToBackground error:', chrome.runtime.lastError);
            resolve({ ok: false, error: 'runtime_error' });
            return;
          }
          resolve(response || { ok: false });
        }
      );
    });
  }
}
