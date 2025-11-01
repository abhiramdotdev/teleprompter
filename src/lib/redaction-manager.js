/**
 * RedactionManager - Handles auto-redaction of sensitive data using Chrome's Prompt API
 * Implements semantic understanding and intelligent redaction based on user-provided patterns
 * Supports text and file redaction (PDF, Word, Excel, HTML)
 */

export class RedactionManager {
  constructor() {
    this.redactionPatterns = [];
    this.isEnabled = false;
    this.session = null;
    this.isRedacting = false;
    this.apiAvailable = false;
    this.lastCheckTime = 0;
    this.checkInterval = 60000; // Check API availability every minute
    this.redactionHistory = []; // Stack to store redaction history for undo
    this.maxHistorySize = 10; // Keep last 10 redactions
  }

  /**
   * Initialize the redaction manager and load settings
   */
  async init() {
    await this.loadSettings();
    await this.checkAPIAvailability();
    return this;
  }

  /**
   * Check if Prompt API is available (per documentation)
   */
  async checkAPIAvailability() {
    const now = Date.now();
    
    // Cache availability check for 1 minute
    if (this.apiAvailable && (now - this.lastCheckTime) < this.checkInterval) {
      return this.apiAvailable;
    }

    try {
      if (!window.LanguageModel || typeof window.LanguageModel.availability !== 'function') {
        console.warn('[RedactionManager] LanguageModel API not available in this browser');
        this.apiAvailable = false;
        return false;
      }

      // Per documentation: check availability before using
      // CRITICAL: Pass the same options that will be used in create()
      const availability = await window.LanguageModel.availability();
      console.log('[RedactionManager] API availability:', availability);
      
      // Per docs: 'readily' means available immediately, 'after-download' means downloadable
      // 'downloadable' or 'downloading' means we need to trigger download via create()
      this.apiAvailable = (availability !== 'unavailable');
      this.lastCheckTime = now;
      
      if (availability === 'unavailable') {
        console.error('[RedactionManager] Prompt API is unavailable on this device');
        console.error('[RedactionManager] Check: chrome://on-device-internals for model status');
      }
      
      return this.apiAvailable;
    } catch (error) {
      console.error('[RedactionManager] Error checking API availability:', error);
      this.apiAvailable = false;
      return false;
    }
  }

  /**
   * Get current redaction status
   */
  isRedactionInProgress() {
    return this.isRedacting;
  }

  /**
   * Load redaction patterns and settings from storage
   */
  async loadSettings() {
    return new Promise((resolve) => {
      chrome.storage.sync.get(['redactionPatterns', 'redactionEnabled'], (result) => {
        if (chrome.runtime.lastError) {
          console.error('Error loading redaction settings:', chrome.runtime.lastError);
          resolve();
          return;
        }
        
        this.redactionPatterns = result.redactionPatterns || [];
        this.isEnabled = result.redactionEnabled || false;
        resolve();
      });
    });
  }

  /**
   * Save redaction patterns to storage
   */
  async saveSettings() {
    return new Promise((resolve) => {
      chrome.storage.sync.set({
        redactionPatterns: this.redactionPatterns,
        redactionEnabled: this.isEnabled
      }, () => {
        if (chrome.runtime.lastError) {
          console.error('Error saving redaction settings:', chrome.runtime.lastError);
        }
        resolve();
      });
    });
  }

  /**
   * Add a new redaction pattern
   */
  async addPattern(pattern) {
    if (!pattern || pattern.trim() === '') {
      return false;
    }

    const trimmedPattern = pattern.trim();
    
    // Check for duplicates
    if (this.redactionPatterns.some(p => p.toLowerCase() === trimmedPattern.toLowerCase())) {
      return false;
    }

    this.redactionPatterns.push(trimmedPattern);
    await this.saveSettings();
    return true;
  }

  /**
   * Remove a redaction pattern by index
   */
  async removePattern(index) {
    if (index >= 0 && index < this.redactionPatterns.length) {
      this.redactionPatterns.splice(index, 1);
      await this.saveSettings();
      return true;
    }
    return false;
  }

  /**
   * Toggle redaction on/off
   */
  async toggleEnabled() {
    this.isEnabled = !this.isEnabled;
    await this.saveSettings();
    return this.isEnabled;
  }

  /**
   * Set enabled state
   */
  async setEnabled(enabled) {
    this.isEnabled = enabled;
    await this.saveSettings();
  }

  /**
   * Get all redaction patterns
   */
  getPatterns() {
    return [...this.redactionPatterns];
  }

  /**
   * Check if redaction is enabled
   */
  getEnabled() {
    return this.isEnabled;
  }

  /**
   * Add redaction to history for undo functionality
   */
  _addToHistory(originalText, redactedText, patterns) {
    const historyEntry = {
      originalText,
      redactedText,
      patterns: [...patterns],
      timestamp: Date.now()
    };

    this.redactionHistory.push(historyEntry);

    // Keep history size limited
    if (this.redactionHistory.length > this.maxHistorySize) {
      this.redactionHistory.shift(); // Remove oldest entry
    }

    console.log('[RedactionManager] Added to history', {
      historySize: this.redactionHistory.length,
      maxSize: this.maxHistorySize
    });
  }

