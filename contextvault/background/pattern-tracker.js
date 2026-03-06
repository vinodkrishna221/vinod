/**
 * ContextVault — Pattern Frequency Tracker
 * Tracks recurring patterns across messages to detect implicit preferences.
 * When a pattern reaches 3+ occurrences, it auto-promotes to a memory.
 */

import { CV_CONSTANTS } from './imports.js';

// ──────────────── Pattern Definitions ────────────────

const TRACKABLE_PATTERNS = [
    // Format requests → category: 'style'
    { key: 'format_table', pattern: /\b(?:in (?:a )?table|as (?:a )?table|table format|tabular)\b/i, category: 'style', memoryContent: 'Prefers data in table format', label: 'format' },
    { key: 'format_bullets', pattern: /\b(?:bullet points?|bulleted list|as bullets)\b/i, category: 'style', memoryContent: 'Prefers bullet point format', label: 'format' },
    { key: 'format_numbered', pattern: /\b(?:numbered list|numbered steps|step by step)\b/i, category: 'style', memoryContent: 'Prefers numbered/step-by-step format', label: 'format' },
    { key: 'format_json', pattern: /\b(?:in JSON|JSON format|as JSON)\b/i, category: 'style', memoryContent: 'Prefers JSON format for data', label: 'format' },
    { key: 'format_markdown', pattern: /\b(?:use markdown|in markdown|markdown format)\b/i, category: 'style', memoryContent: 'Prefers markdown formatting', label: 'format' },
    { key: 'format_code_block', pattern: /\b(?:in (?:a )?code block|code blocks?|as code)\b/i, category: 'style', memoryContent: 'Prefers code block formatting', label: 'format' },

    // Tech mentions → category: 'skills'
    { key: 'tech_python', pattern: /\bpython\b/i, category: 'skills', memoryContent: 'Uses Python', label: 'tech' },
    { key: 'tech_javascript', pattern: /\bjavascript\b/i, category: 'skills', memoryContent: 'Uses JavaScript', label: 'tech' },
    { key: 'tech_typescript', pattern: /\btypescript\b/i, category: 'skills', memoryContent: 'Uses TypeScript', label: 'tech' },
    { key: 'tech_react', pattern: /\breact\b/i, category: 'skills', memoryContent: 'Uses React', label: 'tech' },
    { key: 'tech_vue', pattern: /\bvue(?:\.?js)?\b/i, category: 'skills', memoryContent: 'Uses Vue.js', label: 'tech' },
    { key: 'tech_angular', pattern: /\bangular\b/i, category: 'skills', memoryContent: 'Uses Angular', label: 'tech' },
    { key: 'tech_nodejs', pattern: /\bnode(?:\.?js)?\b/i, category: 'skills', memoryContent: 'Uses Node.js', label: 'tech' },
    { key: 'tech_rust', pattern: /\brust\b/i, category: 'skills', memoryContent: 'Uses Rust', label: 'tech' },
    { key: 'tech_go', pattern: /\bgo(?:lang)?\b/i, category: 'skills', memoryContent: 'Uses Go', label: 'tech' },
    { key: 'tech_java', pattern: /\bjava\b(?!\s*script)/i, category: 'skills', memoryContent: 'Uses Java', label: 'tech' },
    { key: 'tech_csharp', pattern: /\bc#\b/i, category: 'skills', memoryContent: 'Uses C#', label: 'tech' },
    { key: 'tech_sql', pattern: /\bsql\b/i, category: 'skills', memoryContent: 'Uses SQL', label: 'tech' },
    { key: 'tech_docker', pattern: /\bdocker\b/i, category: 'skills', memoryContent: 'Uses Docker', label: 'tech' },
    { key: 'tech_kubernetes', pattern: /\bkubernetes\b|\bk8s\b/i, category: 'skills', memoryContent: 'Uses Kubernetes', label: 'tech' },

    // Style corrections → category: 'preferences'
    { key: 'style_shorter', pattern: /\b(?:shorter|more concise|too long|brevity|keep it brief)\b/i, category: 'preferences', memoryContent: 'Prefers shorter, concise responses', label: 'style' },
    { key: 'style_longer', pattern: /\b(?:more detail|longer|elaborate|go deeper|in depth)\b/i, category: 'preferences', memoryContent: 'Prefers detailed, longer responses', label: 'style' },
    { key: 'style_simpler', pattern: /\b(?:simpler|simplify|plain english|less technical|eli5)\b/i, category: 'preferences', memoryContent: 'Prefers simpler explanations', label: 'style' },
    { key: 'style_formal', pattern: /\b(?:more formal|formal tone|professional tone|formally)\b/i, category: 'preferences', memoryContent: 'Prefers formal tone', label: 'style' },
    { key: 'style_casual', pattern: /\b(?:more casual|casual tone|informal|relaxed tone|casually)\b/i, category: 'preferences', memoryContent: 'Prefers casual tone', label: 'style' },
];

const PROMOTION_THRESHOLD = 3;
const MAX_TRACKED_PATTERNS = 100;

// ──────────────── Storage Helpers ────────────────

async function getPatternCounts() {
    return new Promise((resolve) => {
        chrome.storage.local.get(CV_CONSTANTS.STORAGE_KEYS.PATTERN_COUNTS, (r) => {
            resolve(r[CV_CONSTANTS.STORAGE_KEYS.PATTERN_COUNTS] || {});
        });
    });
}

async function savePatternCounts(counts) {
    return new Promise((resolve) => {
        chrome.storage.local.set({ [CV_CONSTANTS.STORAGE_KEYS.PATTERN_COUNTS]: counts }, resolve);
    });
}

// ──────────────── Core Functions ────────────────

/**
 * Track patterns in a message and return any newly promoted memories.
 * @param {string} message - The user message to analyze
 * @param {string} [platform='unknown'] - The source platform (chatgpt, claude, gemini)
 * @param {string} [conversationUrl=''] - The conversation URL
 * @returns {Promise<Array>} - Array of memory objects for newly promoted patterns
 */
export async function trackPatterns(message, platform = 'unknown', conversationUrl = '') {
    if (!message || typeof message !== 'string') return [];

    const counts = await getPatternCounts();
    const now = new Date().toISOString();
    const newMemories = [];

    for (const def of TRACKABLE_PATTERNS) {
        if (def.pattern.test(message)) {
            // Initialize or increment
            if (!counts[def.key]) {
                counts[def.key] = { count: 0, lastSeen: now, promoted: false };
            }

            // Skip if already promoted to memory
            if (counts[def.key].promoted) continue;

            counts[def.key].count += 1;
            counts[def.key].lastSeen = now;

            // Check if threshold reached
            if (counts[def.key].count >= PROMOTION_THRESHOLD) {
                counts[def.key].promoted = true;
                newMemories.push({
                    id: generateUUID(),
                    content: def.memoryContent,
                    category: def.category,
                    tags: [def.label, def.category, 'auto-detected'],
                    source: {
                        platform: platform,
                        conversationUrl: conversationUrl,
                        timestamp: now,
                    },
                    confidence: 0.75,
                    verified: false,
                    archived: false,
                    extractionMethod: 'pattern',
                    createdAt: now,
                    updatedAt: now,
                });
                console.log(`[ContextVault] Pattern promoted: "${def.key}" (count: ${counts[def.key].count}) → Memory: "${def.memoryContent}"`);
            }
        }
    }

    // Prune if too many tracked patterns
    const keys = Object.keys(counts);
    if (keys.length > MAX_TRACKED_PATTERNS) {
        // Remove least recently seen, non-promoted patterns
        const sortedKeys = keys
            .filter(k => !counts[k].promoted)
            .sort((a, b) => new Date(counts[a].lastSeen) - new Date(counts[b].lastSeen));

        const removeCount = keys.length - MAX_TRACKED_PATTERNS;
        for (let i = 0; i < removeCount && i < sortedKeys.length; i++) {
            delete counts[sortedKeys[i]];
        }
    }

    await savePatternCounts(counts);
    return newMemories;
}

/**
 * Reset a specific pattern count (used after user rejects a promoted pattern).
 * @param {string} patternKey - The pattern key to reset
 */
export async function resetPatternCount(patternKey) {
    const counts = await getPatternCounts();
    if (counts[patternKey]) {
        counts[patternKey].count = 0;
        counts[patternKey].promoted = false;
    }
    await savePatternCounts(counts);
}

/**
 * Get current pattern counts for debugging/display.
 * @returns {Promise<Object>} - Current pattern counts
 */
export async function getPatternStats() {
    return getPatternCounts();
}

// ──────────────── Utilities ────────────────

function generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}
