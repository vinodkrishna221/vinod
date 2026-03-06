/**
 * ContextVault — Heuristic Scorer (Pass 1)
 * Scores user messages for "memory-worthiness" using keyword/pattern signals.
 * Messages scoring >= 2 become CANDIDATES for extraction.
 */

// ──────────────── Signal Definitions ────────────────

const POSITIVE_SIGNALS = [
    // Identity statements (+3)
    { pattern: /\b(?:my name is|i'?m called|call me|i am|i'?m a|i'?m an)\b/i, weight: 3, label: 'identity_statement' },
    { pattern: /\b(?:i work at|i work for|i'?m employed at|my company is|i joined)\b/i, weight: 3, label: 'workplace' },

    // Strong preference indicators (+3)
    { pattern: /\b(?:always|never|prefer|i like|don'?t ever|i love using)\b/i, weight: 3, label: 'strong_preference' },

    // Corrections — strongest memory signal (+3)
    { pattern: /^(?:no,|not like that|instead,?|actually,?|wait,?|that'?s wrong)/i, weight: 3, label: 'correction' },

    // Format instructions (+2)
    { pattern: /\b(?:in table|as (?:a )?table|as bullet points?|in JSON|use markdown|in (?:a )?list|as (?:a )?list|in code|step by step)\b/i, weight: 2, label: 'format_instruction' },

    // Mild preference indicators (+1)
    { pattern: /\b(?:please use|keep it|make it|make sure to|i want you to)\b/i, weight: 1, label: 'mild_preference' },
];

const NEGATIVE_SIGNALS = [
    // Content generation requests (-3)
    { pattern: /^(?:write|create|generate|make me a|draft|compose|produce)\b/i, weight: -3, label: 'generation_request' },

    // Content type indicators (-3)
    { pattern: /\b(?:essay|paragraph|article|story|letter|report|summary|blog post)\b/i, weight: -3, label: 'content_type' },

    // Temporal qualifiers — NOT permanent preferences (-3)
    { pattern: /\b(?:this time|for now|just this once|just for this|only this time|temporarily|for this one)\b/i, weight: -3, label: 'temporal_qualifier' },

    // Code blocks — likely a debug/task request (-2)
    { pattern: /```/, weight: -2, label: 'code_block' },

    // Knowledge questions (-1)
    { pattern: /\b(?:explain|what is|how does|how to|how do|what are|why does|can you tell me)\b/i, weight: -1, label: 'knowledge_question' },

    // File paths and URLs (-1)
    { pattern: /(?:https?:\/\/|www\.|[a-zA-Z]:\\|\/(?:usr|home|var|etc)\/)/i, weight: -1, label: 'file_path_or_url' },
];

// ──────────────── Sentence Splitting ────────────────

// Common abbreviations that shouldn't split sentences
const ABBREVIATIONS = new Set([
    'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'rd', 'ave',
    'vs', 'etc', 'e.g', 'i.e', 'fig', 'approx', 'dept', 'est',
    'inc', 'ltd', 'corp', 'co', 'no', 'vol',
]);

/**
 * Split a message into individual sentences.
 * Respects abbreviations, code blocks, and multi-line structure.
 */
export function splitSentences(message) {
    if (!message || typeof message !== 'string') return [];

    // Remove code blocks entirely (they're not memory-worthy)
    const withoutCode = message.replace(/```[\s\S]*?```/g, ' [CODE_BLOCK] ');

    // Split on sentence-ending punctuation, newlines, and semicolons
    const raw = withoutCode
        .replace(/\n+/g, '. ')
        .split(/(?<=[.!?])\s+|(?<=\n)\s*/)
        .map(s => s.trim())
        .filter(s => s.length > 0);

    // Re-merge fragments that were split on abbreviations
    const merged = [];
    for (let i = 0; i < raw.length; i++) {
        const part = raw[i];
        // Check if previous sentence ended with an abbreviation
        if (merged.length > 0) {
            const prev = merged[merged.length - 1];
            const lastWord = prev.replace(/\.$/, '').split(/\s+/).pop()?.toLowerCase() || '';
            if (ABBREVIATIONS.has(lastWord)) {
                merged[merged.length - 1] = prev + ' ' + part;
                continue;
            }
        }
        merged.push(part);
    }

    return merged.filter(s => {
        // Filter out empty/trivial fragments
        const clean = s.replace(/[^a-zA-Z0-9]/g, '');
        return clean.length >= 3;
    });
}

// ──────────────── Scoring ────────────────

/**
 * Strip markdown formatting for cleaner text analysis.
 */
function stripForScoring(text) {
    return text
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`[^`]*`/g, ' ')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/#{1,6}\s/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Score a single sentence for memory-worthiness.
 * @param {string} sentence - The sentence to score
 * @returns {{ score: number, signals: Array<{label: string, weight: number}> }}
 */
export function scoreSentence(sentence) {
    const clean = stripForScoring(sentence);
    let score = 0;
    const signals = [];

    // Apply positive signals
    for (const signal of POSITIVE_SIGNALS) {
        if (signal.pattern.test(clean)) {
            score += signal.weight;
            signals.push({ label: signal.label, weight: signal.weight });
        }
    }

    // Apply negative signals
    for (const signal of NEGATIVE_SIGNALS) {
        if (signal.pattern.test(clean)) {
            score += signal.weight; // weight is already negative
            signals.push({ label: signal.label, weight: signal.weight });
        }
    }

    // Short message with instruction tone bonus (+2)
    if (clean.length < 50 && clean.length > 5) {
        const hasImperativeTone = /^(?:use|keep|make|always|never|don'?t|avoid|prefer|remember)\b/i.test(clean);
        if (hasImperativeTone) {
            score += 2;
            signals.push({ label: 'short_instruction', weight: 2 });
        }
    }

    // Long message penalty (-2)
    if (clean.length > 500) {
        score += -2;
        signals.push({ label: 'long_message', weight: -2 });
    }

    return { score, signals };
}

/**
 * Score a full user message by splitting into sentences and scoring each.
 * @param {string} message - The full user message
 * @returns {{
 *   score: number,
 *   signals: Array<{label: string, weight: number}>,
 *   sentences: Array<{text: string, score: number, signals: Array}>,
 *   candidateSentences: Array<{text: string, score: number, signals: Array}>
 * }}
 */
export function scoreMessage(message) {
    if (!message || typeof message !== 'string') {
        return { score: 0, signals: [], sentences: [], candidateSentences: [] };
    }

    const CANDIDATE_THRESHOLD = 2;
    const sentences = splitSentences(message);

    // If message is very short (single sentence effectively), score as whole
    if (sentences.length <= 1) {
        const text = sentences[0] || message;
        const result = scoreSentence(text);
        const sentenceData = { text, score: result.score, signals: result.signals };
        return {
            score: result.score,
            signals: result.signals,
            sentences: [sentenceData],
            candidateSentences: result.score >= CANDIDATE_THRESHOLD ? [sentenceData] : [],
        };
    }

    // Score each sentence independently
    const scoredSentences = sentences.map(text => {
        const result = scoreSentence(text);
        return { text, score: result.score, signals: result.signals };
    });

    // Overall score is the max sentence score (one good sentence = message is worth processing)
    const maxScore = Math.max(...scoredSentences.map(s => s.score));
    const allSignals = scoredSentences.flatMap(s => s.signals);
    const candidateSentences = scoredSentences.filter(s => s.score >= CANDIDATE_THRESHOLD);

    return {
        score: maxScore,
        signals: allSignals,
        sentences: scoredSentences,
        candidateSentences,
    };
}