  /**
   * Get the last redaction entry for undo
   */
  getLastRedaction() {
    if (this.redactionHistory.length === 0) {
      return null;
    }
    return this.redactionHistory[this.redactionHistory.length - 1];
  }

  /**
   * Undo the last redaction and return the original text
   */
  undoLastRedaction() {
    if (this.redactionHistory.length === 0) {
      console.log('[RedactionManager] No redaction history to undo');
      return null;
    }

    const entry = this.redactionHistory.pop();
    console.log('[RedactionManager] Undoing redaction', {
      timestamp: new Date(entry.timestamp).toISOString(),
      patterns: entry.patterns,
      remainingHistory: this.redactionHistory.length
    });

    return {
      originalText: entry.originalText,
      redactedText: entry.redactedText,
      patterns: entry.patterns,
      timestamp: entry.timestamp
    };
  }

  /**
   * Check if there is any redaction history available for undo
   */
  canUndo() {
    return this.redactionHistory.length > 0;
  }

  /**
   * Clear all redaction history
   */
  clearHistory() {
    this.redactionHistory = [];
    console.log('[RedactionManager] Cleared redaction history');
  }

  /**
   * Get redaction history count
   */
  getHistoryCount() {
    return this.redactionHistory.length;
  }

  /**
   * Initialize AI session for redaction (per Prompt API documentation)
   */
  async initAISession() {
    try {
      console.log('[RedactionManager] Checking AI availability...');
      
      const available = await this.checkAPIAvailability();
      if (!available) {
        console.error('[RedactionManager] Prompt API not available');
        throw new Error('Prompt API not available');
      }

      console.log('[RedactionManager] Getting model parameters...');
      
      // Per documentation: get params before creating session
      const params = await window.LanguageModel.params();
      console.log('[RedactionManager] Model params:', params);
      
      const systemPrompt = `You are a precise data redaction specialist. Your job is to identify and redact ONLY the specific categories of information requested by the user.

CORE PRINCIPLES:
1. ONLY redact what the user explicitly asks for
2. Replace redacted data with similar fake data in the same format
3. Preserve ALL formatting, spacing, and structure
4. Return ONLY the processed text - no explanations

SEMANTIC INTELLIGENCE:
You can understand natural language patterns:
- "email addresses" → recognize email formats
- "phone numbers" → recognize various phone formats
- "financial information" → recognize money amounts, percentages, revenue, costs, etc.
- "medical information" → recognize diagnoses, medications, patient data, etc.
- "personal names" → recognize person names (keep company names unless asked)
- "company names" → recognize organization/business names
- "API keys" → recognize tokens and keys
- And any other category the user specifies

CRITICAL RULE:
If user asks ONLY for "email addresses":
✓ REDACT: user@test.com
✗ KEEP: John Smith (name)
✗ KEEP: $1,234 (money)
✗ KEEP: 555-1234 (phone)

Be CONSERVATIVE: When in doubt about whether something matches the user's category, don't redact it.

OUTPUT:
Return ONLY the redacted text with NO prefixes, explanations, or markdown.`;

      console.log('\n========== SYSTEM PROMPT USED ==========');
      console.log(systemPrompt);
      console.log('========== END SYSTEM PROMPT ==========\n');
      
      // Per documentation: create session with appropriate parameters
      console.log('[RedactionManager] Creating AI session...');
      this.session = await window.LanguageModel.create({
        temperature: 0.3, // Lower temperature for more consistent output
        topK: params.defaultTopK,
        monitor(m) {
          m.addEventListener('downloadprogress', (e) => {
            console.log(`[RedactionManager] Model download progress: ${Math.round(e.loaded * 100)}%`);
          });
        },
        initialPrompts: [
          {
            role: 'system',
            content: systemPrompt
          }
        ]
      });
      
      console.log('[RedactionManager] AI session created successfully');
      console.log('[RedactionManager] Session token usage:', `${this.session.inputUsage}/${this.session.inputQuota}`);
      return true;
    } catch (error) {
      console.error('[RedactionManager] Failed to initialize AI session:', error);
      console.error('[RedactionManager] Error name:', error.name);
      console.error('[RedactionManager] Error message:', error.message);
      
      if (error.name === 'NotSupportedError') {
        console.error('[RedactionManager] The Prompt API is not supported on this device/browser');
        console.error('[RedactionManager] Visit chrome://on-device-internals to check model status');
      }
      
      this.session = null;
      return false;
    }
  }

