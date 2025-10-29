# Chrome Extension AI Application Setup Prompt

## Project Overview
You are building a Chrome extension application that integrates AI capabilities with browser history and user context. This project uses the Chrome History API, the Prompt API (on-device LLM), and the Summarizer API for generating intelligent suggestions.

**Base Technologies:**
- Vite with CRX plugin for Chrome extension bundling
- Tailwind CSS for styling
- Chrome Manifest V3
- ES6 modules
- Chrome extension APIs (history, storage, messaging, tabs, scripting)

---

## Architecture Overview

### File Structure
```
src/
├── manifest.json           # Chrome extension configuration
├── background.js           # Service worker for background tasks
├── content.js              # Content script injected into web pages
├── popup.html              # Extension popup UI
├── popup.js                # Popup logic and UI handling
├── style.css               # Global styles (Tailwind-based)
├── lib/
│   ├── ai-service.js       # AI service factory and implementations
│   ├── history-manager.js  # Chrome history API wrapper
│   ├── prompt-suggestion-engine.js # Core suggestion engine using Prompt & Summarizer APIs
│   └── redaction-manager.js # Data privacy/redaction handling
├── background/
├── content/
├── popup/
└── assets/                 # Icons and resources
```

### Build Configuration
- **Bundler:** Vite with `@crxjs/vite-plugin` for CRX bundling
- **Styling:** Tailwind CSS v4 with `@tailwindcss/vite`
- **Development Server:** Port 5173 with HMR enabled

---

## Core Components

### 1. **AI Service Layer** (`lib/ai-service.js`)

**Purpose:** Abstract AI platform integration using Factory Pattern

**Key Classes:**
- `AIService` - Base abstract class
- `ChatGPTService` - ChatGPT-specific implementation
  - Detects ChatGPT UI elements (textarea/contenteditable)
  - Extracts conversation context
  - Inserts/appends suggestions
- `AIServiceFactory` - Extensible factory for registering new AI platforms

**Integration Points:**
```javascript
// Detect if AI service is available
const service = AIServiceFactory.getService();

// Register new AI platform
AIServiceFactory.registerService('claudeai', ClaudeAIService);

// Get textarea for insertions
const textarea = service.getTextarea();

// Insert/append suggestions
service.insertText(suggestion);
service.appendText(suggestion);
```

**Extensibility:** To add a new AI platform:
1. Extend `AIService` class
2. Implement required methods: `isAvailable()`, `getTextarea()`, `getContext()`, `insertText()`
3. Register with `AIServiceFactory.registerService()`

---

### 2. **History Manager** (`lib/history-manager.js`)

**Purpose:** Access and process Chrome browser history with intelligent filtering

**Key Methods:**
- `getTopSearches(limit)` - Get most frequent Google searches
- `getAllGoogleSearches()` - Get all Google search queries
- `getSearchesFromLastMonth()` - Filter to 30-day window
- `getSearchesByDateRange(startDate, endDate)` - Custom date filtering

**Features:**
- Automatically extracts Google search queries from history URLs
- Handles multiple Google domains (google.com, google.co.uk, etc.)
- Removes special search operators (site:, intitle:, etc.)
- Message passing for content script compatibility
- Direct Chrome API access from background service worker

**Usage Contexts:**
1. **Background Service Worker:** Direct API access via `chrome.history`
2. **Content Script:** Message passing to background worker
3. **Popup:** Can use either approach

```javascript
// From background or popup
const searches = await historyManager.getTopSearches(10);

// From content script
// Automatically routes through message passing
const searches = await historyManager.getTopSearches(10);
```

---

### 3. **Prompt Suggestion Engine** (`lib/prompt-suggestion-engine.js`)

**Purpose:** Generate intelligent AI prompt suggestions based on browser history using Prompt API and Summarizer API

**Key Methods:**
- `generateSuggestions(context)` - Main entry point
- `initializeAPIs()` - Check API availability
- `summarizeContext(text)` - Use Summarizer API for text reduction

