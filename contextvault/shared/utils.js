/**
 * ContextVault — Shared Utilities
 */

const CV_UTILS = {
    /**
     * Generate a UUID v4
     */
    uuid() {
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            const v = c === 'x' ? r : (r & 0x3) | 0x8;
            return v.toString(16);
        });
    },

    /**
     * Levenshtein distance between two strings
     */
    levenshtein(a, b) {
        const matrix = [];
        for (let i = 0; i <= b.length; i++) matrix[i] = [i];
        for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

        for (let i = 1; i <= b.length; i++) {
            for (let j = 1; j <= a.length; j++) {
                if (b.charAt(i - 1) === a.charAt(j - 1)) {
                    matrix[i][j] = matrix[i - 1][j - 1];
                } else {
                    matrix[i][j] = Math.min(
                        matrix[i - 1][j - 1] + 1,
                        matrix[i][j - 1] + 1,
                        matrix[i - 1][j] + 1
                    );
                }
            }
        }
        return matrix[b.length][a.length];
    },

    /**
     * Similarity score (0.0 to 1.0) between two strings
     */
    similarity(a, b) {
        if (!a && !b) return 1;
        if (!a || !b) return 0;
        const aLower = a.toLowerCase().trim();
        const bLower = b.toLowerCase().trim();
        if (aLower === bLower) return 1;
        const maxLen = Math.max(aLower.length, bLower.length);
        if (maxLen === 0) return 1;
        return 1 - CV_UTILS.levenshtein(aLower, bLower) / maxLen;
    },

    /**
     * Debounce a function
     */
    debounce(fn, delay) {
        let timer;
        return function (...args) {
            clearTimeout(timer);
            timer = setTimeout(() => fn.apply(this, args), delay);
        };
    },

    /**
     * Format ISO timestamp to readable string
     */
    formatDate(isoString) {
        const date = new Date(isoString);
        const now = new Date();
        const diff = now - date;
        const mins = Math.floor(diff / 60000);
        const hours = Math.floor(diff / 3600000);
        const days = Math.floor(diff / 86400000);

        if (mins < 1) return 'Just now';
        if (mins < 60) return `${mins}m ago`;
        if (hours < 24) return `${hours}h ago`;
        if (days < 7) return `${days}d ago`;
        return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    },

    /**
     * Truncate text with ellipsis
     */
    truncate(str, maxLen = 80) {
        if (!str || str.length <= maxLen) return str;
        return str.substring(0, maxLen - 3) + '...';
    },

    /**
     * Strip markdown formatting from text
     */
    stripMarkdown(text) {
        return text
            .replace(/```[\s\S]*?```/g, '')   // Code blocks
            .replace(/`[^`]*`/g, '')          // Inline code
            .replace(/\*\*([^*]+)\*\*/g, '$1') // Bold
            .replace(/\*([^*]+)\*/g, '$1')     // Italic
            .replace(/#{1,6}\s/g, '')          // Headers
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // Links
            .replace(/[-*+]\s/g, '')           // List items
            .replace(/>\s/g, '')               // Blockquotes
            .trim();
    },

    /**
     * Escape HTML entities
     */
    escapeHtml(str) {
        const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
        return str.replace(/[&<>"']/g, (m) => map[m]);
    },

    /**
     * Check if text contains sensitive content
     */
    containsSensitiveContent(text) {
        if (!text) return false;
        return CV_CONSTANTS.SENSITIVE_PATTERNS.some((pattern) => pattern.test(text));
    },

    /**
     * Rough token count (1 token ≈ 4 chars for English)
     */
    estimateTokens(text) {
        if (!text) return 0;
        return Math.ceil(text.length / 4);
    },

    /**
     * Trim text to approximate token budget
     */
    trimToTokenBudget(text, maxTokens) {
        const maxChars = maxTokens * 4;
        if (text.length <= maxChars) return text;
        return text.substring(0, maxChars - 3) + '...';
    },

    /**
     * Get current ISO timestamp
     */
    now() {
        return new Date().toISOString();
    },
};

if (typeof globalThis !== 'undefined') {
    globalThis.CV_UTILS = CV_UTILS;
}
