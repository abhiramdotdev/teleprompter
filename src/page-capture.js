import { PageContextProcessor } from './lib/page-context-processor.js';

const CAPTURE_FLAG = '__promptSuggesterCapture';

if (!window[CAPTURE_FLAG]) {
  window[CAPTURE_FLAG] = true;

  const processor = new PageContextProcessor();
  const kickoff = () => {
    processor.processCurrentPage().catch((error) => {
      console.error('PromptSuggester page capture error:', error);
    });
  };

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(kickoff, 1500);
  } else {
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'complete' || document.readyState === 'interactive') {
        setTimeout(kickoff, 1500);
      }
    }, { once: true });
  }
}