**AI API Integration:**

**Prompt API (On-Device LLM):**
- Check availability: `window.LanguageModel.availability()`
- Create session: `window.LanguageModel.create(options)`
- Generate: `session.prompt(messages)` with system/user roles
- Temperature, topK, and other parameters configurable

**Summarizer API (Optional):**
- Check availability: `window.Summarizer.availability()`
- Create summarizer: `window.Summarizer.create(options)`
- Summarize: `summarizer.summarize(text)`

**Suggestion Generation Strategy:**

1. **History Analysis:**
   - Fetch top 10 searches from last 30 days
   - Categorize by type: programming, documentation, errors, tools, concepts

2. **Primary Flow (with Prompt API):**
   - Create system prompt defining rules (5-12 words, specific, actionable)
   - Build categorized user prompt from search history
   - Generate 5 suggestions via LLM
   - Parse and clean output (remove bullets, numbers, etc.)

3. **Fallback Flow (without Prompt API):**
   - Generate pattern-based suggestions from categorized history
   - Create specific, topic-focused recommendations
   - Return 5 diverse suggestions

4. **Caching:**
   - 10-minute cache per session
   - Reduce API calls and improve responsiveness

**Example Output:**
```javascript
[
  "Explain React hooks with real-world examples",
  "How to debug TypeScript type errors",
  "Best practices for async/await in Node.js",
  "Compare different state management libraries",
  "Show examples of error handling patterns"
]
```

---

### 4. **Background Service Worker** (`background.js`)

**Purpose:** Handle background tasks and message routing

**Key Responsibilities:**
- Listen for content script messages
- Route history requests from content scripts
- Implement caching layer (5-minute cache)
- Clear cache on history deletion events

**Message Protocol:**
```javascript
// GET_HISTORY messages
{
  type: 'GET_HISTORY',
  action: 'getTopSearches' | 'getAllGoogleSearches' | 'getSearchesFromLastMonth',
  limit: number
}

// Response
{
  success: boolean,
  data: string[],
  fromCache: boolean,
  error?: string
}
```

**Cache Management:**
- Separate caches for each history action
- 5-minute TTL per cache entry
- Auto-clear on `chrome.history.onVisitRemoved` event

---

### 5. **Content Script** (`content.js`)

**Purpose:** Inject UI and handle user interactions in ChatGPT

**Key Features:**

**Input Detection:**
- Detects ChatGPT textarea (traditional or contenteditable)
- Hooks on first focus only
- Supports both old textarea and new ProseMirror-based UI

**Suggestion Popup:**
- Fixed-position overlay near cursor
- Shows loading state while generating
- Clickable suggestion items
- Auto-hides on blur/escape/outside click

**Text Insertion:**
- Handles both textarea and contenteditable elements
- Preserves cursor position after insertion
- Triggers proper DOM events for framework compatibility

**Local Caching:**
- Uses `chrome.storage.local`
- 10-minute TTL
- Reduces API calls across multiple focuses

**Redaction Integration:**
- Applies privacy filters to user input (10-second debounce)
- Supports patterns for PII, sensitive data
- Integrates with popup settings

---

### 6. **Popup UI** (`popup.html` / `popup.js`)

**Purpose:** Extension dashboard and settings

**Key Features:**
- Display history statistics (total searches, last 30 days)
- Show top 5 searches in last month
- Test history fetching
- Toggle and configure redaction patterns
- Real-time configuration sync

---

## Chrome Extension Configuration

### Manifest V3 (`manifest.json`)

**Permissions:**
```json
"permissions": [
  "history",        // Access browser history
  "storage",        // Store user preferences
  "activeTab",      // Get active tab
  "scripting",      // Inject scripts
  "tabs"            // Manage tabs
]
```

