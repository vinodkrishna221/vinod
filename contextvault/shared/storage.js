/**
 * ContextVault — Storage Abstraction Layer
 * Hybrid: IndexedDB for memories, chrome.storage.local for settings/profile
 */

const CV_STORAGE = {
    _db: null,

    // ──────────────── IndexedDB ────────────────

    /**
     * Open (or create) the IndexedDB database
     */
    async openDB() {
        if (this._db) return this._db;

        return new Promise((resolve, reject) => {
            const request = indexedDB.open(CV_CONSTANTS.DB_NAME, CV_CONSTANTS.DB_VERSION);

            request.onupgradeneeded = (event) => {
                const db = event.target.result;

                // Memories store
                if (!db.objectStoreNames.contains('memories')) {
                    const memStore = db.createObjectStore('memories', { keyPath: 'id' });
                    memStore.createIndex('by_category', 'category', { unique: false });
                    memStore.createIndex('by_platform', 'source.platform', { unique: false });
                    memStore.createIndex('by_created', 'createdAt', { unique: false });
                    memStore.createIndex('by_confidence', 'confidence', { unique: false });
                    memStore.createIndex('by_archived', 'archived', { unique: false });
                }
            };

            request.onsuccess = (event) => {
                this._db = event.target.result;
                resolve(this._db);
            };

            request.onerror = (event) => {
                console.error('[ContextVault] IndexedDB error:', event.target.error);
                reject(event.target.error);
            };
        });
    },

    /**
     * Add a memory to IndexedDB
     */
    async addMemory(memory) {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('memories', 'readwrite');
            const store = tx.objectStore('memories');
            const request = store.put(memory);
            request.onsuccess = () => resolve(memory);
            request.onerror = (e) => reject(e.target.error);
        });
    },

    /**
     * Get a single memory by ID
     */
    async getMemory(id) {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('memories', 'readonly');
            const store = tx.objectStore('memories');
            const request = store.get(id);
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = (e) => reject(e.target.error);
        });
    },

    /**
     * Get all memories (optionally filter by archived status)
     */
    async getAllMemories(includeArchived = false) {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('memories', 'readonly');
            const store = tx.objectStore('memories');
            const request = store.getAll();
            request.onsuccess = () => {
                let results = request.result || [];
                if (!includeArchived) {
                    results = results.filter((m) => !m.archived);
                }
                results.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
                resolve(results);
            };
            request.onerror = (e) => reject(e.target.error);
        });
    },

    /**
     * Update an existing memory
     */
    async updateMemory(id, updates) {
        const existing = await this.getMemory(id);
        if (!existing) throw new Error(`Memory ${id} not found`);
        const updated = { ...existing, ...updates, updatedAt: CV_UTILS.now() };
        return this.addMemory(updated);
    },

    /**
     * Delete a memory permanently
     */
    async deleteMemory(id) {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('memories', 'readwrite');
            const store = tx.objectStore('memories');
            const request = store.delete(id);
            request.onsuccess = () => resolve(true);
            request.onerror = (e) => reject(e.target.error);
        });
    },

    /**
     * Search memories by content text
     */
    async searchMemories(query) {
        const all = await this.getAllMemories();
        const q = query.toLowerCase().trim();
        return all.filter(
            (m) =>
                m.content.toLowerCase().includes(q) ||
                m.tags.some((t) => t.toLowerCase().includes(q)) ||
                m.category.toLowerCase().includes(q)
        );
    },

    /**
     * Get memories filtered by category and/or platform
     */
    async getFilteredMemories({ category, platform, verified } = {}) {
        let memories = await this.getAllMemories();
        if (category) memories = memories.filter((m) => m.category === category);
        if (platform) memories = memories.filter((m) => m.source.platform === platform);
        if (verified !== undefined) memories = memories.filter((m) => m.verified === verified);
        return memories;
    },

    /**
     * Count all active memories
     */
    async getMemoryCount() {
        const all = await this.getAllMemories();
        return all.length;
    },

    /**
     * Clear all memories
     */
    async clearAllMemories() {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('memories', 'readwrite');
            const store = tx.objectStore('memories');
            const request = store.clear();
            request.onsuccess = () => resolve(true);
            request.onerror = (e) => reject(e.target.error);
        });
    },

    // ──────────────── chrome.storage.local ────────────────

    /**
     * Get settings
     */
    async getSettings() {
        return new Promise((resolve) => {
            chrome.storage.local.get(CV_CONSTANTS.STORAGE_KEYS.SETTINGS, (result) => {
                resolve(result[CV_CONSTANTS.STORAGE_KEYS.SETTINGS] || { ...CV_CONSTANTS.DEFAULT_SETTINGS });
            });
        });
    },

    /**
     * Save settings
     */
    async saveSettings(settings) {
        return new Promise((resolve) => {
            chrome.storage.local.set({ [CV_CONSTANTS.STORAGE_KEYS.SETTINGS]: settings }, () => resolve(settings));
        });
    },

    /**
     * Get user profile
     */
    async getProfile() {
        return new Promise((resolve) => {
            chrome.storage.local.get(CV_CONSTANTS.STORAGE_KEYS.USER_PROFILE, (result) => {
                resolve(result[CV_CONSTANTS.STORAGE_KEYS.USER_PROFILE] || null);
            });
        });
    },

    /**
     * Save user profile
     */
    async saveProfile(profile) {
        return new Promise((resolve) => {
            chrome.storage.local.set({ [CV_CONSTANTS.STORAGE_KEYS.USER_PROFILE]: profile }, () => resolve(profile));
        });
    },

    /**
     * Check if onboarding is complete
     */
    async isOnboardingDone() {
        return new Promise((resolve) => {
            chrome.storage.local.get(CV_CONSTANTS.STORAGE_KEYS.ONBOARDING_DONE, (result) => {
                resolve(result[CV_CONSTANTS.STORAGE_KEYS.ONBOARDING_DONE] === true);
            });
        });
    },

    /**
     * Mark onboarding as complete
     */
    async setOnboardingDone() {
        return new Promise((resolve) => {
            chrome.storage.local.set({ [CV_CONSTANTS.STORAGE_KEYS.ONBOARDING_DONE]: true }, () => resolve(true));
        });
    },

    /**
     * Clear everything (nuclear option)
     */
    async clearAllData() {
        await this.clearAllMemories();
        return new Promise((resolve) => {
            chrome.storage.local.clear(() => resolve(true));
        });
    },
};

if (typeof globalThis !== 'undefined') {
    globalThis.CV_STORAGE = CV_STORAGE;
}
