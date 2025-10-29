import { HistoryManager } from './lib/history-manager.js';
import { RedactionManager } from './lib/redaction-manager.js';

const statusEl = document.getElementById('status');
const historyCountEl = document.getElementById('historyCount');
const monthCountEl = document.getElementById('monthCount');
const queriesListEl = document.getElementById('queriesList');
const testBtn = document.getElementById('testBtn');

// Redaction UI elements
const redactionToggle = document.getElementById('redactionToggle');
const redactionInput = document.getElementById('redactionInput');
const addRedactionBtn = document.getElementById('addRedactionBtn');
const redactionList = document.getElementById('redactionList');

const historyManager = new HistoryManager();
const redactionManager = new RedactionManager();

// Initialize popup
async function init() {
  try {
    statusEl.textContent = 'Fetching search history...';
    statusEl.className = 'mb-4 p-3 bg-blue-50 border border-blue-200 rounded text-sm text-blue-700';
    
    // Initialize redaction manager
    await redactionManager.init();
    
    // Get history stats
    const allQueries = await historyManager.getAllGoogleSearches();
    const monthQueries = await historyManager.getSearchesFromLastMonth();
    
    historyCountEl.textContent = allQueries.length;
    monthCountEl.textContent = monthQueries.length;
    
    // Get top queries from last month
    const topQueries = await historyManager.getTopSearches(5);
    
    if (topQueries.length > 0) {
      queriesListEl.innerHTML = topQueries
        .map(q => `<div class="text-xs text-gray-700 p-2 bg-gray-50 rounded">${q}</div>`)
        .join('');
    } else {
      queriesListEl.innerHTML = '<p class="text-xs text-gray-400">No searches found in last 30 days</p>';
    }
    
    // Initialize redaction UI
    updateRedactionUI();
    
    statusEl.textContent = 'Ready!';
    statusEl.className = 'mb-4 p-3 bg-green-50 border border-green-200 rounded text-sm text-green-700';
  } catch (error) {
    console.error('Error initializing popup:', error);
    statusEl.textContent = `Error: ${error.message}`;
    statusEl.className = 'mb-4 p-3 bg-red-50 border border-red-200 rounded text-sm text-red-700';
  }
}

// Test button
testBtn.addEventListener('click', async () => {
  const topQueries = await historyManager.getTopSearches(3);
  alert('Top 3 searches:\n' + topQueries.join('\n'));
});

// Redaction toggle
redactionToggle.addEventListener('change', async () => {
  await redactionManager.setEnabled(redactionToggle.checked);
  updateRedactionUI();
  
  // Notify content script
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) {
    chrome.tabs.sendMessage(tab.id, { 
      type: 'REDACTION_STATE_CHANGED', 
      enabled: redactionToggle.checked 
    }).catch(() => {
      // Ignore errors if content script not loaded
    });
  }
});

// Add redaction pattern
addRedactionBtn.addEventListener('click', async () => {
  const pattern = redactionInput.value.trim();
  if (pattern) {
    const added = await redactionManager.addPattern(pattern);
    if (added) {
      redactionInput.value = '';
      updateRedactionUI();
      
      // Notify content script
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) {
        chrome.tabs.sendMessage(tab.id, { 
          type: 'REDACTION_PATTERNS_UPDATED' 
        }).catch(() => {
          // Ignore errors if content script not loaded
        });
      }
    }
  }
});

// Allow Enter key to add pattern
redactionInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    addRedactionBtn.click();
  }
});

/**
 * Update redaction UI with current patterns
 */
function updateRedactionUI() {
  const patterns = redactionManager.getPatterns();
  const enabled = redactionManager.getEnabled();
  
  redactionToggle.checked = enabled;
  
  if (patterns.length === 0) {
    redactionList.innerHTML = '<p class="text-xs text-gray-400">No redaction patterns added...</p>';
  } else {
    redactionList.innerHTML = patterns.map((pattern, index) => `
      <div class="flex items-center justify-between text-xs p-2 bg-gray-50 rounded">
        <span class="text-gray-700">${pattern}</span>
        <button 
          data-index="${index}" 
          class="remove-pattern text-red-500 hover:text-red-700 font-bold"
          title="Remove"
        >
          ×
        </button>
      </div>
    `).join('');
    
    // Add remove handlers
    document.querySelectorAll('.remove-pattern').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const index = parseInt(e.target.getAttribute('data-index'));
        await redactionManager.removePattern(index);
        updateRedactionUI();
        
        // Notify content script
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab) {
          chrome.tabs.sendMessage(tab.id, { 
            type: 'REDACTION_PATTERNS_UPDATED' 
          }).catch(() => {
            // Ignore errors if content script not loaded
          });
        }
      });
    });
  }
}

// Initialize on page load
init();
