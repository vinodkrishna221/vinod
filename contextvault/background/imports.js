/**
 * ContextVault — Module Imports Helper
 * Re-exports constants for use within ES module background scripts.
 */

// Constants are loaded as global in content scripts, but need to be available 
// as a module reference in background scripts too.
export const CV_CONSTANTS = {
    APP_NAME: 'ContextVault',
    VERSION: '1.0.0',
    DB_NAME: 'ContextVaultDB',
    DB_VERSION: 1,
    STORAGE_KEYS: {
        SETTINGS: 'cv_settings',
        USER_PROFILE: 'cv_user_profile',
        ONBOARDING_DONE: 'cv_onboarding_done',
        GEMINI_API_KEY: 'cv_gemini_api_key',
        PATTERN_COUNTS: 'cv_pattern_counts',
        AI_SETTINGS: 'cv_ai_settings',
        PENDING_MEMORIES: 'cv_pending_memories',
    },
    CATEGORIES: {
        IDENTITY: 'identity',
        SKILLS: 'skills',
        PROJECTS: 'projects',
        PREFERENCES: 'preferences',
        GOALS: 'goals',
        CONTEXT: 'context',
        STYLE: 'style',
    },
    PLATFORMS: {
        CHATGPT: 'chatgpt',
        CLAUDE: 'claude',
        GEMINI: 'gemini',
    },
    MSG: {
        NEW_MESSAGES: 'NEW_MESSAGES',
        ADAPTER_READY: 'ADAPTER_READY',
        GET_MEMORIES: 'GET_MEMORIES',
        ADD_MEMORY: 'ADD_MEMORY',
        UPDATE_MEMORY: 'UPDATE_MEMORY',
        DELETE_MEMORY: 'DELETE_MEMORY',
        SEARCH_MEMORIES: 'SEARCH_MEMORIES',
        GET_PROFILE: 'GET_PROFILE',
        GET_SETTINGS: 'GET_SETTINGS',
        SAVE_SETTINGS: 'SAVE_SETTINGS',
        EXPORT_DATA: 'EXPORT_DATA',
        IMPORT_DATA: 'IMPORT_DATA',
        INJECT_CONTEXT: 'INJECT_CONTEXT',
        CLEAR_ALL_DATA: 'CLEAR_ALL_DATA',
        GET_STATS: 'GET_STATS',
        SAVE_PROFILE: 'SAVE_PROFILE',
        INJECT: 'INJECT',
        ACK: 'ACK',
        TOGGLE_OBSERVATION: 'TOGGLE_OBSERVATION',

        // Memory Confirmation (Popup ↔ Service Worker)
        CONFIRM_MEMORY: 'CONFIRM_MEMORY',
        REJECT_MEMORY: 'REJECT_MEMORY',
        GET_PENDING_MEMORIES: 'GET_PENDING_MEMORIES',
    },
    DEFAULT_SETTINGS: {
        observation: {
            enabled: true,
            platformToggles: { chatgpt: true, claude: true, gemini: true },
            captureReviewEnabled: false,
        },
        injection: {
            mode: 'manual',
            maxTokens: 500,
            includedCategories: ['identity', 'skills', 'projects', 'preferences', 'goals', 'context', 'style'],
            frequency: 'manual_only',
        },
        privacy: {
            sensitiveContentFilter: true,
            topicBlocklist: [],
            incognitoDisabled: true,
        },
        ui: { theme: 'dark', memoriesPerPage: 20 },
    },
    // Default AI extraction settings
    DEFAULT_AI_SETTINGS: {
        enabled: false,
        showConfirmation: true,
        autoStoreThreshold: 0.8,
    },
    CATEGORY_META: {
        identity: { label: 'Identity', icon: '👤', color: '#6C63FF' },
        skills: { label: 'Skills & Expertise', icon: '🛠️', color: '#00C9A7' },
        projects: { label: 'Projects', icon: '🎯', color: '#FF6B6B' },
        preferences: { label: 'Preferences', icon: '💡', color: '#FFC75F' },
        goals: { label: 'Goals', icon: '🚀', color: '#845EC2' },
        context: { label: 'Context', icon: '📚', color: '#4B8BBE' },
        style: { label: 'Communication Style', icon: '🗣️', color: '#FF9671' },
    },
    PLATFORM_META: {
        chatgpt: { label: 'ChatGPT', icon: '🤖', color: '#10A37F' },
        claude: { label: 'Claude', icon: '🟠', color: '#D97706' },
        gemini: { label: 'Gemini', icon: '💎', color: '#4285F4' },
    },
    SENSITIVE_PATTERNS: [
        /\b\d{3}[-.]?\d{2}[-.]?\d{4}\b/,
        /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/,
        /\bpassword\s*[:=]\s*\S+/i,
    ],
};
