/**
 * AIService - Base class for AI application integrations
 * Factory pattern for extending to other AI applications
 */

export class AIService {
  constructor(name) {
    this.name = name;
    this.initialized = false;
  }

  /**
   * Initialize the AI service
   */
  async init() {
    this.initialized = true;
  }

  /**
   * Detect if the AI service is available on current page
   */
  isAvailable() {
    throw new Error('isAvailable() must be implemented by subclass');
  }

  /**
   * Get the textarea/input element for this AI service
   */
  getTextarea() {
    throw new Error('getTextarea() must be implemented by subclass');
  }

  /**
   * Get the current context/conversation
   */
  getContext() {
    throw new Error('getContext() must be implemented by subclass');
  }

  /**
   * Insert text into the input
   */
  insertText(text) {
    throw new Error('insertText() must be implemented by subclass');
  }
}

/**
 * ChatGPT Service - Integration with ChatGPT
 */
export class ChatGPTService extends AIService {
  constructor() {
    super('ChatGPT');
    this.textareaSelector = 'textarea[name="prompt-textarea"]';
  }

  /**
   * Check if ChatGPT is available
   */
  isAvailable() {
    return document.querySelector(this.textareaSelector) !== null;
  }

  /**
   * Get ChatGPT textarea
   */
  getTextarea() {
    return document.querySelector(this.textareaSelector);
  }

  /**
   * Get conversation context from ChatGPT page
   */
  getContext() {
    try {
      // Extract visible conversation content
      const messages = document.querySelectorAll('[data-message-id]');
      const context = Array.from(messages)
        .map(msg => msg.textContent)
        .slice(-5) // Last 5 messages for context
        .join('\n');
      return context;
    } catch (error) {
      console.error('Error getting ChatGPT context:', error);
      return '';
    }
  }

  /**
   * Insert text into ChatGPT textarea
   */
  insertText(text) {
    const textarea = this.getTextarea();
    if (textarea) {
      textarea.value = text;
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      textarea.focus();
    }
  }

  /**
   * Append text to existing textarea content
   */
  appendText(text) {
    const textarea = this.getTextarea();
    if (textarea) {
      const currentValue = textarea.value;
      textarea.value = currentValue + (currentValue ? ' ' : '') + text;
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
}

/**
 * AI Service Factory - Create service instances
 */
export class AIServiceFactory {
  static services = {
    'chatgpt': ChatGPTService
  };

  /**
   * Get service for current page
   */
  static getService() {
    const chatGptService = new ChatGPTService();
    if (chatGptService.isAvailable()) {
      return chatGptService;
    }
    
    // Add more services as needed
    return null;
  }

  /**
   * Register a new AI service
   */
  static registerService(name, ServiceClass) {
    this.services[name] = ServiceClass;
  }

  /**
   * Create service by name
   */
  static createService(name) {
    const ServiceClass = this.services[name];
    if (!ServiceClass) {
      throw new Error(`Service '${name}' not found`);
    }
    return new ServiceClass();
  }
}