**Host Permissions:**
```json
"host_permissions": [
  "https://chatgpt.com/*",
  "https://chat.openai.com/*"
]
```

**Execution Context:**
- Background: Service worker (persistent, no DOM access)
- Content: Injected into ChatGPT pages (document_idle)
- Popup: Separate isolated context

**Message Passing Flow:**
```
Content Script (in webpage)
    ↓ chrome.runtime.sendMessage()
Background Service Worker
    ↓ chrome.runtime.sendMessage() (if needed to popup)
Popup
```

---

## API Dependencies

### Chrome APIs Used
- `chrome.history.*` - Query search history
- `chrome.storage.local` - Persist settings
- `chrome.runtime.sendMessage()` - Inter-script messaging
- `chrome.tabs` - Tab management
- `chrome.history.onVisitRemoved` - Cache invalidation events

### Experimental Web APIs
- **Prompt API (LanguageModel)** - On-device LLM
  - Feature detection: `'LanguageModel' in window`
  - Availability check: `window.LanguageModel.availability()`
  - Requires site to opt-in with appropriate headers

- **Summarizer API** - Text summarization
  - Feature detection: `'Summarizer' in window`
  - Availability check: `window.Summarizer.availability()`
  - Types: 'tldr', 'teaser', 'headline'

---

## Development Workflow

### Scripts
```bash
npm run dev      # Start Vite dev server (HMR enabled)
npm run build    # Build for production
npm run preview  # Preview production build
```

### Loading in Chrome
1. Build the extension: `npm run build`
2. Open `chrome://extensions/`
3. Enable "Developer mode"
4. Click "Load unpacked"
5. Select `/dist` folder

### Hot Module Replacement
- Changes to source files auto-reload
- Accessible at `http://localhost:5173`
- Background worker restarts on changes
- Content script injections may require page refresh

---

## Key Design Patterns

### 1. **Factory Pattern** (AIServiceFactory)
- Register multiple AI platforms without modifying core code
- Get platform-specific implementation automatically
- Extensible for future integrations

### 2. **Message Passing**
- Content scripts cannot directly access Chrome APIs
- Route history requests through background service worker
- Enables secure, controlled access

### 3. **Caching Layers**
- Background worker cache (5 min) - reduces API calls
- Content script cache (10 min) - improves UX responsiveness
- Suggestion engine cache (10 min) - AI API cost reduction

### 4. **Graceful Degradation**
- Falls back to pattern-based suggestions if Prompt API unavailable
- Uses text truncation if Summarizer API unavailable
- Works without experimental APIs (with reduced functionality)

### 5. **Event-Driven Architecture**
- Focus event triggers suggestion generation
- History deletion clears caches automatically
- Input changes trigger redaction pipeline

---

## Extension to Other Applications

### Using This Base for Similar Extensions

To create a new extension using this architecture:

1. **Replace AI Service:**
   - Extend `AIService` for your target platform
   - Update selectors for different UI (Claude, Gemini, etc.)
   - Register with factory

2. **Modify History Manager:**
   - Change search domain filtering (e.g., for Stack Overflow, Reddit)
   - Adjust history extraction logic for different patterns
   - Consider alternative data sources (tabs, bookmarks, etc.)

3. **Customize Suggestion Engine:**
   - Adjust categorization rules for your domain
   - Modify system prompt for different use cases
   - Change cache duration based on API costs

4. **Update Manifest:**
   - Change `host_permissions` for new target sites
   - Update extension metadata (name, description, icons)
   - Add new content script matches as needed

5. **Adapt Popup:**
   - Modify statistics displayed
   - Add platform-specific settings
   - Adjust styling for visual consistency

---

## Performance Considerations

### Optimization Strategies
1. **Message Batching** - Combine multiple history requests
2. **Cache Invalidation** - Smart TTL management
3. **Lazy Loading** - Initialize APIs only when needed
4. **Debouncing** - Redaction processing (10s)
5. **Content Script Injection** - Minimal DOM operations

