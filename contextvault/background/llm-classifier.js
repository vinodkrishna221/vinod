/**
 * ContextVault — LLM Classifier (Pass 2)
 * Uses Gemini Flash API to classify candidate sentences as memories.
 * Opt-in only — requires API key in settings.
 */

// ──────────────── Constants ────────────────

const GEMINI_API_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent';
const API_TIMEOUT_MS = 5000;
const MAX_BATCH_SIZE = 5;

// ──────────────── Prompt Template ────────────────

function buildPrompt(candidateSentences, existingMemories) {
    const existingContext = existingMemories.length > 0
        ? existingMemories
            .slice(0, 20)
            .map(m => `- [${m.category}] ${m.content}`)
            .join('\n')
        : '(No existing memories yet)';

    return `You are a memory classifier for an AI assistant. Your job is to determine if a user's message contains REUSABLE PERSONAL INFORMATION that should be remembered across future conversations.

STORE as memory (these apply to ALL future conversations):
- Personal identity (name, age, location, profession)
- Skills and expertise ("I know React", "I'm good at Python")
- Preferences ("I prefer tables", "keep answers short")
- Projects ("I'm building a Chrome extension")
- Goals ("I want to learn Rust")
- Communication style ("be casual", "use bullet points")
- Workplace/School ("I work at Google", "I study at MIT")
- Corrections that reveal preferences ("no, shorter please")

DO NOT store (these are ONE-TIME tasks):
- Content generation requests ("write an essay", "create a paragraph")
- Knowledge questions ("what is machine learning?")
- Code debugging requests
- Translation requests
- Calculations
- Temporary overrides ("just this once, use formal tone")

Here are the user's existing memories for dedup context:
${existingContext}

For each sentence, respond in this JSON format ONLY (no markdown, no explanation):
{
  "memories": [
    {
      "content": "extracted fact in clear, concise form",
      "category": "identity|skills|projects|preferences|goals|context|style",
      "confidence": 0.0-1.0,
      "reasoning": "why this is/isn't a memory"
    }
  ],
  "skipped": ["sentence that was correctly skipped and why"]
}

Classify these candidate sentences:
${candidateSentences.map((s, i) => `${i + 1}. "${s}"`).join('\n')}`;
}

// ──────────────── API Call ────────────────

/**
 * Call the Gemini Flash API with the given prompt.
 * @param {string} prompt - The prompt to send
 * @param {string} apiKey - Gemini API key
 * @returns {Promise<string>} - The response text
 */
async function callGeminiAPI(prompt, apiKey) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

    try {
        const response = await fetch(`${GEMINI_API_URL}?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: {
                    temperature: 0.1,
                    maxOutputTokens: 2048,
                    responseMimeType: 'application/json',
                },
            }),
            signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
            const errorBody = await response.text().catch(() => 'No error body');
            throw new Error(`Gemini API error ${response.status}: ${errorBody}`);
        }

        const data = await response.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;

        if (!text) {
            throw new Error('No text in Gemini response');
        }

        return text;
    } catch (err) {
        clearTimeout(timeoutId);
        if (err.name === 'AbortError') {
            throw new Error('Gemini API request timed out after 5 seconds');
        }
        throw err;
    }
}

// ──────────────── JSON Parsing ────────────────

/**
 * Parse JSON from LLM response, handling markdown code fences.
 */
function parseResponse(responseText) {
    // Strip markdown code fences if present
    let cleanText = responseText.trim();
    if (cleanText.startsWith('```')) {
        cleanText = cleanText.replace(/^```(?:json)?\s*\n?/, '').replace(/\n?\s*```$/, '');
    }

    return JSON.parse(cleanText);
}

// ──────────────── Main Classifier ────────────────

/**
 * Classify candidate sentences using Gemini Flash API.
 * @param {string[]} candidates - Array of candidate sentence strings
 * @param {Array} existingMemories - Existing memory objects for dedup context
 * @param {string} apiKey - Gemini API key
 * @param {string} [platform='unknown'] - Source platform (chatgpt, claude, gemini)
 * @param {string} [conversationUrl=''] - Conversation URL
 * @returns {Promise<{ memories: Array, skipped: string[] }>}
 */
export async function classifyMemories(candidates, existingMemories, apiKey, platform = 'unknown', conversationUrl = '') {
    if (!candidates || candidates.length === 0) {
        return { memories: [], skipped: [] };
    }

    if (!apiKey) {
        console.warn('[ContextVault] LLM Classifier: No API key provided, skipping');
        return { memories: [], skipped: candidates };
    }

    const allMemories = [];
    const allSkipped = [];
    const now = new Date().toISOString();

    // Process in batches of MAX_BATCH_SIZE
    for (let i = 0; i < candidates.length; i += MAX_BATCH_SIZE) {
        const batch = candidates.slice(i, i + MAX_BATCH_SIZE);

        try {
            const prompt = buildPrompt(batch, existingMemories);
            console.log(`[ContextVault] LLM Classifier: Sending batch of ${batch.length} candidates to Gemini Flash`);

            const responseText = await callGeminiAPI(prompt, apiKey);
            const parsed = parseResponse(responseText);

            // Process classified memories
            if (parsed.memories && Array.isArray(parsed.memories)) {
                for (const mem of parsed.memories) {
                    if (!mem.content || !mem.category) continue;

                    // Validate category
                    const validCategories = ['identity', 'skills', 'projects', 'preferences', 'goals', 'context', 'style'];
                    const category = validCategories.includes(mem.category) ? mem.category : 'context';

                    allMemories.push({
                        id: generateUUID(),
                        content: mem.content,
                        category: category,
                        tags: [category, 'ai-classified'],
                        source: {
                            platform: platform,
                            conversationUrl: conversationUrl,
                            timestamp: now,
                        },
                        confidence: typeof mem.confidence === 'number'
                            ? Math.min(Math.max(mem.confidence, 0), 1)
                            : 0.7,
                        verified: false,
                        archived: false,
                        extractionMethod: 'ai',
                        createdAt: now,
                        updatedAt: now,
                    });
                }
            }

            // Track skipped sentences
            if (parsed.skipped && Array.isArray(parsed.skipped)) {
                allSkipped.push(...parsed.skipped);
            }

            console.log(`[ContextVault] LLM Classifier: Batch result — ${parsed.memories?.length || 0} memories, ${parsed.skipped?.length || 0} skipped`);

        } catch (err) {
            console.error(`[ContextVault] LLM Classifier error: ${err.message}`);
            console.log('[ContextVault] LLM Classifier: Falling back to heuristic-only for this batch');

            // Graceful fallback: treat candidates as potential memories with moderate confidence
            for (const sentence of batch) {
                allMemories.push({
                    id: generateUUID(),
                    content: sentence,
                    category: 'context',
                    tags: ['context', 'fallback'],
                    source: {
                        platform: platform,
                        conversationUrl: conversationUrl,
                        timestamp: now,
                    },
                    confidence: 0.6,
                    verified: false,
                    archived: false,
                    extractionMethod: 'ai',
                    createdAt: now,
                    updatedAt: now,
                });
            }
        }
    }

    return { memories: allMemories, skipped: allSkipped };
}

// ──────────────── Utilities ────────────────

function generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}
