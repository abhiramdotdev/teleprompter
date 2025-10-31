# Processing Queue Implementation

**Date:** October 31, 2025  
**Feature:** Background Processing Queue with Status Tracking  
**File:** `src/page-capture.js`

---

## Problem Statement

When users reload pages quickly or have multiple tabs open, the extension could:
1. Process the same page multiple times simultaneously
2. Waste resources on redundant processing
3. Not provide feedback about processing status

---

## Solution: Processing Queue System

### Overview

Implemented a persistent queue in `chrome.storage.local` that tracks URLs currently being processed. When a page reload happens:

1. **Check if already processed** (24hr cache)
2. **Check if currently processing** (in queue)
3. **If neither**, add to queue and process
4. **When done**, mark as processed and remove from queue

---

## Implementation Details

### New Storage Keys

```javascript
PROCESSING_QUEUE_KEY = 'processingQueue'
// Structure:
{
  "https://example.com": {
    startedAt: 1730387400000,
    tabId: "extension-id"
  }
}
```

### Key Functions

#### 1. `isCurrentlyProcessing()`
- Checks if URL is in processing queue
- Returns `true` if processing started within last 2 minutes
- Treats entries older than 2 minutes as stale

#### 2. `markAsProcessing()`
- Adds URL to queue with timestamp
- Records tab ID for tracking
- Logs queue size

#### 3. `removeFromProcessing()`
- Removes URL from queue when done
- Called in `finally` block to ensure cleanup
- Handles both success and error cases

#### 4. `cleanupProcessingQueue()`
- Runs every 60 seconds
- Removes stale entries (>2 minutes old)
- Prevents queue from growing indefinitely

---

## Processing Flow

### Normal Flow (First Visit)
```
Page Load
  ↓
10s + Engagement Detection
  ↓
Check: Already processed? → No
  ↓
Check: Currently processing? → No
  ↓
Add to queue
  ↓
Process page (AI analysis, etc.)
  ↓
Mark as processed
  ↓
Remove from queue
```

### Reload During Processing
```
Page Reload
  ↓
Check: Already processed? → No
  ↓
Check: Currently processing? → Yes
  ↓
Skip processing
  ↓
Log: "Processing already in progress"
```

### Reload After Processing
```
Page Reload
  ↓
Check: Already processed? → Yes
  ↓
Skip processing
  ↓
Log: "URL processed recently"
```

---

## Configuration

```javascript
PROCESSING_TIMEOUT = 2 * 60 * 1000  // 2 minutes
// Max time a URL can be in queue before considered stale

URL_CACHE_DURATION = 24 * 60 * 60 * 1000  // 24 hours
// How long to remember a processed URL

CLEANUP_INTERVAL = 60000  // 1 minute
// How often to clean stale queue entries
```

---

## Status API

Added message listener for external status queries:

```javascript
// From popup/sidepanel:
chrome.tabs.sendMessage(tabId, { 
  type: 'GET_PROCESSING_STATUS' 
}, (response) => {
  console.log(response);
  // {
  //   url: "https://example.com",
  //   processed: false,
  //   processing: true,
  //   scheduled: true
  // }
});
```

**Response Fields:**
- `url` - Current page URL
- `processed` - Was processed in last 24 hours
- `processing` - Currently in processing queue
- `scheduled` - Processing scheduled for this page load

---

## Benefits

### 1. Prevents Duplicate Processing
- Same URL won't be processed multiple times
- Works across page reloads
- Works across multiple tabs (same URL)

### 2. Resource Efficiency
- No wasted CPU on redundant AI calls
- No duplicate storage writes
- Cleaner background activity

### 3. Better User Experience
- Consistent results across reloads
- Predictable behavior
- Can query processing status

### 4. Handles Edge Cases
- Stale entries auto-cleanup
- Crash recovery (2min timeout)
- Multiple tabs of same URL

---

## Edge Cases Handled

### Case 1: Processing Crashes
**Problem:** Processing starts but never completes  
**Solution:** 2-minute timeout treats entry as stale  
**Result:** Page will be reprocessed after 2 minutes

