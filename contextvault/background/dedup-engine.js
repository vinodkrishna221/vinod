/**
 * ContextVault — Deduplication Engine
 * Prevents storing duplicate or near-duplicate memories.
 */

/**
 * Check if a new memory is a duplicate of existing ones
 * @param {object} newMemory - The candidate memory
 * @param {object[]} existingMemories - Array of existing stored memories
 * @param {number} threshold - Similarity threshold (0-1), default 0.75
 * @returns {{ isDuplicate: boolean, existingId?: string, similarity?: number }}
 */
export function checkDuplicate(newMemory, existingMemories, threshold = 0.75) {
    const newContent = newMemory.content.toLowerCase().trim();

    for (const existing of existingMemories) {
        if (existing.archived) continue;

        const existingContent = existing.content.toLowerCase().trim();

        // Exact match
        if (newContent === existingContent) {
            return { isDuplicate: true, existingId: existing.id, similarity: 1.0 };
        }

        // Check same category first for efficiency
        if (newMemory.category === existing.category) {
            const sim = similarity(newContent, existingContent);
            if (sim >= threshold) {
                return { isDuplicate: true, existingId: existing.id, similarity: sim };
            }
        }

        // Cross-category similarity (higher threshold)
        const crossSim = similarity(newContent, existingContent);
        if (crossSim >= 0.9) {
            return { isDuplicate: true, existingId: existing.id, similarity: crossSim };
        }
    }

    return { isDuplicate: false };
}

/**
 * Deduplicate a batch of newly extracted memories
 * @param {object[]} newMemories - Newly extracted memories
 * @param {object[]} existingMemories - Already stored memories
 * @returns {object[]} Filtered array with duplicates removed
 */
export function deduplicateBatch(newMemories, existingMemories) {
    const unique = [];
    const combinedExisting = [...existingMemories];

    for (const mem of newMemories) {
        const result = checkDuplicate(mem, combinedExisting);
        if (!result.isDuplicate) {
            unique.push(mem);
            combinedExisting.push(mem); // Prevent intra-batch duplicates
        }
    }

    return unique;
}

// ──── Internals ────

function levenshtein(a, b) {
    const matrix = [];
    for (let i = 0; i <= b.length; i++) matrix[i] = [i];
    for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

    for (let i = 1; i <= b.length; i++) {
        for (let j = 1; j <= a.length; j++) {
            if (b.charAt(i - 1) === a.charAt(j - 1)) {
                matrix[i][j] = matrix[i - 1][j - 1];
            } else {
                matrix[i][j] = Math.min(matrix[i - 1][j - 1] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j] + 1);
            }
        }
    }
    return matrix[b.length][a.length];
}

function similarity(a, b) {
    if (!a && !b) return 1;
    if (!a || !b) return 0;
    if (a === b) return 1;
    const maxLen = Math.max(a.length, b.length);
    if (maxLen === 0) return 1;
    return 1 - levenshtein(a, b) / maxLen;
}
