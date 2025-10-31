# Debugging Generic Insights Issue

## Changes Made

### 1. Enhanced Fallback Question Generation (`page-context-processor.js`)
- **Problem**: Fallback questions were too generic ("What is the riskiest assumption...")
- **Fix**: Questions now embed actual content from summary and entities
- **Example**: Instead of "Why does this tutorial matter?", now "How does React relate to the core claim: modern frameworks simplify state management?"

### 2. Added Comprehensive Logging
Added debug logs at every stage:

#### Page Capture (`page-context-processor.js`)
- Logs whether Prompt API is available
- Shows which fallbacks are being used (summary, entities, follow-ups)
- Displays first 3 follow-ups from API

#### Background Storage (`background.js`)
- Logs incoming insights with follow-up counts
- Shows sanitization results
- Confirms storage updates with samples

#### Suggestion Engine (`prompt-suggestion-engine.js`)
- Shows insight count and content
- Logs follow-up collection results
- Indicates when falling back to generic suggestions

## What to Check

### 1. Open Browser Console
Navigate to any page and check console for:

```
[PageContextProcessor] Prompt API results
- hasGenerated: true/false  ← Is Prompt API working?
- followUpCount: X          ← How many from API?
```

If `hasGenerated: false`, Prompt API is not available. Enable Chrome's built-in AI:
1. chrome://flags/#optimization-guide-on-device-model
2. chrome://flags/#prompt-api-for-gemini-nano
3. Restart Chrome

### 2. Check Background Console
1. Go to chrome://extensions
2. Click "service worker" under your extension
3. Look for:

```
[Background] Received insight save request
- followUpCount: X
- followUpSamples: [...]
```

### 3. Verify Storage
Check chrome.storage.local (your screenshot):
- `latestPageInsight` should NOT be null
- `contextQuestionBank` should have page-specific questions
- Questions should reference actual page content, not templates

## Expected Flow

### With Prompt API (Best Case)
1. Page loads → Prompt API generates summary/entities/follow-ups
2. Background sanitizes and stores
3. Suggestion engine uses stored follow-ups
4. **Result**: Highly specific questions about the actual page content

### Without Prompt API (Fallback)
1. Page loads → Prompt API unavailable
2. Uses `_buildFollowUps` with improved templates
3. Questions embed summary snippets and entity names
4. **Result**: Still specific to page, but simpler structure

### Current Issue (What You're Seeing)
1. Questions are from `prompt-suggestion-engine.js` fallbacks
2. This means insights have NO follow-ups
3. Could be because:
   - Prompt API returns empty results
   - Follow-ups are being filtered out (score < 0.65)
   - Sanitization is too aggressive

## Next Steps

1. **Reload extension** to get new logging
2. **Browse to any content-rich page** (e.g., a blog post or documentation)
3. **Check console logs** to see which path is taken
4. **Share the console output** showing:
   - `[PageContextProcessor]` logs
   - `[Background]` logs
   - `[PromptSuggestionEngine]` logs