### Case 2: Quick Page Reloads
**Problem:** User reloads page multiple times  
**Solution:** Queue check prevents reprocessing  
**Result:** Only first load triggers processing

### Case 3: Multiple Tabs
**Problem:** Same URL open in multiple tabs  
**Solution:** Shared queue in storage  
**Result:** Only first tab processes

### Case 4: Browser Restart
**Problem:** Queue might have stale entries  
**Solution:** Cleanup runs on interval  
**Result:** Stale entries removed within 1 minute

---

## Console Logging

### Info Messages
```javascript
"[PageCapture] Marked URL as processing"
"[PageCapture] URL is currently being processed"
"[PageCapture] Removed URL from processing queue"
"[PageCapture] Skipping - already processed recently"
```

### Warning Messages
```javascript
"[PageCapture] Found stale processing entry, will reprocess"
"[PageCapture] Cleaning up stale processing entry"
```

### Log Details Include:
- URL being processed
- Age of processing entry
- Queue size
- Timestamps in ISO format

---

## Testing Scenarios

### Scenario 1: Normal Processing
1. Load page
2. Wait 10s + interact
3. Check console for "Marked URL as processing"
4. Wait for completion
5. Check console for "Removed URL from processing queue"

### Scenario 2: Quick Reload
1. Load page
2. Wait 10s + interact
3. Immediately reload page
4. Check console for "Processing already in progress"
5. Verify no duplicate processing

### Scenario 3: Reload After Completion
1. Load page and let it process
2. Wait for completion
3. Reload page
4. Check console for "URL processed recently"
5. Verify no reprocessing (for 24 hours)

### Scenario 4: Stale Entry Cleanup
1. Manually add old entry to queue:
   ```javascript
   chrome.storage.local.set({
     processingQueue: {
       'http://test.com': { startedAt: Date.now() - 300000 }
     }
   });
   ```
2. Wait 1 minute for cleanup
3. Check console for "Cleaning up stale processing entry"

---

## Performance Impact

### Storage Operations
- **Reads:** 2 per page load (processed check + queue check)
- **Writes:** 2 per processing (mark as processing + mark as processed)
- **Overhead:** Minimal (~1-2ms per operation)

### Memory
- Queue size: ~100-200 bytes per URL
- Expected max: ~50 URLs in queue = ~10KB
- Auto-cleanup prevents growth

### CPU
- Cleanup runs every 60s
- Processing: <1ms
- Negligible impact

---

## Future Enhancements

### Potential Improvements

1. **Priority Queue**
   - Process user's active tab first
   - Background tabs lower priority

2. **Cross-Tab Communication**
   - Broadcast processing status
   - Live updates when tab finishes

3. **Processing Analytics**
   - Track average processing time
   - Identify slow pages
   - Performance metrics

4. **User Notifications**
   - Toast when processing starts/completes
   - Badge icon showing queue size
   - Processing progress indicator

5. **Smart Retry**
   - Retry failed processing with exponential backoff
   - Different timeout for different content types

---

## Rollback Plan

If issues arise, simply revert `page-capture.js` to previous version:
- Queue logic removed
- Back to simple 10s + engagement trigger
- No data loss (queue is separate from processed URLs)

---

## Success Metrics

### Key Indicators
1. **Duplicate Processing Rate:** Should be 0%
2. **Queue Cleanup Rate:** Stale entries removed within 1 minute
3. **Storage Growth:** Queue size should remain <50 entries
4. **Processing Reliability:** 99%+ successful processing

### Monitor
- Console logs for "already processing" messages
- Queue size in storage
- Processing success rate
- User reports of duplicate processing

---

## Conclusion

The processing queue system ensures:
- ✅ No duplicate processing of same URL
- ✅ Efficient resource usage
- ✅ Handles page reloads gracefully
- ✅ Works across multiple tabs
- ✅ Auto-cleanup of stale entries
- ✅ Query-able processing status

**Result:** More robust, efficient page capture that respects user reloads and multi-tab workflows.
