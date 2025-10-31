# Critical Fix: Prompt API Integration

## The Problem
The Prompt API was **never working** because we were using the wrong API surface.

## What Was Wrong

### 1. Wrong Global Object
```javascript
// ❌ WRONG - This doesn't exist
window.languageModel.create()

// ✅ CORRECT - Capital L, global scope
LanguageModel.create()
// or
self.LanguageModel.create()
```

### 2. Wrong API Shape
```javascript
// ❌ WRONG - Old/deprecated API
await languageModel.create({
  systemPrompt: 'You are helpful',
  temperature: 0.2
});
const { output } = await session.prompt({ prompt: 'Hello' });

// ✅ CORRECT - Current API
await LanguageModel.create({
  initialPrompts: [
    { role: 'system', content: 'You are helpful' }
  ],
  temperature: 0.2
});
const output = await session.prompt('Hello');
```

### 3. Missing Availability Check
```javascript
// ✅ MUST check availability first
const availability = await LanguageModel.availability();
// Returns: 'readily', 'after-download', 'downloadable', or 'unavailable'
```

## Changes Made

### page-context-processor.js
1. Changed `window.languageModel` → `self.LanguageModel`
2. Added `LanguageModel.availability()` check
3. Changed `systemPrompt` → `initialPrompts` array with `{ role: 'system', content: ... }`
4. Changed `prompt({ prompt: text })` → `prompt(text)` (direct string)
5. Removed destructuring `{ output: ... }` (returns string directly)
6. Added comprehensive logging at every step

## Testing Steps

1. **Reload Extension**
   - Go to `chrome://extensions`
   - Click reload button

2. **Check Console**
   Navigate to any content page and look for:
   ```
   [PageContextProcessor] Prompt API availability: readily
   [PageContextProcessor] Creating insight generator...
   [PageContextProcessor] Model params: {defaultTopK: 3, ...}
   [PageContextProcessor] Calling Prompt API for summary...
   [PageContextProcessor] Received summary output: {...}
   ```

3. **Verify Storage**
   After browsing, check `chrome.storage.local`:
   - `latestPageInsight` should have real content
   - Follow-ups should be specific to the page
   - Questions should reference actual content

## Expected Behavior Now

### If Prompt API Available
- Console shows "availability: readily" or "after-download"
- Model generates summary/entities/follow-ups
- Questions are **highly specific** to page content
- Example: "How does React Fiber's reconciliation algorithm improve performance compared to the stack-based approach?"

### If Prompt API Unavailable  
- Console shows "availability: unavailable"
- Falls back to improved templates
- Questions embed summary snippets and entity names
- Example: "What evidence supports 'React Fiber improves performance'?"
- Still much better than before!

## What Changed in Chrome's API

Based on the official docs (as of Chrome 138):
- API moved from `window.languageModel` to global `LanguageModel`
- `systemPrompt` replaced with `initialPrompts` array
- `prompt()` now returns string directly, not `{ output: string }`
- Must check `availability()` before creating session
- Can monitor download progress with `monitor` callback

## Next Actions

1. Reload extension
2. Browse to a content-rich page
3. Check console for new logs
4. Verify storage contains specific questions
5. Share console output if still seeing generic suggestions
