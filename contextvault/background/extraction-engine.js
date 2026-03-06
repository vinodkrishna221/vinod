/**
 * ContextVault — Memory Extraction Engine (v3 — precise)
 * Rule-based extraction of user facts from conversation messages.
 * 
 * Fixed: Name regex no longer catches "I am going", "I'm building", etc.
 * Fixed: Lazy quantifiers now capture meaningful phrases.
 */

import { CV_CONSTANTS } from './imports.js';
import { scoreMessage } from './heuristic-scorer.js';
import { trackPatterns } from './pattern-tracker.js';
import { classifyMemories } from './llm-classifier.js';

/**
 * Common words that follow "I am/I'm" but are NOT names/professions.
 * Used to prevent false matches like "I am going" → name: "going"
 */
const NOT_NAME_WORDS = new Set([
    'going', 'trying', 'working', 'looking', 'thinking', 'starting',
    'using', 'building', 'making', 'doing', 'having', 'running',
    'learning', 'studying', 'creating', 'writing', 'reading',
    'getting', 'coming', 'taking', 'planning', 'hoping',
    'sure', 'not', 'also', 'just', 'really', 'very', 'so',
    'here', 'there', 'now', 'currently', 'basically', 'actually',
    'happy', 'excited', 'interested', 'sorry', 'glad', 'able',
    'new', 'good', 'bad', 'fine', 'great', 'okay', 'done',
    'the', 'this', 'that', 'committed', 'announced', 'awarded',
]);

