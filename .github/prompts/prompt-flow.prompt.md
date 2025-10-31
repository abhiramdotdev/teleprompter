# Prompt Flow Reference

## Overview
- Chrome extension injects a content script on supported AI assistants (ChatGPT, Perplexity, Claude, Gemini) to deliver prompt suggestions and redaction.
- Suggestions are built from recent browsing signals via `PromptSuggestionEngine` and shared with the side panel for synchronized UI.
- Redaction pipeline optionally cleans user-entered text with the Prompt API fallback to regex masking.

## Runtime Flow
1. **Focus Detection**: `content.js` observes assistant inputs, ensures the popup exists, and triggers `showSuggestions` when fields are empty.
2. **Suggestion Fetch**:
   - Calls `PromptSuggestionEngine.generateSuggestions()`.
   - Internally invokes `HistoryManager.getActivitySnapshot()` which pulls history/bookmark/reading list data directly or via background messaging.
   - Applies heuristics to craft up to five suggestions and stores them with a 10-minute TTL cache.
3. **Publishing**: Content script persists results to `chrome.storage.local` (`latestSuggestions`, `latestSuggestionsMeta`) and raises `SUGGESTIONS_UPDATED` runtime messages.
4. **Rendering**:
   - Popup UI in page displays suggestions next to the caret; clicking a row inserts text and dispatches synthetic input/change events.
   - `sidepanel.js` listens for storage changes, hydrates its list, and can relay selections back to active tabs with `APPLY_SUGGESTION`.
5. **Redaction (Optional)**: `handleInputChange` debounces edits; `RedactionManager.redactText()` starts a `LanguageModel` session (Prompt API) to replace sensitive data or uses regex fallback.

## Key Symbols
- `PromptSuggestionEngine` (builds cached suggestions from history context).
- `HistoryManager` (unified access to Chrome history/bookmarks/reading list with message fallback).
- `RedactionManager` (manages Prompt API session, patterns, and fallback masking).
- `publishSuggestions` in `content.js` (writes shared storage state + message broadcast).

## Background Service Worker
- `background.js` maintains a 5-minute cache of activity snapshots and resolves `GET_ACTIVITY_SNAPSHOT` requests from content scripts.
- Controls side panel availability by hostname and exposes a cache-clear message.

## APIs
- Chrome: `chrome.history`, `chrome.bookmarks`, `chrome.readingList`, `chrome.storage.local/sync`, `chrome.runtime.sendMessage`, `chrome.tabs`, `chrome.sidePanel`.
- Experimental: `window.LanguageModel` (Prompt API) and `window.Summarizer` when available.

## Persistence & Messaging
- Suggestion data lives in `chrome.storage.local` for cross-context reuse.
- Redaction patterns/settings persisted in `chrome.storage.sync`.
- Messaging contracts:
  - `{ type: 'GET_ACTIVITY_SNAPSHOT', limits }` ↔ background cache.
  - `{ type: 'APPLY_SUGGESTION', suggestion }` from side panel to content script.
  - `{ type: 'REDACTION_STATE_CHANGED' }` / `{ type: 'REDACTION_PATTERNS_UPDATED' }` for settings sync.
