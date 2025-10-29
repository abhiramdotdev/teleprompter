/**
 * RedactionManager - Handles auto-redaction of sensitive data using Prompt API
 */

export class RedactionManager {
  constructor() {
    this.redactionPatterns = [];
    this.isEnabled = false;
    this.session = null;
  }

  /**
   * Initialize the redaction manager and load settings
   */
  async init() {
    await this.loadSettings();
    return this;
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
   * Initialize AI session for redaction
   */
  async initAISession() {
    try {
      console.log('[RedactionManager] Checking AI availability...');
      
      if (!window.LanguageModel) {
        console.error('[RedactionManager] LanguageModel not available');
        throw new Error('Prompt API not available');
      }

      const availability = await window.LanguageModel.availability();
      console.log('[RedactionManager] AI availability:', availability);
      
      if (availability === 'unavailable') {
        console.error('[RedactionManager] AI not available on this device');
        throw new Error('Prompt API not available on this device');
      }

      console.log('[RedactionManager] Creating AI session...');
      const params = await window.LanguageModel.params();
      this.session = await window.LanguageModel.create({
        temperature: params.defaultTemperature,
        topK: params.defaultTopK,
        systemPrompt: 'You are a data redaction assistant. Your task is to replace sensitive information with realistic but fake alternatives that maintain the context and functionality of the text. Replace the specified sensitive data types while keeping the text natural and usable.'
      });
      
      console.log('[RedactionManager] AI session created successfully');
      return true;
    } catch (error) {
      console.error('[RedactionManager] Failed to initialize AI session:', error);
      return false;
    }
  }

  /**
   * Redact text using AI-powered intelligent replacement
   */
  async redactText(text) {
    console.log('[RedactionManager] redactText called');
    console.log('[RedactionManager] Enabled:', this.isEnabled);
    console.log('[RedactionManager] Patterns:', this.redactionPatterns);
    
    if (!this.isEnabled || this.redactionPatterns.length === 0) {
      console.log('[RedactionManager] Skipping - disabled or no patterns');
      return text;
    }

    if (!text || text.trim() === '') {
      console.log('[RedactionManager] Skipping - empty text');
      return text;
    }

    try {
      // Initialize session if not already done
      if (!this.session) {
        console.log('[RedactionManager] Initializing AI session...');
        const initialized = await this.initAISession();
        if (!initialized) {
          console.warn('[RedactionManager] AI session not available, using fallback');
          return this.fallbackRedaction(text);
        }
        console.log('[RedactionManager] AI session initialized');
      }

      const patternsList = this.redactionPatterns.join(', ');
      console.log('[RedactionManager] Applying patterns:', patternsList);
      
      const prompt = `Redact the following types of sensitive information from the text: ${patternsList}

Rules:
1. Replace with realistic but fake alternatives (e.g., real names → fake names, real addresses → fake addresses)
2. Keep the same format and structure
3. Maintain context so the text remains meaningful
4. Only replace the specified sensitive data types
5. Return ONLY the redacted text, no explanations

Text to redact:
${text}

Redacted text:`;

      console.log('[RedactionManager] Sending to AI...');
      const response = await this.session.prompt(prompt);
      
      // Clean up response (remove any markdown or extra formatting)
      const redactedText = response.trim();
      console.log('[RedactionManager] AI response received (length:', redactedText.length, ')');
      
      return redactedText;
    } catch (error) {
      console.error('[RedactionManager] Error during AI redaction:', error);
      // Fallback: simple masking
      console.log('[RedactionManager] Using fallback redaction');
      return this.fallbackRedaction(text);
    }
  }

  /**
   * Fallback redaction using simple pattern matching
   */
  fallbackRedaction(text) {
    let redacted = text;

    // Simple pattern-based masking
    this.redactionPatterns.forEach(pattern => {
      const lowerPattern = pattern.toLowerCase();
      
      // Email pattern
      if (lowerPattern.includes('email')) {
        redacted = redacted.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, 'user@example.com');
      }
      
      // Phone pattern
      if (lowerPattern.includes('phone') || lowerPattern.includes('contact')) {
        redacted = redacted.replace(/\b\d{3}[-.]?\d{3}[-.]?\d{4}\b/g, '555-0100');
        redacted = redacted.replace(/\+\d{1,3}\s?\d{3,14}/g, '+1-555-0100');
      }
      
      // API key/token pattern
      if (lowerPattern.includes('token') || lowerPattern.includes('key') || lowerPattern.includes('api')) {
        redacted = redacted.replace(/\b[A-Za-z0-9_-]{20,}\b/g, 'REDACTED_TOKEN');
        redacted = redacted.replace(/\bsk-[A-Za-z0-9]{20,}\b/g, 'sk-REDACTED');
      }
      
      // IP address pattern
      if (lowerPattern.includes('ip') || lowerPattern.includes('address')) {
        redacted = redacted.replace(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, '192.0.2.1');
      }
      
      // SSN pattern
      if (lowerPattern.includes('ssn') || lowerPattern.includes('social security')) {
        redacted = redacted.replace(/\b\d{3}-\d{2}-\d{4}\b/g, '000-00-0000');
      }
      
      // Credit card pattern
      if (lowerPattern.includes('credit') || lowerPattern.includes('card')) {
        redacted = redacted.replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '0000-0000-0000-0000');
      }
    });

    return redacted;
  }

  /**
   * Cleanup AI session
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
}