### API Cost Management
- Prompt API calls cached for 10 minutes
- Batch categorization to reduce passes
- Summarizer usage conditional on availability
- Background worker caching reduces repeated calls

---

## Security & Privacy

### Built-in Protections
1. **Content Script Isolation** - Cannot access main page JS
2. **Message Passing Security** - Type-checked message protocol
3. **Storage Isolation** - Extension storage separate from web storage
4. **History Privacy** - Extracts only search queries (no full URLs)
5. **Redaction System** - Optional PII filtering

### Data Handling
- No data sent to external servers (on-device Prompt API)
- History data stays in browser
- User can configure/disable features
- Cache auto-clears on history deletion

---

## Debugging Tips

### Console Logging
- Background: `chrome://extensions` → Details → Errors
- Content: Inspect element on page
- Popup: Inspect popup window

### Message Passing Debug
```javascript
// Add logging to all messages
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('Message received:', { request, sender });
  // ... handle message
});
```

### Checking API Availability
```javascript
console.log('Prompt API:', 'LanguageModel' in window);
console.log('Summarizer API:', 'Summarizer' in window);
console.log('History API:', 'chrome' in window && 'history' in chrome);
```

### Loading Extension in Dev
- Use `npm run build` to create dist files
- Load from `/dist` folder in `chrome://extensions`
- Use console in extension details page for background worker logs

---

## References & Resources

### Chrome APIs Documentation
- [Chrome History API](https://developer.chrome.com/docs/extensions/reference/history/)
- [Chrome Storage API](https://developer.chrome.com/docs/extensions/reference/storage/)
- [Chrome Messaging](https://developer.chrome.com/docs/extensions/mv3/messaging/)
- [Manifest V3](https://developer.chrome.com/docs/extensions/mv3/manifest/)

### Experimental Web APIs
- [Prompt API (REPL Model API)](https://developer.chrome.com/docs/ai/built-in-apis/)
- [Summarizer API](https://developer.chrome.com/docs/ai/summarizer-api/)
- [Chrome AI Integration](https://developer.chrome.com/docs/ai/)

### Build Tools
- [Vite Documentation](https://vitejs.dev/)
- [CRX Plugin](https://github.com/crxjs/chrome-extension-tools)
- [Tailwind CSS](https://tailwindcss.com/)

---

## Example: Creating a Stack Overflow Helper Extension

### Modifications Needed:
1. **AIService:** Create `StackOverflowService` to detect answer textareas
2. **HistoryManager:** Extract Stack Overflow question searches instead of Google
3. **PromptSuggestionEngine:** Adjust system prompt for answering questions
4. **Manifest:** Change `host_permissions` to `https://stackoverflow.com/*`
5. **Content Script:** Hook into Stack Overflow answer textarea instead

### Code Example (AIService Extension):
```javascript
export class StackOverflowService extends AIService {
  constructor() {
    super('Stack Overflow');
    this.answerTextareaSelector = '.js-answer-textarea';
  }

  isAvailable() {
    return document.querySelector(this.answerTextareaSelector) !== null;
  }

  getTextarea() {
    return document.querySelector(this.answerTextareaSelector);
  }

  getContext() {
    // Extract question and existing answers for context
    const question = document.querySelector('.question-title')?.textContent || '';
    return question;
  }

  insertText(text) {
    const textarea = this.getTextarea();
    if (textarea) {
      textarea.value = text;
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
}
```

---

## Summary

This Chrome extension demonstrates:
- ✅ Modern Manifest V3 architecture
- ✅ Message passing for secure API access
- ✅ Integration with experimental Prompt & Summarizer APIs
- ✅ Intelligent caching and performance optimization
- ✅ Extensible factory patterns for multi-platform support
- ✅ Privacy-first data handling
- ✅ On-device AI without external API calls

Use this as a foundation for building similar AI-assisted browser extensions for any platform or use case.