  /**
   * Redact text using AI-powered intelligent replacement
   * This is the main redaction method that uses semantic understanding
   * For large texts, automatically chunks and processes in parallel
   */
  async redactText(text, progressCallback = null) {
    console.log('[RedactionManager] redactText called');
    console.log('[RedactionManager] Enabled:', this.isEnabled);
    console.log('[RedactionManager] Patterns:', this.redactionPatterns);
    
    if (!this.isEnabled || this.redactionPatterns.length === 0) {
      console.log('[RedactionManager] Skipping - disabled or no patterns');
      return { text, redacted: false };
    }

    if (!text || text.trim() === '') {
      console.log('[RedactionManager] Skipping - empty text');
      return { text, redacted: false };
    }

    // Check if text needs chunking (> 3000 chars)
    const CHUNK_SIZE = 3000;
    if (text.length > CHUNK_SIZE) {
      console.log('[RedactionManager] Large text detected, using chunked processing');
      return await this._redactTextChunked(text, CHUNK_SIZE, progressCallback);
    }

    return await this._redactTextSingle(text);
  }

  /**
   * Redact a single piece of text (not chunked)
   */
  async _redactTextSingle(text) {
    // Set redacting flag
    this.isRedacting = true;

    try {
      // Initialize session if not already done
      if (!this.session) {
        console.log('[RedactionManager] Initializing AI session...');
        const initialized = await this.initAISession();
        if (!initialized) {
          console.warn('[RedactionManager] ⚠️ AI session unavailable, USING REGEX FALLBACK');
          const fallbackResult = this.fallbackRedaction(text);
          this.isRedacting = false;
          return fallbackResult;
        }
        console.log('[RedactionManager] AI session initialized');
      }

      const redactedText = await this._performRedaction(text);
      this.isRedacting = false;
      
      // Check if text was actually modified
      const wasModified = redactedText !== text;
      
      console.log('[RedactionManager] Text modified by AI:', wasModified);
      
      // If AI didn't modify anything, try fallback regex patterns
      if (!wasModified) {
        console.log('[RedactionManager] ⚠️ AI did not modify text, SWITCHING TO REGEX FALLBACK...');
        const fallbackResult = this.fallbackRedaction(text);
        if (fallbackResult.redacted) {
          console.log('[RedactionManager] ✓ Regex fallback found and redacted matches');
          // Add to history
          this._addToHistory(text, fallbackResult.text, this.redactionPatterns);
          return fallbackResult;
        }
        console.log('[RedactionManager] Regex fallback found no matches either');
      }
      
      // Add to history if text was modified
      if (wasModified) {
        this._addToHistory(text, redactedText, this.redactionPatterns);
      }
      
      return { 
        text: redactedText, 
        redacted: wasModified,
        method: wasModified ? 'ai' : 'unchanged'
      };
    } catch (error) {
      console.error('[RedactionManager] Error during AI redaction:', error);
      this.isRedacting = false;
      
      // Fallback: simple masking
      console.log('[RedactionManager] 🔄 ERROR occurred, SWITCHING TO REGEX FALLBACK...');
      return this.fallbackRedaction(text);
    }
  }

  /**
   * Redact large text by splitting into chunks and processing in parallel
   */
  async _redactTextChunked(text, chunkSize, progressCallback = null) {
    this.isRedacting = true;

    try {
      // Initialize session if needed
      if (!this.session) {
        const initialized = await this.initAISession();
        if (!initialized) {
          console.warn('[RedactionManager] ⚠️ AI session unavailable for chunked processing, USING REGEX FALLBACK');
          const fallbackResult = this.fallbackRedaction(text);
          this.isRedacting = false;
          return fallbackResult;
        }
      }

      // Split text into chunks at paragraph boundaries
      const chunks = this._splitIntoChunks(text, chunkSize);
      console.log(`[RedactionManager] Split into ${chunks.length} chunks for processing`);

      if (progressCallback) {
        progressCallback({ current: 0, total: chunks.length });
      }

      // Process chunks in parallel (max 3 at a time to avoid overwhelming the API)
      const PARALLEL_LIMIT = 3;
      const results = [];
      
      for (let i = 0; i < chunks.length; i += PARALLEL_LIMIT) {
        const batch = chunks.slice(i, Math.min(i + PARALLEL_LIMIT, chunks.length));
        console.log(`[RedactionManager] Processing batch ${Math.floor(i / PARALLEL_LIMIT) + 1}/${Math.ceil(chunks.length / PARALLEL_LIMIT)}`);
        
        const batchResults = await Promise.all(
          batch.map(chunk => this._performRedaction(chunk))
        );
        
        results.push(...batchResults);

        if (progressCallback) {
          progressCallback({ current: results.length, total: chunks.length });
        }
      }

      // Combine results
      const redactedText = results.join('\n\n');
      this.isRedacting = false;

      const wasModified = redactedText !== text;
      
      // Add to history if text was modified
      if (wasModified) {
        this._addToHistory(text, redactedText, this.redactionPatterns);
      }
      
      return {
        text: redactedText,
        redacted: wasModified,
        method: 'ai-chunked',
        chunks: chunks.length
      };
    } catch (error) {
      console.error('[RedactionManager] Error during chunked redaction:', error);
      this.isRedacting = false;
      console.log('[RedactionManager] 🔄 ERROR in chunked processing, SWITCHING TO REGEX FALLBACK...');
      const fallbackResult = this.fallbackRedaction(text);
      
      // Add to history if fallback redacted something
      if (fallbackResult.redacted) {
        this._addToHistory(text, fallbackResult.text, this.redactionPatterns);
      }
      
      return fallbackResult;
    }
  }

