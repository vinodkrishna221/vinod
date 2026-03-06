/**
 * ContextVault — Profile Aggregator
 * Builds a summary user profile from all stored memories.
 */

import { CV_CONSTANTS } from './imports.js';

/**
 * Generate an aggregated user profile from memories
 * @param {object[]} memories - All active (non-archived) memories
 * @returns {object} Aggregated profile object
 */
export function aggregateProfile(memories) {
    const profile = {
        name: null,
        profession: null,
        location: null,
        skills: [],
        currentProjects: [],
        preferences: [],
        goals: [],
        context: [],
        style: {
            tone: null,
            responseStyle: null,
            format: null,
        },
        stats: {
            totalMemories: memories.length,
            byCategory: {},
            byPlatform: {},
            oldestMemory: null,
            newestMemory: null,
        },
        lastUpdated: new Date().toISOString(),
    };

    // Sort by confidence (highest first), then by date (newest first)
    const sorted = [...memories].sort((a, b) => {
        if (b.confidence !== a.confidence) return b.confidence - a.confidence;
        return new Date(b.createdAt) - new Date(a.createdAt);
    });

    for (const mem of sorted) {
        const cat = mem.category;
        const content = mem.content;

        // Count categories
        profile.stats.byCategory[cat] = (profile.stats.byCategory[cat] || 0) + 1;

        // Count platforms
        const plat = mem.source?.platform || 'unknown';
        profile.stats.byPlatform[plat] = (profile.stats.byPlatform[plat] || 0) + 1;

        // Track date range
        if (!profile.stats.oldestMemory || new Date(mem.createdAt) < new Date(profile.stats.oldestMemory)) {
            profile.stats.oldestMemory = mem.createdAt;
        }
        if (!profile.stats.newestMemory || new Date(mem.createdAt) > new Date(profile.stats.newestMemory)) {
            profile.stats.newestMemory = mem.createdAt;
        }

        // Aggregate by category
        switch (cat) {
            case CV_CONSTANTS.CATEGORIES.IDENTITY:
                if (mem.tags.includes('name') && !profile.name) profile.name = content;
                if (mem.tags.includes('profession') && !profile.profession) profile.profession = content;
                if (mem.tags.includes('location') && !profile.location) profile.location = content;
                break;

            case CV_CONSTANTS.CATEGORIES.SKILLS:
                if (!profile.skills.includes(content)) profile.skills.push(content);
                break;

            case CV_CONSTANTS.CATEGORIES.PROJECTS:
                if (!profile.currentProjects.includes(content)) profile.currentProjects.push(content);
                break;

            case CV_CONSTANTS.CATEGORIES.PREFERENCES:
                if (!profile.preferences.includes(content)) profile.preferences.push(content);
                break;

            case CV_CONSTANTS.CATEGORIES.GOALS:
                if (!profile.goals.includes(content)) profile.goals.push(content);
                break;

            case CV_CONSTANTS.CATEGORIES.CONTEXT:
                if (!profile.context.includes(content)) profile.context.push(content);
                break;

            case CV_CONSTANTS.CATEGORIES.STYLE:
                if (mem.tags.includes('tone') && !profile.style.tone) profile.style.tone = content;
                if (mem.tags.includes('response_style') && !profile.style.responseStyle) profile.style.responseStyle = content;
                if (mem.tags.includes('format') && !profile.style.format) profile.style.format = content;
                break;
        }
    }

    return profile;
}
