/**
 * ContextVault — Service Worker (Background Script)
 * Central message router and orchestrator.
 */

import { CV_CONSTANTS } from './imports.js';
import { extractMemories, hasSensitiveContent, isBlocklisted } from './extraction-engine.js';
import { deduplicateBatch } from './dedup-engine.js';
import { aggregateProfile } from './profile-aggregator.js';
import { composeBriefing } from './injection-composer.js';
import { exportAsJSON, exportAsMarkdown, parseImport } from './export-import.js';

// ──────────────── IndexedDB helpers (inline for service worker) ────────────────

let _db = null;

async function openDB() {
    if (_db) return _db;
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(CV_CONSTANTS.DB_NAME, CV_CONSTANTS.DB_VERSION);
        request.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains('memories')) {
                const store = db.createObjectStore('memories', { keyPath: 'id' });
                store.createIndex('by_category', 'category', { unique: false });
                store.createIndex('by_platform', 'source.platform', { unique: false });
                store.createIndex('by_created', 'createdAt', { unique: false });
            }
        };
        request.onsuccess = (e) => { _db = e.target.result; resolve(_db); };
        request.onerror = (e) => reject(e.target.error);
    });
}

async function dbGetAll() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('memories', 'readonly');
        const req = tx.objectStore('memories').getAll();
        req.onsuccess = () => resolve((req.result || []).filter(m => !m.archived).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
        req.onerror = (e) => reject(e.target.error);
    });
}

async function dbPut(memory) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('memories', 'readwrite');
        const req = tx.objectStore('memories').put(memory);
        req.onsuccess = () => resolve(memory);
        req.onerror = (e) => reject(e.target.error);
    });
}

async function dbDelete(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('memories', 'readwrite');
        const req = tx.objectStore('memories').delete(id);
        req.onsuccess = () => resolve(true);
        req.onerror = (e) => reject(e.target.error);
    });
}

async function dbClear() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('memories', 'readwrite');
        const req = tx.objectStore('memories').clear();
        req.onsuccess = () => resolve(true);
        req.onerror = (e) => reject(e.target.error);
    });
}

// ──────────────── Settings helpers ────────────────

async function getSettings() {
    return new Promise((resolve) => {
        chrome.storage.local.get(CV_CONSTANTS.STORAGE_KEYS.SETTINGS, (r) => {
            resolve(r[CV_CONSTANTS.STORAGE_KEYS.SETTINGS] || { ...CV_CONSTANTS.DEFAULT_SETTINGS });
        });
    });
}

async function saveSettings(settings) {
    return new Promise((resolve) => {
        chrome.storage.local.set({ [CV_CONSTANTS.STORAGE_KEYS.SETTINGS]: settings }, () => resolve(settings));
    });
}

async function getProfile() {
    return new Promise((resolve) => {
        chrome.storage.local.get(CV_CONSTANTS.STORAGE_KEYS.USER_PROFILE, (r) => {
            resolve(r[CV_CONSTANTS.STORAGE_KEYS.USER_PROFILE] || null);
        });
    });
}

async function saveProfile(profile) {
    return new Promise((resolve) => {
        chrome.storage.local.set({ [CV_CONSTANTS.STORAGE_KEYS.USER_PROFILE]: profile }, () => resolve(profile));
    });
}

async function getAISettings() {
    return new Promise((resolve) => {
        chrome.storage.local.get(CV_CONSTANTS.STORAGE_KEYS.AI_SETTINGS, (r) => {
            resolve(r[CV_CONSTANTS.STORAGE_KEYS.AI_SETTINGS] || { ...CV_CONSTANTS.DEFAULT_AI_SETTINGS });
        });
    });
}

async function getApiKey() {
    return new Promise((resolve) => {
        chrome.storage.local.get(CV_CONSTANTS.STORAGE_KEYS.GEMINI_API_KEY, (r) => {
            resolve(r[CV_CONSTANTS.STORAGE_KEYS.GEMINI_API_KEY] || '');
        });
    });
}

async function getPendingMemories() {
    return new Promise((resolve) => {
        chrome.storage.local.get(CV_CONSTANTS.STORAGE_KEYS.PENDING_MEMORIES, (r) => {
            resolve(r[CV_CONSTANTS.STORAGE_KEYS.PENDING_MEMORIES] || []);
        });
    });
}

async function savePendingMemories(pending) {
    return new Promise((resolve) => {
        chrome.storage.local.set({ [CV_CONSTANTS.STORAGE_KEYS.PENDING_MEMORIES]: pending }, resolve);
    });
}

// ──────────────── Message Router ────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    handleMessage(message, sender).then(sendResponse).catch((err) => {
        console.error('[ContextVault] Error:', err);
        sendResponse({ error: err.message });
    });
    return true; // keep the channel open for async response
});