const EXTRACTION_RULES = [
    {
        category: 'identity',
        patterns: [
            // Name: "My name is X" / "Call me X" — trigger is case-insensitive, capture stops before connectors
            {
                regex: /(?:my name is|i'm called|call me|they call me|you can call me)\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)(?=\s+(?:and|but|or|from|who)\b|[,.]|\s*$)/i,
                label: 'name',
            },
            // Profession: Must include a profession keyword (supports hyphens like "full-stack")
            {
                regex: /(?:i am|i'm)\s+(?:a|an)\s+([\w\s-]{3,40}?(?:developer|engineer|designer|writer|student|researcher|manager|analyst|founder|freelancer|consultant|architect|scientist|teacher|professor|doctor|lawyer|artist|musician|photographer|marketer|creator|coder|programmer|maker|builder|intern|lead|director|entrepreneur))/i,
                label: 'profession',
            },
            {
                regex: /(?:i work as|i'm working as|my job is|my role is|my title is|my position is)\s+(?:a|an)?\s*(.{3,60}?)(?:\.|,|and|$)/i,
                label: 'profession',
            },
            { regex: /(?:i'm|i am)\s+(\d+)\s*(?:years? old|yo\b|yrs)/i, label: 'age' },
            { regex: /(?:i live in|i'm from|i come from|i(?:'m| am) based in|i(?:'m| am) located in)\s+(.{3,50}?)(?:\.|,|$)/i, label: 'location' },
            // Standalone "from [Place]" at end of sentence — catches "developer from India"
            { regex: /from\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)\s*$/i, label: 'location' },
        ],
    },
    {
        category: 'skills',
        patterns: [
            {
                regex: /(?:i (?:use|know|work with|code (?:in|with)|write (?:in|with)|develop (?:in|with)|program (?:in|with)))\s+(.{3,80}?)(?:\.|,\s*(?:and|but)|$)/i,
                label: 'skill',
            },
            {
                regex: /(?:i'm (?:experienced|proficient|skilled|good) (?:in|at|with))\s+(.{3,80}?)(?:\.|$)/i,
                label: 'skill',
            },
            {
                regex: /(?:i'm familiar with|i have experience (?:with|in)|i've (?:used|worked with))\s+(.{3,80}?)(?:\.|$)/i,
                label: 'skill',
            },
            {
                regex: /(?:my (?:tech )?stack (?:is|includes)|my (?:primary|main|favorite) (?:language|framework|tool) is)\s+(.{3,80}?)(?:\.|$)/i,
                label: 'skill',
            },
        ],
    },
    {
        category: 'projects',
        patterns: [
            {
                regex: /(?:i'm building|i'm working on|i'm developing|i'm creating|i built|i made|i created)\s+(?:a |an |the )?(.{4,100}?)(?:\.|,\s|$)/i,
                label: 'project',
            },
            {
                regex: /(?:currently (?:building|developing|working on|making))\s+(?:a |an |the )?(.{4,100}?)(?:\.|,\s|$)/i,
                label: 'project',
            },
            {
                regex: /(?:my (?:project|app|website|tool|product|startup|side project) (?:is|called))\s+(.{3,80}?)(?:\.|,|$)/i,
                label: 'project',
            },
        ],
    },
    {
        category: 'preferences',
        patterns: [
            {
                regex: /(?:i (?:prefer|always use|usually use|tend to use|favor))\s+(.{3,80}?)(?:\s+(?:over|instead|rather)\b.+)?(?:\.|$)/i,
                label: 'preference',
            },
            {
                regex: /(?:don'?t (?:use|include|add|give me)\s+)(.{3,80}?)(?:\.|$)/i,
                label: 'dislike',
            },
            {
                regex: /(?:i hate|i dislike|i avoid|i don't like)\s+(.{3,80}?)(?:\.|$)/i,
                label: 'dislike',
            },
        ],
    },
    {
        category: 'goals',
        patterns: [
            {
                regex: /(?:i'm trying to|i want to (?:learn|build|master|understand|achieve)|my goal is(?: to)?|i plan to|i'm aiming to)\s+(.{4,100}?)(?:\.|$)/i,
                label: 'goal',
            },
            {
                regex: /(?:i'm learning|i'm studying|i want to get (?:better|good) at|i'm interested in)\s+(.{3,80}?)(?:\.|$)/i,
                label: 'goal',
            },
        ],
    },
    {
        category: 'context',
        patterns: [
            {
                regex: /(?:i work (?:at|for)|i'm employed (?:at|by)|my company is|i joined)\s+(.{2,60}?)(?:\.|,|$)/i,
                label: 'workplace',
            },
            {
                regex: /(?:i (?:study|go to|attend)|i'm a student at|my (?:school|university|college) is)\s+(.{3,60}?)(?:\.|,|$)/i,
                label: 'school',
            },
            {
                regex: /(?:my team uses|our team uses|our stack is|we use)\s+(.{3,60}?)(?:\.|,|$)/i,
                label: 'organization',
            },
        ],
    },
    {
        category: 'style',
        patterns: [
            {
                regex: /(?:keep (?:it|responses?|answers?)|respond|be)\s+(brief(?:ly)?|concise|detailed|short|simple|verbose|to the point)/i,
                label: 'response_style',
            },
            {
                regex: /(?:use|respond in|write in)\s+(?:a\s+)?(casual|formal|professional|friendly|technical|simple|plain)\s+(?:tone|style|language)/i,
                label: 'tone',
            },
            {
                regex: /(?:respond|write|format)\s+(?:in|using|with)\s+(markdown|plain text|code|bullet points?|numbered lists?|step.by.step)/i,
                label: 'format',
            },
        ],
    },
];

/**
 * Extract memories from an array of user messages
 */
/**
 * Extract memories using REGEX ONLY (the original extraction method).
 * Now used internally by the hybrid pipeline and as fallback.
 */
export function extractMemoriesRegex(userMessages, platform, conversationUrl) {
    const extracted = [];
    const timestamp = new Date().toISOString();

    for (const message of userMessages) {
        const cleanText = stripMarkdownForExtraction(message);

        // Skip very short messages
        if (cleanText.length < 15) continue;

        for (const rule of EXTRACTION_RULES) {
            for (const pattern of rule.patterns) {
                // Handle noIFlag patterns (name detection needs case-sensitive matching)
                const regex = pattern.noIFlag
                    ? new RegExp(pattern.regex.source)
                    : pattern.regex;

                const match = cleanText.match(regex);
                if (match) {
                    const factContent = pattern.static || (match[1] ? match[1].trim() : null);

                    if (!factContent) continue;
                    if (factContent.length < 3 || factContent.length > 300) continue;

                    // Filter out non-name words captured by broad patterns
                    if (pattern.label === 'name') {
                        const firstWord = factContent.split(/\s+/)[0].toLowerCase();
                        if (NOT_NAME_WORDS.has(firstWord)) continue;
                        // Names should have at least one capital letter (not just lowercase)
                        if (!/[A-Z]/.test(factContent)) continue;
                    }

                    extracted.push({
                        id: generateUUID(),
                        content: factContent,
                        category: rule.category,
                        tags: [pattern.label, rule.category],
                        source: {
                            platform: platform,
                            conversationUrl: conversationUrl || '',
                            timestamp: timestamp,
                        },
                        confidence: calculateConfidence(match, cleanText),
                        verified: false,
                        archived: false,
                        extractionMethod: 'rule',
                        createdAt: timestamp,
                        updatedAt: timestamp,
                    });
                }
            }
        }
    }

    console.log(`[ContextVault] Regex extraction: ${userMessages.length} messages → ${extracted.length} facts`);
    if (extracted.length > 0) {
        extracted.forEach((e) => console.log(`  → [${e.category}/${e.tags[0]}] "${e.content}"`));
    }
    return extracted;
}

/**
 * HYBRID extraction pipeline (main entry point).
 * Pass 1: Heuristic scorer filters messages to candidates.
 * Pass 2 (optional): LLM classification via options.
 * Pattern tracker runs on ALL messages regardless of score.
 *
 * @param {string[]} userMessages - Array of user message strings
 * @param {string} platform - Platform ID (chatgpt, claude, gemini)
 * @param {string} conversationUrl - URL of the conversation
 * @param {Object} [options={}] - Optional settings for AI extraction
 * @param {string} [options.apiKey] - Gemini API key
 * @param {boolean} [options.aiEnabled] - Whether AI extraction is enabled
 * @param {number} [options.autoStoreThreshold] - Confidence threshold for auto-store
 * @param {Array} [options.existingMemories] - Existing memories for dedup context
 * @returns {Promise<Array>} - Combined array of memory objects
 */
export async function extractMemories(userMessages, platform, conversationUrl, options = {}) {
    const allExtracted = [];

    // ── PASS 1: Heuristic scoring ──
    const allCandidateSentences = [];

    for (const message of userMessages) {
        const result = scoreMessage(message);

        if (result.candidateSentences.length > 0) {
            console.log(`[ContextVault] Heuristic: Message scored ${result.score}, ${result.candidateSentences.length} candidate(s)`);
            allCandidateSentences.push(...result.candidateSentences.map(s => s.text));
        } else {
            console.log(`[ContextVault] Heuristic: Message scored ${result.score} — SKIPPED`);
        }
    }

    // ── PASS 2: LLM Classification OR Regex Fallback ──
    if (options.apiKey && options.aiEnabled && allCandidateSentences.length > 0) {
        // LLM path — send candidates to Gemini Flash
        try {
            console.log(`[ContextVault] LLM extraction: sending ${allCandidateSentences.length} candidates to Gemini Flash`);
            const llmResult = await classifyMemories(
                allCandidateSentences,
                options.existingMemories || [],
                options.apiKey,
                platform,
                conversationUrl
            );
            if (llmResult.memories && llmResult.memories.length > 0) {
                allExtracted.push(...llmResult.memories);
                console.log(`[ContextVault] LLM classified: ${llmResult.memories.length} memories, ${llmResult.skipped?.length || 0} skipped`);
            }
        } catch (err) {
            console.error('[ContextVault] LLM classification failed, falling back to regex:', err.message);
            const regexResults = extractMemoriesRegex(allCandidateSentences, platform, conversationUrl);
            allExtracted.push(...regexResults);
        }
    } else if (allCandidateSentences.length > 0) {
        // Regex fallback on candidates only
        const regexResults = extractMemoriesRegex(allCandidateSentences, platform, conversationUrl);
        allExtracted.push(...regexResults);
    }

    // ── Pattern Tracking (runs on ALL messages) ──
    for (const message of userMessages) {
        try {
            const patternMemories = await trackPatterns(message, platform, conversationUrl);
            if (patternMemories.length > 0) {
                console.log(`[ContextVault] Pattern tracker promoted ${patternMemories.length} memory(ies)`);
                allExtracted.push(...patternMemories);
            }
        } catch (err) {
            console.warn('[ContextVault] Pattern tracking error:', err.message);
        }
    }

    console.log(`[ContextVault] Hybrid extraction: ${userMessages.length} messages → ${allCandidateSentences.length} candidates → ${allExtracted.length} facts`);
    return allExtracted;
}

/**
 * Check if content contains sensitive data
 */
export function hasSensitiveContent(text) {
    return CV_CONSTANTS.SENSITIVE_PATTERNS.some((p) => p.test(text));
}

/**
 * Check if content matches a topic in the blocklist
 */
export function isBlocklisted(text, blocklist) {
    if (!blocklist || blocklist.length === 0) return false;
    const lower = text.toLowerCase();
    return blocklist.some((topic) => lower.includes(topic.toLowerCase()));
}

// ──── Internals ────

function stripMarkdownForExtraction(text) {
    return text
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`[^`]*`/g, ' ')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/#{1,6}\s/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/\n/g, '. ')
        .replace(/\s+/g, ' ')
        .trim();
}

function calculateConfidence(match, fullText) {
    let confidence = 0.65;
    if (fullText.indexOf(match[0]) < 50) confidence += 0.1;
    if (match[1] && match[1].length > 15) confidence += 0.05;
    if (/^(I|My)\b/i.test(match[0])) confidence += 0.15;
    return Math.min(confidence, 1.0);
}

function generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}