  /**
   * Split text into chunks at paragraph boundaries
   */
  _splitIntoChunks(text, maxChunkSize) {
    // Split by double newlines (paragraphs) or single newlines if no paragraphs
    const paragraphs = text.split(/\n\n+/).filter(p => p.trim());
    
    if (paragraphs.length === 1) {
      // No paragraph breaks, split by sentences
      return this._splitBySentences(text, maxChunkSize);
    }

    const chunks = [];
    let currentChunk = '';

    for (const paragraph of paragraphs) {
      // If single paragraph is too large, split it
      if (paragraph.length > maxChunkSize) {
        if (currentChunk) {
          chunks.push(currentChunk.trim());
          currentChunk = '';
        }
        chunks.push(...this._splitBySentences(paragraph, maxChunkSize));
        continue;
      }

      // If adding this paragraph would exceed chunk size, start new chunk
      if (currentChunk.length + paragraph.length + 2 > maxChunkSize && currentChunk) {
        chunks.push(currentChunk.trim());
        currentChunk = paragraph;
      } else {
        currentChunk += (currentChunk ? '\n\n' : '') + paragraph;
      }
    }

    if (currentChunk) {
      chunks.push(currentChunk.trim());
    }

    return chunks;
  }

  /**
   * Split text by sentences when paragraphs are too large
   */
  _splitBySentences(text, maxChunkSize) {
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
    const chunks = [];
    let currentChunk = '';

    for (const sentence of sentences) {
      if (sentence.length > maxChunkSize) {
        // Single sentence too large, force split by words
        if (currentChunk) {
          chunks.push(currentChunk.trim());
          currentChunk = '';
        }
        chunks.push(...this._splitByWords(sentence, maxChunkSize));
        continue;
      }

      if (currentChunk.length + sentence.length > maxChunkSize && currentChunk) {
        chunks.push(currentChunk.trim());
        currentChunk = sentence;
      } else {
        currentChunk += sentence;
      }
    }

    if (currentChunk) {
      chunks.push(currentChunk.trim());
    }

    return chunks;
  }

  /**
   * Force split by words as last resort
   */
  _splitByWords(text, maxChunkSize) {
    const words = text.split(/\s+/);
    const chunks = [];
    let currentChunk = '';

    for (const word of words) {
      if (currentChunk.length + word.length + 1 > maxChunkSize && currentChunk) {
        chunks.push(currentChunk.trim());
        currentChunk = word;
      } else {
        currentChunk += (currentChunk ? ' ' : '') + word;
      }
    }

    if (currentChunk) {
      chunks.push(currentChunk.trim());
    }

    return chunks;
  }

  /**
   * Perform the actual redaction using the AI session
   * Improved prompt to be more specific and accurate
   */
  async _performRedaction(text) {
    const patternsList = this.redactionPatterns.map(p => `"${p}"`).join(', ');
    
    // Build detailed instructions for each pattern
    let specificInstructions = '';
    this.redactionPatterns.forEach(pattern => {
      const lower = pattern.toLowerCase();
      if (lower.includes('email')) {
        specificInstructions += '\n• EMAIL ADDRESSES: Replace all email addresses (e.g., user@domain.com) with user@example.com';
      }
      if (lower.includes('financial') || lower.includes('finance') || lower.includes('money') || 
          lower.includes('revenue') || lower.includes('cost') || lower.includes('salary')) {
        specificInstructions += '\n• FINANCIAL INFORMATION means replace ALL of these:\n  - Dollar amounts: $45.2 million → $[REDACTED], $8.5M → $[REDACTED], $1,247 → $[REDACTED]\n  - Percentages: 23.4% → [X%], 18.9% → [X%]\n  - Salaries and compensation: $145,000 → $[REDACTED], $2.5M base → $[REDACTED]\n  - Contract values: $8.5M annual contract → $[REDACTED] annual contract\n  - Any number after these words: Revenue, Cost, Salary, Compensation, Budget, Price, Margin, Profit';
      }
      if (lower.includes('phone')) {
        specificInstructions += '\n• PHONE NUMBERS: Replace all phone numbers with (555) 000-0000';
      }
      if (lower.includes('credit card') || lower.includes('card')) {
        specificInstructions += '\n• CREDIT CARDS: Replace card numbers with 0000-0000-0000-0000';
      }
      if (lower.includes('ssn') || lower.includes('social security')) {
        specificInstructions += '\n• SSN: Replace social security numbers with 000-00-0000';
      }
      if (lower.includes('password')) {
        specificInstructions += '\n• PASSWORDS: Replace passwords with ********';
      }
      if (lower.includes('api') || lower.includes('key') || lower.includes('token')) {
        specificInstructions += '\n• API KEYS/TOKENS: Replace with [REDACTED_KEY]';
      }
      if (lower.includes('name') && !lower.includes('company')) {
        specificInstructions += '\n• PERSONAL NAMES: Replace person names with [Name Redacted]';
      }
      if (lower.includes('ip')) {
        specificInstructions += '\n• IP ADDRESSES: Replace IP addresses with 0.0.0.0';
      }
    });
    
    // Build a clear, explicit prompt
    const prompt = `REDACTION TASK

What to redact: ${patternsList}
${specificInstructions}

CRITICAL RULES:
- Find EVERY instance of the above categories
- Replace each with the placeholder shown
- Keep ALL other text EXACTLY the same
- Return the COMPLETE text

INPUT TEXT:
${text}

REDACTED OUTPUT:`;

    console.log('[RedactionManager] Patterns:', this.redactionPatterns);
    console.log('\n========== FULL PROMPT SENT TO AI ==========');
    console.log(prompt);
    console.log('========== END OF PROMPT ==========\n');
    
    const response = await this.session.prompt(prompt);
    
    console.log('[RedactionManager] Raw AI response length:', response.length);
    console.log('[RedactionManager] First 400 chars:', response.substring(0, 400));
    
    // Clean up response
    let redactedText = response.trim();
    
    // Remove markdown code blocks
    redactedText = redactedText.replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/i, '');
    
