/**
 * ContextVault — Injection Composer
 * Builds a natural-language context briefing from memories for injection into AI tools.
 */

import { CV_CONSTANTS } from './imports.js';

/**
 * Compose a context briefing from user memories
 * @param {object[]} memories - Active memories
 * @param {object} profile - Aggregated profile
 * @param {object} options - { maxTokens, includedCategories }
 * @returns {string} Formatted context briefing
 */
export function composeBriefing(memories, profile, options = {}) {
    const maxTokens = options.maxTokens || 500;
    const includedCategories = options.includedCategories || Object.values(CV_CONSTANTS.CATEGORIES);

    const sections = [];

    // Identity section
    if (includedCategories.includes('identity')) {
        const identityParts = [];
        if (profile.name) identityParts.push(`My name is ${profile.name}.`);
        if (profile.profession) identityParts.push(`I'm a ${profile.profession}.`);
        if (profile.location) identityParts.push(`I'm based in ${profile.location}.`);
        if (profile.context.length > 0) {
            identityParts.push(profile.context.map((c) => `I ${c}`).join('. ') + '.');
        }
        if (identityParts.length > 0) {
            sections.push({ title: 'About Me', content: identityParts.join(' '), priority: 1 });
        }
    }

    // Skills section
    if (includedCategories.includes('skills') && profile.skills.length > 0) {
        sections.push({
            title: 'Skills & Tech',
            content: `I work with: ${profile.skills.join(', ')}.`,
            priority: 2,
        });
    }

    // Projects section
    if (includedCategories.includes('projects') && profile.currentProjects.length > 0) {
        const projectText = profile.currentProjects.map((p) => `- ${p}`).join('\n');
        sections.push({
            title: 'Current Projects',
            content: projectText,
            priority: 3,
        });
    }

    // Preferences section
    if (includedCategories.includes('preferences') && profile.preferences.length > 0) {
        sections.push({
            title: 'Preferences',
            content: profile.preferences.map((p) => `- ${p}`).join('\n'),
            priority: 4,
        });
    }

    // Goals section
    if (includedCategories.includes('goals') && profile.goals.length > 0) {
        sections.push({
            title: 'Goals',
            content: profile.goals.map((g) => `- ${g}`).join('\n'),
            priority: 5,
        });
    }

    // Communication style
    if (includedCategories.includes('style')) {
        const styleParts = [];
        if (profile.style.tone) styleParts.push(`Use a ${profile.style.tone} tone.`);
        if (profile.style.responseStyle) styleParts.push(`Keep responses ${profile.style.responseStyle}.`);
        if (profile.style.format) styleParts.push(`Format output as ${profile.style.format}.`);
        if (styleParts.length > 0) {
            sections.push({ title: 'Communication Style', content: styleParts.join(' '), priority: 6 });
        }
    }

    // Build the full briefing
    if (sections.length === 0) {
        return '';
    }

    sections.sort((a, b) => a.priority - b.priority);

    let briefing = `[ContextVault — About Me]\nHere's some context about me to help personalize your responses:\n\n`;

    for (const section of sections) {
        briefing += `**${section.title}:** ${section.content}\n\n`;
    }

    // Trim to token budget (rough: 1 token ≈ 4 chars)
    const maxChars = maxTokens * 4;
    if (briefing.length > maxChars) {
        briefing = briefing.substring(0, maxChars - 20) + '\n\n[...trimmed]';
    }

    return briefing.trim();
}
