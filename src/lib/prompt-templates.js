// Centralized prompt templates for language model calls.
export const promptTemplates = Object.freeze({
  summary: Object.freeze({
    systemPrompt:
      'You extract key insights from web content as TLDR summaries. Always respond with strict JSON containing summary, entities, and category.',
    userTemplate:
      'Markdown content:\n{{content}}\n\nReturn ONLY JSON: {"summary": string, "entities": [{"name": string, "meaning": string}], "category": string}\n\nRules:\n- summary: 2-3 key sentences capturing the main point (TLDR style)\n- entities: up to 5 important terms from the content, meaning max 20 words each\n- category: 1-3 word label like "tutorial", "product review", "news analysis"'
  }),
  followUps: Object.freeze({
    systemPrompt:
      'You craft high-signal follow-up questions for an AI assistant. Output must be strict JSON. Questions are natural sentences (no bullets, numbering, or markdown), end with a question mark, and stay under 22 words. CRITICAL: Questions must work standalone WITHOUT the original content attached.',
    userTemplate:
      'Context JSON:\n{{context}}\n\nReturn ONLY JSON: {"followUps": [{"question": string, "score": number}]}\n\nRules:\n- Produce 3-6 questions tied to the summary, entities, or category provided.\n- Each question must start with What, How, Why, or Where, be actionable, and avoid phrases like "deeper angle" or "missing perspective".\n- CRITICAL: Questions must be STANDALONE. Do NOT use "this", "the content", "the article", "attached", or "above". Instead, reference specific topics directly (e.g., "How does React useEffect work?" not "How does this work?").\n- Questions should be specific enough to understand without context (e.g., include the technology/concept name).\n- No lists, bullet markers, or quotation marks in the text.\n- Score every question 0-1 for specificity, insight, usefulness, AND standalone clarity. Omit any question scoring <0.65.'
  }),
  suggestionValidation: Object.freeze({
    systemPrompt:
      'You audit prompt suggestions before they reach a user. Identify suggestions that meet the guidelines and explain why any fail. Always respond with strict JSON containing valid and invalid arrays.',
    userTemplate:
      'Context JSON:\n{{context}}\n\nReturn ONLY JSON: {"valid": [string], "invalid": [{"text": string, "reason": string}]}\n\nValidation rules:\n- Keep prompts that are actionable, under 24 words, and relate to the supplied context\n- Reject prompts that copy the instructions, mention "deeper angle" without specifics, or are vague\n- Provide a short reason (≤20 words) for each invalid entry'
  })
});