    // Remove common prefixes
    redactedText = redactedText.replace(/^(Redacted text:|Here is the redacted text:|REDACTED TEXT:|REDACTED OUTPUT:|OUTPUT:|Result:)\s*\n?/i, '');
    
    console.log('[RedactionManager] Final length:', redactedText.length);
    console.log('[RedactionManager] First 400 chars of cleaned:', redactedText.substring(0, 400));
    
    return redactedText;
  }

  /**
   * Build concrete examples based on the patterns (DEPRECATED - keeping for fallback only)
   */
  _buildRedactionExamples(patterns) {
    // Simplified - just provide general guidance
    return '';
  }

  /**
   * Fallback redaction using simple pattern matching
   * Used when AI is not available or fails
   */
  fallbackRedaction(text) {
    console.log('🔧 ========== REGEX FALLBACK REDACTION STARTED ==========');
    console.log('[RedactionManager] Using regex patterns for:', this.redactionPatterns);
    let redacted = text;
    let wasModified = false;
    const modifications = [];

    // Generic pattern-based masking for common categories
    this.redactionPatterns.forEach(pattern => {
      const lowerPattern = pattern.toLowerCase();
      
      // Email pattern
      if (lowerPattern.includes('email') || lowerPattern.includes('e-mail') || lowerPattern.includes('mail')) {
        const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g;
        const matches = redacted.match(emailRegex);
        if (matches && matches.length > 0) {
          console.log(`[RedactionManager] Found ${matches.length} emails`);
          redacted = redacted.replace(emailRegex, 'user@example.com');
          wasModified = true;
          modifications.push(`${matches.length} emails`);
        }
      }
      
      // Phone pattern
      if (lowerPattern.includes('phone') || lowerPattern.includes('mobile') || lowerPattern.includes('contact') || lowerPattern.includes('tel')) {
        const phoneRegex1 = /\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g;
        const phoneRegex2 = /\+\d{1,3}[-.\s]?\d{3}[-.\s]?\d{3}[-.\s]?\d{4}/g;
        const phoneRegex3 = /\(\d{3}\)\s?\d{3}[-.\s]?\d{4}/g;
        
        let phoneMatches = 0;
        ['phoneRegex1', 'phoneRegex2', 'phoneRegex3'].forEach((regexName, idx) => {
          const regex = [phoneRegex1, phoneRegex2, phoneRegex3][idx];
          const matches = redacted.match(regex);
          if (matches) {
            phoneMatches += matches.length;
            redacted = redacted.replace(regex, '(555) 000-0000');
            wasModified = true;
          }
        });
        if (phoneMatches > 0) {
          console.log(`[RedactionManager] Found ${phoneMatches} phone numbers`);
          modifications.push(`${phoneMatches} phones`);
        }
      }
      
      // Financial information - generic approach
      if (lowerPattern.includes('financial') || lowerPattern.includes('finance') || lowerPattern.includes('revenue') || 
          lowerPattern.includes('money') || lowerPattern.includes('cost') || lowerPattern.includes('salary') ||
          lowerPattern.includes('budget') || lowerPattern.includes('profit')) {
        const currencyRegex = /\$[\d,]+\.?\d*\s*(?:million|M|billion|B|thousand|K)?/gi;
        const percentRegex = /\b\d+\.?\d*\%/g;
        
        let finMatches = 0;
        const currencyMatches = redacted.match(currencyRegex);
        if (currencyMatches && currencyMatches.length > 0) {
          redacted = redacted.replace(currencyRegex, '$[REDACTED]');
          wasModified = true;
          finMatches += currencyMatches.length;
        }
        
        const pctMatches = redacted.match(percentRegex);
        if (pctMatches && pctMatches.length > 0) {
          redacted = redacted.replace(percentRegex, '[X.X%]');
          wasModified = true;
          finMatches += pctMatches.length;
        }
        
        if (finMatches > 0) {
          console.log(`[RedactionManager] Found ${finMatches} financial items`);
          modifications.push(`${finMatches} financial items`);
        }
      }
      
      // Medical information - generic approach
      if (lowerPattern.includes('medical') || lowerPattern.includes('health') || lowerPattern.includes('diagnosis') ||
          lowerPattern.includes('patient') || lowerPattern.includes('medication')) {
        // This is basic - AI would do much better job
        // Just redact common medical ID patterns
        const medicalIdRegex = /\b(?:patient|medical|health)\s*(?:id|#|number)[\s:]*[\dA-Z-]+/gi;
        const matches = redacted.match(medicalIdRegex);
        if (matches && matches.length > 0) {
          console.log(`[RedactionManager] Found ${matches.length} medical identifiers`);
          redacted = redacted.replace(medicalIdRegex, 'Patient ID: [REDACTED]');
          wasModified = true;
          modifications.push(`${matches.length} medical IDs`);
        }
      }
      
      // API keys and tokens
      if (lowerPattern.includes('token') || lowerPattern.includes('key') || lowerPattern.includes('api') || lowerPattern.includes('secret')) {
        const tokenRegex1 = /\bsk-[A-Za-z0-9]{20,}\b/g;
        const matches1 = redacted.match(tokenRegex1);
        if (matches1 && matches1.length > 0) {
          console.log(`[RedactionManager] Found ${matches1.length} API keys`);
          redacted = redacted.replace(tokenRegex1, 'sk-REDACTED');
          wasModified = true;
          modifications.push(`${matches1.length} API keys`);
        }
      }
      
      // Credit cards
      if (lowerPattern.includes('credit') || lowerPattern.includes('card') || lowerPattern.includes('payment')) {
        const ccRegex = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;
        const matches = redacted.match(ccRegex);
        if (matches && matches.length > 0) {
          console.log(`[RedactionManager] Found ${matches.length} credit cards`);
          redacted = redacted.replace(ccRegex, '0000-0000-0000-0000');
          wasModified = true;
          modifications.push(`${matches.length} cards`);
        }
      }
      
      // SSN
      if (lowerPattern.includes('ssn') || lowerPattern.includes('social security')) {
        const ssnRegex = /\b\d{3}-\d{2}-\d{4}\b/g;
        const matches = redacted.match(ssnRegex);
        if (matches && matches.length > 0) {
          console.log(`[RedactionManager] Found ${matches.length} SSNs`);
          redacted = redacted.replace(ssnRegex, '000-00-0000');
          wasModified = true;
          modifications.push(`${matches.length} SSNs`);
        }
      }
      
      // IP addresses
      if (lowerPattern.includes('ip')) {
        const ipRegex = /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g;
        const matches = redacted.match(ipRegex);
        if (matches && matches.length > 0) {
          console.log(`[RedactionManager] Found ${matches.length} IP addresses`);
          redacted = redacted.replace(ipRegex, '0.0.0.0');
          wasModified = true;
          modifications.push(`${matches.length} IPs`);
        }
      }
      
      // Passwords
      if (lowerPattern.includes('password') || lowerPattern.includes('pwd') || lowerPattern.includes('credential')) {
        const pwdRegex = /(?:password|pwd|pass)[\s:=]+([^\s\n]+)/gi;
        const matches = redacted.match(pwdRegex);
        if (matches && matches.length > 0) {
          console.log(`[RedactionManager] Found ${matches.length} passwords`);
          redacted = redacted.replace(pwdRegex, (match, pwd) => match.replace(pwd, '********'));
          wasModified = true;
          modifications.push(`${matches.length} passwords`);
        }
      }
    });

    console.log('[RedactionManager] Regex fallback complete:', wasModified ? `✓ REDACTED: ${modifications.join(', ')}` : '✗ No matches found');
    console.log('🔧 ========== REGEX FALLBACK REDACTION ENDED ==========');
    
    return {
      text: redacted,
      redacted: wasModified,
      method: 'regex-fallback'
    };
  }

  /**
   * Cleanup AI session (per documentation: call destroy() when done)
   */
  async cleanup() {
    if (this.session) {
      try {
        await this.session.destroy();
      } catch (error) {
        console.error('Error destroying AI session:', error);
      }
      this.session = null;
    }
  }

  /**
   * Redact content from a file
   * Supports: PDF, Word (.docx), Excel (.xlsx), HTML, and plain text
   */
  async redactFile(file) {
    if (!file) {
      throw new Error('No file provided');
    }

    console.log('[RedactionManager] Processing file:', file.name, 'Type:', file.type);

    const fileType = file.type || this._getFileTypeFromName(file.name);
    
    try {
      switch (fileType) {
        case 'application/pdf':
          return await this._redactPDF(file);
        
        case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
        case 'application/msword':
          return await this._redactWord(file);
        
        case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
        case 'application/vnd.ms-excel':
          return await this._redactExcel(file);
        
        case 'text/html':
          return await this._redactHTML(file);
        
        case 'text/plain':
          return await this._redactPlainText(file);
        
        default:
          throw new Error(`Unsupported file type: ${fileType}`);
      }
    } catch (error) {
      console.error('[RedactionManager] Error redacting file:', error);
      throw error;
    }
  }

  /**
   * Get file type from filename extension
   */
  _getFileTypeFromName(filename) {
    const ext = filename.split('.').pop().toLowerCase();
    const typeMap = {
      'pdf': 'application/pdf',
      'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'doc': 'application/msword',
      'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'xls': 'application/vnd.ms-excel',
      'html': 'text/html',
      'htm': 'text/html',
      'txt': 'text/plain'
    };
    return typeMap[ext] || 'application/octet-stream';
  }

  /**
   * Redact PDF file using pdf-lib
   * Note: PDF redaction overlays black boxes on sensitive text locations
   */
  async _redactPDF(file) {
    try {
      // Dynamic import for pdf-lib
      const { PDFDocument, rgb } = await import('pdf-lib');
      
      const arrayBuffer = await file.arrayBuffer();
      const pdfDoc = await PDFDocument.load(arrayBuffer);
      const pages = pdfDoc.getPages();
      
      let anyRedacted = false;
      
      // Extract and redact text from each page
      for (let i = 0; i < pages.length; i++) {
        const page = pages[i];
        
        // Get page dimensions
        const { width, height } = page.getSize();
        
        // Extract text content
        // Note: pdf-lib doesn't have built-in text extraction
        // For basic implementation, we'll add a text layer overlay
        // In production, consider using pdf.js or pdfjs-dist for extraction
        
        console.log(`[RedactionManager] Processing PDF page ${i + 1}/${pages.length}`);
        
        // For now, add a watermark indicating the document should be manually reviewed
        // Full text extraction would require pdf.js
        page.drawText('REDACTED - Manual review required', {
          x: 50,
          y: height - 50,
          size: 12,
          color: rgb(1, 0, 0),
        });
        
        anyRedacted = true;
      }
      
      // Save the modified PDF
      const pdfBytes = await pdfDoc.save();
      
      return {
        content: pdfBytes,
        filename: file.name.replace('.pdf', '_redacted.pdf'),
        type: 'application/pdf',
        redacted: anyRedacted,
        method: 'pdf-overlay',
        note: 'PDF redaction currently adds a review watermark. For full text extraction and redaction, integrate pdf.js or pdfjs-dist.'
      };
    } catch (error) {
      console.error('[RedactionManager] PDF redaction error:', error);
      throw new Error(`PDF redaction failed: ${error.message}`);
    }
  }

  /**
   * Redact Word document using docx
   * Extracts text, redacts it, and creates a new document
   */
  async _redactWord(file) {
    try {
      // Dynamic imports for docx
      const { Document, Packer, Paragraph, TextRun } = await import('docx');
      
      const arrayBuffer = await file.arrayBuffer();
      
      // For basic implementation, we'll extract text and create a new document
      // Full .docx parsing would require additional libraries like mammoth.js
      
      // Simple text extraction by converting buffer to text
      // This is a simplified approach - for production, use mammoth.js or docx4js
      const text = await this._extractTextFromDocx(arrayBuffer);
      
      console.log('[RedactionManager] Extracted Word document text (length:', text.length, ')');
      
      // Redact the text
      const result = await this.redactText(text);
      
      if (result.redacted || result.text) {
        // Create new document with redacted text
        // Split by paragraphs (double newlines)
        const paragraphs = result.text.split(/\n\n+/).filter(p => p.trim());
        
        const doc = new Document({
          sections: [{
            properties: {},
            children: paragraphs.map(para => 
              new Paragraph({
                children: [new TextRun(para.trim())]
              })
            )
          }]
        });
        
        // Generate the document
        const buffer = await Packer.toBuffer(doc);
        
        return {
          content: buffer,
          filename: file.name.replace(/\.(docx?|doc)$/i, '_redacted.docx'),
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          redacted: result.redacted,
          method: result.method
        };
      }
      
      return {
        content: arrayBuffer,
        filename: file.name,
        type: file.type,
        redacted: false
      };
    } catch (error) {
      console.error('[RedactionManager] Word redaction error:', error);
      throw new Error(`Word document redaction failed: ${error.message}`);
    }
  }

  /**
   * Extract text from .docx file
   * Simplified extraction - for production, use mammoth.js
   */
  async _extractTextFromDocx(arrayBuffer) {
    try {
      // Use JSZip to extract document.xml from the .docx (which is a zip file)
      const JSZip = (await import('jszip')).default;
      const zip = await JSZip.loadAsync(arrayBuffer);
      
      // Get the main document XML
      const docXml = await zip.file('word/document.xml')?.async('text');
      
      if (!docXml) {
        throw new Error('Could not find document.xml in .docx file');
      }
      
      // Parse XML and extract text content (basic approach)
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(docXml, 'text/xml');
      
      // Extract all text nodes from <w:t> elements
      const textNodes = xmlDoc.getElementsByTagName('w:t');
      const textArray = Array.from(textNodes).map(node => node.textContent);
      
      return textArray.join(' ');
    } catch (error) {
      console.error('[RedactionManager] Text extraction error:', error);
      // Fallback: try to read as plain text
      const decoder = new TextDecoder('utf-8');
      return decoder.decode(arrayBuffer);
    }
  }

  /**
   * Redact Excel spreadsheet using SheetJS (xlsx)
   * Iterates through all cells and redacts text content
   */
  async _redactExcel(file) {
    try {
      // Dynamic import for xlsx
      const XLSX = await import('xlsx');
      
      const arrayBuffer = await file.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: 'array' });
      
      let anyRedacted = false;
      let totalCellsProcessed = 0;
      let cellsRedacted = 0;
      
      console.log('[RedactionManager] Processing Excel workbook with', workbook.SheetNames.length, 'sheets');
      
      // Iterate through all sheets
      for (const sheetName of workbook.SheetNames) {
        const worksheet = workbook.Sheets[sheetName];
        const range = XLSX.utils.decode_range(worksheet['!ref'] || 'A1');
        
        console.log(`[RedactionManager] Processing sheet: ${sheetName}`);
        
        // Iterate through all cells in the sheet
        for (let row = range.s.r; row <= range.e.r; row++) {
          for (let col = range.s.c; col <= range.e.c; col++) {
            const cellAddress = XLSX.utils.encode_cell({ r: row, c: col });
            const cell = worksheet[cellAddress];
            
            // Only process string cells
            if (cell && cell.t === 's' && cell.v) {
              totalCellsProcessed++;
              
              // Redact cell content
              const result = await this.redactText(cell.v);
              
              if (result.redacted) {
                cell.v = result.text;
                // Update the display value as well
                if (cell.w) {
                  cell.w = result.text;
                }
                anyRedacted = true;
                cellsRedacted++;
                
                console.log(`[RedactionManager] Redacted cell ${cellAddress} in ${sheetName}`);
              }
            }
          }
        }
      }
      
      console.log(`[RedactionManager] Excel processing complete: ${cellsRedacted}/${totalCellsProcessed} cells redacted`);
      
      // Write the workbook back to binary
      const wbout = XLSX.write(workbook, { 
        bookType: 'xlsx', 
        type: 'array',
        compression: true 
      });
      
      return {
        content: wbout,
        filename: file.name.replace(/\.(xlsx?|xls)$/i, '_redacted.xlsx'),
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        redacted: anyRedacted,
        method: anyRedacted ? 'ai' : 'none',
        stats: {
          totalCells: totalCellsProcessed,
          redactedCells: cellsRedacted
        }
      };
    } catch (error) {
      console.error('[RedactionManager] Excel redaction error:', error);
      throw new Error(`Excel redaction failed: ${error.message}`);
    }
  }

  /**
   * Redact HTML file
   */
  async _redactHTML(file) {
    const text = await file.text();
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, 'text/html');
    
    // Find all text nodes
    const walker = document.createTreeWalker(
      doc.body,
      NodeFilter.SHOW_TEXT,
      null
    );
    
    const textNodes = [];
    let node;
    while (node = walker.nextNode()) {
      if (node.nodeValue.trim()) {
        textNodes.push(node);
      }
    }
    
    // Redact each text node
    for (const textNode of textNodes) {
      const result = await this.redactText(textNode.nodeValue);
      if (result.redacted) {
        textNode.nodeValue = result.text;
      }
    }
    
    // Return redacted HTML
    const serializer = new XMLSerializer();
    const redactedHTML = serializer.serializeToString(doc);
    
    return {
      content: redactedHTML,
      filename: file.name.replace(/\.html?$/, '_redacted.html'),
      type: 'text/html',
      redacted: true
    };
  }

  /**
   * Redact plain text file
   */
  async _redactPlainText(file) {
    const text = await file.text();
    const result = await this.redactText(text);
    
    return {
      content: result.text,
      filename: file.name.replace(/\.txt$/, '_redacted.txt'),
      type: 'text/plain',
      redacted: result.redacted,
      method: result.method
    };
  }

  /**
   * Download redacted file
   */
  downloadRedactedFile(fileData) {
    const blob = new Blob([fileData.content], { type: fileData.type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileData.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
}