async function handleMessage(msg, sender) {
    const { type, data } = msg;
    const M = CV_CONSTANTS.MSG;

    switch (type) {
        // ──── Content Script → SW ────
        case M.NEW_MESSAGES: {
            console.log('[ContextVault] SW: Received NEW_MESSAGES from', data.platform, '- messages:', data.userMessages?.length);
            const settings = await getSettings();
            if (!settings.observation.enabled) {
                console.log('[ContextVault] SW: Observation disabled, skipping');
                return { skipped: true };
            }

            const platform = data.platform;
            if (!settings.observation.platformToggles[platform]) {
                console.log('[ContextVault] SW: Platform', platform, 'disabled, skipping');
                return { skipped: true };
            }

            // Filter out sensitive content if enabled
            let userMessages = data.userMessages || [];
            if (settings.privacy.sensitiveContentFilter) {
                userMessages = userMessages.filter((m) => !hasSensitiveContent(m));
            }
            // Filter blocklisted topics
            if (settings.privacy.topicBlocklist?.length > 0) {
                userMessages = userMessages.filter((m) => !isBlocklisted(m, settings.privacy.topicBlocklist));
            }

            if (userMessages.length === 0) {
                console.log('[ContextVault] SW: No messages after filtering');
                return { extracted: 0 };
            }

            console.log('[ContextVault] SW: Running hybrid extraction on', userMessages.length, 'messages');
            userMessages.forEach((m, i) => console.log(`  [${i}]`, m.substring(0, 80)));

            // Read AI settings for the hybrid pipeline
            const aiSettings = await getAISettings();
            const apiKey = await getApiKey();
            const existing = await dbGetAll();

            // Extract (now async — hybrid pipeline)
            const extracted = await extractMemories(userMessages, platform, data.conversationUrl, {
                apiKey: apiKey,
                aiEnabled: aiSettings.enabled,
                autoStoreThreshold: aiSettings.autoStoreThreshold,
                existingMemories: existing,
            });
            console.log('[ContextVault] SW: Extracted', extracted.length, 'facts');

            if (extracted.length === 0) {
                console.log('[ContextVault] SW: No facts matched extraction patterns.');
                return { extracted: 0 };
            }

            // Deduplicate
            const unique = deduplicateBatch(extracted, existing);
            console.log('[ContextVault] SW: After dedup:', unique.length, 'unique out of', extracted.length);

            // Route by confidence
            const autoStoreThreshold = aiSettings.autoStoreThreshold || 0.8;
            const toAutoStore = [];
            const toPending = [];

            for (const mem of unique) {
                if (mem.confidence >= autoStoreThreshold) {
                    toAutoStore.push(mem);
                } else if (mem.confidence >= 0.5 && aiSettings.showConfirmation) {
                    toPending.push(mem);
                } else if (mem.confidence >= 0.5) {
                    // showConfirmation is off, auto-store anyway
                    toAutoStore.push(mem);
                }
                // confidence < 0.5 → skip entirely
            }

            // Store high-confidence memories directly
            for (const mem of toAutoStore) {
                await dbPut(mem);
            }

            // Queue medium-confidence for user confirmation
            if (toPending.length > 0) {
                const pendingList = await getPendingMemories();
                pendingList.push(...toPending);
                await savePendingMemories(pendingList);
                console.log('[ContextVault] SW: Queued', toPending.length, 'memories for user confirmation');
            }

            // Re-aggregate profile
            const allMemories = await dbGetAll();
            const profile = aggregateProfile(allMemories);
            await saveProfile(profile);

            // Update badge
            updateBadge(allMemories.length);
            console.log('[ContextVault] SW: Stored', toAutoStore.length, 'new memories (' + toPending.length + ' pending). Total:', allMemories.length);

            return { extracted: toAutoStore.length, pending: toPending.length, total: allMemories.length };
        }

        case M.ADAPTER_READY:
            return { ok: true };

        // ──── Popup → SW ────
        case M.GET_MEMORIES: {
            const memories = await dbGetAll();
            return { memories };
        }

        case M.ADD_MEMORY: {
            const now = new Date().toISOString();
            const memory = {
                id: crypto.randomUUID ? crypto.randomUUID() : generateUUID(),
                content: data.content,
                category: data.category || 'context',
                tags: data.tags || [data.category || 'context'],
                source: { platform: 'manual', timestamp: now },
                confidence: 1.0,
                verified: true,
                archived: false,
                createdAt: now,
                updatedAt: now,
            };
            await dbPut(memory);
            // Re-aggregate
            const allMems = await dbGetAll();
            await saveProfile(aggregateProfile(allMems));
            updateBadge(allMems.length);
            return { memory };
        }

        case M.UPDATE_MEMORY: {
            const existing = await dbGetAll();
            const target = existing.find((m) => m.id === data.id);
            if (!target) return { error: 'Memory not found' };
            const updated = { ...target, ...data.updates, updatedAt: new Date().toISOString() };
            await dbPut(updated);
            const all = await dbGetAll();
            await saveProfile(aggregateProfile(all));
            return { memory: updated };
        }

        case M.DELETE_MEMORY: {
            await dbDelete(data.id);
            const all = await dbGetAll();
            await saveProfile(aggregateProfile(all));
            updateBadge(all.length);
            return { deleted: true };
        }

        case M.SEARCH_MEMORIES: {
            const allMemories = await dbGetAll();
            const q = (data.query || '').toLowerCase().trim();
            const results = allMemories.filter(
                (m) => m.content.toLowerCase().includes(q) || m.tags.some((t) => t.toLowerCase().includes(q))
            );
            return { memories: results };
        }

        case M.GET_PROFILE: {
            let profile = await getProfile();
            if (!profile) {
                const memories = await dbGetAll();
                profile = aggregateProfile(memories);
                await saveProfile(profile);
            }
            return { profile };
        }

        case M.SAVE_PROFILE: {
            await saveProfile(data.profile);
            return { saved: true };
        }

        case M.GET_SETTINGS: {
            const settings = await getSettings();
            return { settings };
        }

        case M.SAVE_SETTINGS: {
            await saveSettings(data.settings);
            return { saved: true };
        }

        case M.EXPORT_DATA: {
            const memories = await dbGetAll();
            const profile = await getProfile();
            const settings = await getSettings();

            if (data.format === 'markdown') {
                return { content: exportAsMarkdown(memories, profile), format: 'markdown' };
            }
            return { content: exportAsJSON(memories, profile, settings), format: 'json' };
        }

        case M.IMPORT_DATA: {
            const parsed = parseImport(data.jsonData);
            if (!parsed.valid) return { error: parsed.error };

            const existingMems = await dbGetAll();
            const unique = deduplicateBatch(parsed.data.memories, existingMems);
            for (const mem of unique) {
                await dbPut(mem);
            }
            const all = await dbGetAll();
            await saveProfile(aggregateProfile(all));
            updateBadge(all.length);
            return { imported: unique.length, skipped: parsed.stats.total - unique.length };
        }

        case M.INJECT_CONTEXT: {
            const memories = await dbGetAll();
            const profile = await getProfile() || aggregateProfile(memories);
            const settings = await getSettings();
            const briefing = composeBriefing(memories, profile, {
                maxTokens: settings.injection.maxTokens,
                includedCategories: settings.injection.includedCategories,
            });

            if (data.tabId) {
                chrome.tabs.sendMessage(data.tabId, { type: M.INJECT, payload: briefing });
            }
            return { briefing };
        }

        case M.GET_STATS: {
            const memories = await dbGetAll();
            const profile = await getProfile();
            return {
                totalMemories: memories.length,
                profile: profile,
                byCategory: countBy(memories, 'category'),
                byPlatform: countBy(memories, (m) => m.source?.platform),
            };
        }

        case M.CLEAR_ALL_DATA: {
            await dbClear();
            await new Promise((r) => chrome.storage.local.clear(r));
            updateBadge(0);
            return { cleared: true };
        }

        default:
            return { error: `Unknown message type: ${type}` };

        // ──── Memory Confirmation ────
        case M.CONFIRM_MEMORY: {
            const pending = await getPendingMemories();
            const memToConfirm = pending.find(m => m.id === data.id);
            if (!memToConfirm) return { error: 'Pending memory not found' };

            // Store the confirmed memory
            memToConfirm.verified = true;
            await dbPut(memToConfirm);

            // Remove from pending
            const remaining = pending.filter(m => m.id !== data.id);
            await savePendingMemories(remaining);

            // Re-aggregate
            const allMems = await dbGetAll();
            await saveProfile(aggregateProfile(allMems));
            updateBadge(allMems.length);

            return { confirmed: true, remaining: remaining.length };
        }

        case M.REJECT_MEMORY: {
            const pending = await getPendingMemories();
            const remaining = pending.filter(m => m.id !== data.id);
            await savePendingMemories(remaining);
            return { rejected: true, remaining: remaining.length };
        }

        case M.GET_PENDING_MEMORIES: {
            const pending = await getPendingMemories();
            return { pending };
        }
    }
}

// ──────────────── Utilities ────────────────

function updateBadge(count) {
    const text = count > 0 ? String(count) : '';
    chrome.action.setBadgeText({ text });
    chrome.action.setBadgeBackgroundColor({ color: '#6C63FF' });
}

function countBy(arr, fieldOrFn) {
    const result = {};
    for (const item of arr) {
        const key = typeof fieldOrFn === 'function' ? fieldOrFn(item) : item[fieldOrFn];
        result[key || 'unknown'] = (result[key || 'unknown'] || 0) + 1;
    }
    return result;
}

function generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
}

// ──────────────── Install / Startup ────────────────

chrome.runtime.onInstalled.addListener(async (details) => {
    if (details.reason === 'install') {
        // First install — set default settings
        await saveSettings({ ...CV_CONSTANTS.DEFAULT_SETTINGS });
        // Open onboarding
        chrome.tabs.create({ url: chrome.runtime.getURL('onboarding/onboarding.html') });
    }
    updateBadge(0);
});

console.log('[ContextVault] Service worker loaded.');
