/**
 * ContextVault — Export / Import Handler
 */

import { CV_CONSTANTS } from './imports.js';

/**
 * Export all data as a JSON object
 */
export function exportAsJSON(memories, profile, settings) {
    return {
        export_version: '1.0',
        app: CV_CONSTANTS.APP_NAME,
        exported_at: new Date().toISOString(),
        user_profile: profile,
        memories: memories,
        settings: settings,
        stats: {
            total_memories: memories.length,
            categories: countByField(memories, 'category'),
            platforms: countByField(memories, (m) => m.source?.platform),
        },
    };
}

/**
 * Export as a readable Markdown string
 */
export function exportAsMarkdown(memories, profile) {
    const lines = [];
    lines.push(`# 🧠 ContextVault Memory Export`);
    lines.push(`Exported on: ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`);
    lines.push(`Total memories: ${memories.length}`);
    lines.push('');

    // Profile summary
    if (profile) {
        lines.push('## 👤 Profile Summary');
        if (profile.name) lines.push(`- **Name:** ${profile.name}`);
        if (profile.profession) lines.push(`- **Profession:** ${profile.profession}`);
        if (profile.location) lines.push(`- **Location:** ${profile.location}`);
        if (profile.skills?.length) lines.push(`- **Skills:** ${profile.skills.join(', ')}`);
        lines.push('');
    }

    // Group by category
    const grouped = {};
    for (const mem of memories) {
        const cat = mem.category || 'uncategorized';
        if (!grouped[cat]) grouped[cat] = [];
        grouped[cat].push(mem);
    }

    const categoryMeta = CV_CONSTANTS.CATEGORY_META;
    for (const [cat, mems] of Object.entries(grouped)) {
        const meta = categoryMeta[cat] || { icon: '📌', label: cat };
        lines.push(`## ${meta.icon} ${meta.label}`);
        for (const m of mems) {
            const platform = CV_CONSTANTS.PLATFORM_META[m.source?.platform]?.label || m.source?.platform || 'Unknown';
            const date = new Date(m.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            lines.push(`- ${m.content} *(from ${platform}, ${date})*`);
        }
        lines.push('');
    }

    return lines.join('\n');
}

/**
 * Parse and validate an import JSON
 * @returns {{ valid: boolean, data?: object, error?: string, stats?: object }}
 */
export function parseImport(jsonString) {
    try {
        const data = typeof jsonString === 'string' ? JSON.parse(jsonString) : jsonString;

        if (!data.memories || !Array.isArray(data.memories)) {
            return { valid: false, error: 'Invalid format: missing "memories" array.' };
        }

        // Validate each memory has required fields
        const validMemories = data.memories.filter(
            (m) => m.id && m.content && m.category && m.createdAt
        );

        return {
            valid: true,
            data: {
                memories: validMemories,
                profile: data.user_profile || null,
                settings: data.settings || null,
            },
            stats: {
                total: data.memories.length,
                valid: validMemories.length,
                skipped: data.memories.length - validMemories.length,
            },
        };
    } catch (e) {
        return { valid: false, error: `JSON parse error: ${e.message}` };
    }
}

// ──── Internals ────

function countByField(arr, fieldOrFn) {
    const counts = {};
    for (const item of arr) {
        const key = typeof fieldOrFn === 'function' ? fieldOrFn(item) : item[fieldOrFn];
        counts[key || 'unknown'] = (counts[key || 'unknown'] || 0) + 1;
    }
    return counts;
}
