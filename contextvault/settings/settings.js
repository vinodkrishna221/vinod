/**
 * ContextVault — Settings Page Logic
 */

(function () {
    'use strict';

    const MSG = CV_CONSTANTS.MSG;
    let originalSettings = null;

    function send(type, data = {}) {
        return new Promise((resolve) => {
            chrome.runtime.sendMessage({ type, data }, (response) => resolve(response || {}));
        });
    }

    // ──── Load Settings ────

    async function loadSettings() {
        const res = await send(MSG.GET_SETTINGS);
        const settings = res.settings || CV_CONSTANTS.DEFAULT_SETTINGS;
        originalSettings = JSON.parse(JSON.stringify(settings));

        // Observation
        document.getElementById('set-observation-enabled').checked = settings.observation.enabled;
        document.getElementById('set-plat-chatgpt').checked = settings.observation.platformToggles.chatgpt;
        document.getElementById('set-plat-claude').checked = settings.observation.platformToggles.claude;
        document.getElementById('set-plat-gemini').checked = settings.observation.platformToggles.gemini;

        // Injection
        document.getElementById('set-injection-mode').value = settings.injection.mode;
        document.getElementById('set-max-tokens').value = settings.injection.maxTokens;

        // Privacy
        document.getElementById('set-sensitive-filter').checked = settings.privacy.sensitiveContentFilter;
        document.getElementById('set-capture-review').checked = settings.observation.captureReviewEnabled;
        document.getElementById('set-blocklist').value = (settings.privacy.topicBlocklist || []).join(', ');

        // AI Extraction
        chrome.storage.local.get([
            CV_CONSTANTS.STORAGE_KEYS.GEMINI_API_KEY,
            CV_CONSTANTS.STORAGE_KEYS.AI_SETTINGS,
        ], (r) => {
            const apiKey = r[CV_CONSTANTS.STORAGE_KEYS.GEMINI_API_KEY] || '';
            const aiSettings = r[CV_CONSTANTS.STORAGE_KEYS.AI_SETTINGS] || CV_CONSTANTS.DEFAULT_AI_SETTINGS;
            document.getElementById('set-gemini-api-key').value = apiKey;
            document.getElementById('set-ai-enabled').checked = aiSettings.enabled;
            document.getElementById('set-ai-confirmation').checked = aiSettings.showConfirmation;
            document.getElementById('set-ai-threshold').value = aiSettings.autoStoreThreshold;
            document.getElementById('threshold-value').textContent = aiSettings.autoStoreThreshold;
        });
    }

    // ──── Collect Settings ────

    function collectSettings() {
        return {
            observation: {
                enabled: document.getElementById('set-observation-enabled').checked,
                platformToggles: {
                    chatgpt: document.getElementById('set-plat-chatgpt').checked,
                    claude: document.getElementById('set-plat-claude').checked,
                    gemini: document.getElementById('set-plat-gemini').checked,
                },
                captureReviewEnabled: document.getElementById('set-capture-review').checked,
            },
            injection: {
                mode: document.getElementById('set-injection-mode').value,
                maxTokens: parseInt(document.getElementById('set-max-tokens').value, 10) || 500,
                includedCategories: originalSettings?.injection?.includedCategories || Object.values(CV_CONSTANTS.CATEGORIES),
                frequency: originalSettings?.injection?.frequency || 'manual_only',
            },
            privacy: {
                sensitiveContentFilter: document.getElementById('set-sensitive-filter').checked,
                topicBlocklist: document.getElementById('set-blocklist').value
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean),
                incognitoDisabled: true,
            },
            ui: originalSettings?.ui || { theme: 'dark', memoriesPerPage: 20 },
        };
    }

    // ──── Change Detection ────

    function checkForChanges() {
        const current = JSON.stringify(collectSettings());
        const original = JSON.stringify(originalSettings);
        const hasChanges = current !== original;
        document.getElementById('save-bar').style.display = hasChanges ? 'flex' : 'none';
    }

    // Listen for changes on all inputs
    document.querySelectorAll('input, select').forEach((el) => {
        el.addEventListener('change', checkForChanges);
        el.addEventListener('input', checkForChanges);
    });

    // ──── Save ────

    document.getElementById('btn-save').addEventListener('click', async () => {
        const settings = collectSettings();
        await send(MSG.SAVE_SETTINGS, { settings });
        originalSettings = JSON.parse(JSON.stringify(settings));

        // Save AI-specific settings separately (not in main settings blob)
        const apiKey = document.getElementById('set-gemini-api-key').value.trim();
        const aiSettings = {
            enabled: document.getElementById('set-ai-enabled').checked,
            showConfirmation: document.getElementById('set-ai-confirmation').checked,
            autoStoreThreshold: parseFloat(document.getElementById('set-ai-threshold').value) || 0.8,
        };
        chrome.storage.local.set({
            [CV_CONSTANTS.STORAGE_KEYS.GEMINI_API_KEY]: apiKey,
            [CV_CONSTANTS.STORAGE_KEYS.AI_SETTINGS]: aiSettings,
        });

        document.getElementById('save-bar').style.display = 'none';
        alert('Settings saved ✅');
    });

    // Threshold slider live update
    document.getElementById('set-ai-threshold').addEventListener('input', (e) => {
        document.getElementById('threshold-value').textContent = e.target.value;
    });

    // ──── Re-run Onboarding ────

    document.getElementById('btn-rerun-onboarding').addEventListener('click', () => {
        chrome.tabs.create({ url: chrome.runtime.getURL('onboarding/onboarding.html') });
    });

    // ──── Clear All Data ────

    document.getElementById('btn-clear-all').addEventListener('click', async () => {
        const confirmed = confirm(
            '⚠️ This will permanently delete ALL your memories, profile, and settings.\n\nThis action cannot be undone. Are you sure?'
        );
        if (!confirmed) return;

        const doubleConfirm = confirm('Are you absolutely sure? All data will be destroyed.');
        if (!doubleConfirm) return;

        await send(MSG.CLEAR_ALL_DATA);
        alert('All data has been cleared.');
        window.close();
    });

    // ──── Init ────
    loadSettings();
})();
