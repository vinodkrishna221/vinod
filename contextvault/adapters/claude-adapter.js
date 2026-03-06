/**
 * ContextVault — Claude Adapter (v3 — robust)
 * Content script for claude.ai
 * 
 * Uses document.body observer + periodic polling for reliability.
 */

class ClaudeAdapter extends CVBaseAdapter {
    constructor() {
        super(CV_CONSTANTS.PLATFORMS.CLAUDE);
        this.lastSeenMessages = new Set();
        this.pollInterval = null;
    }

    /**
     * Scan all user messages on the page
     */
    scanAllUserMessages() {
        const selectors = [
            '[data-is-human-turn="true"]',
            'div[class*="human"]',
            'div[class*="user-message"]',
        ];

        const userMessages = [];
        for (const sel of selectors) {
            const elements = document.querySelectorAll(sel);
            elements.forEach((el) => {
                const text = this._extractTextFromElement(el);
                if (text && text.length > 5) userMessages.push(text);
            });
            if (userMessages.length > 0) break;
        }
        return userMessages;
    }

    _extractTextFromElement(el) {
        const contentSelectors = [
            'div[class*="message-content"]',
            'div[class*="whitespace"]',
            '.prose', 'p',
        ];
        for (const sel of contentSelectors) {
            const contentEl = el.querySelector(sel);
            if (contentEl?.textContent?.trim()) return contentEl.textContent.trim();
        }
        const text = el.textContent?.trim();
        return text && text.length < 2000 ? text : null;
    }

    checkForNewMessages() {
        const allMessages = this.scanAllUserMessages();
        const newMessages = [];
        for (const msg of allMessages) {
            const hash = msg.substring(0, 100);
            if (!this.lastSeenMessages.has(hash)) {
                this.lastSeenMessages.add(hash);
                newMessages.push(msg);
            }
        }
        if (newMessages.length > 0) {
            console.log(`[ContextVault] Claude: Found ${newMessages.length} new user messages`);
            this.sendToBackground(newMessages);
        }
    }

    sendToBackground(messages) {
        chrome.runtime.sendMessage({
            type: CV_CONSTANTS.MSG.NEW_MESSAGES,
            data: { platform: this.platformId, userMessages: messages, conversationUrl: window.location.href },
        }).then((r) => {
            if (r?.extracted > 0) console.log(`[ContextVault] Claude: Extracted ${r.extracted} memories!`);
        }).catch(() => { });
    }

    setInputValue(el, text) {
        const editable = document.querySelector('div[contenteditable="true"]');
        if (editable) {
            editable.focus();
            const sel = window.getSelection();
            const range = document.createRange();
            range.selectNodeContents(editable);
            sel.removeAllRanges();
            sel.addRange(range);
            document.execCommand('insertText', false, text);
            editable.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
            return true;
        }
        return false;
    }

    init() {
        console.log('[ContextVault] Claude adapter v3 initializing...');
        this.listenForInjection();
        this._startBodyObserver();
        this._startPolling();
        chrome.runtime.sendMessage({ type: CV_CONSTANTS.MSG.ADAPTER_READY, data: { platform: this.platformId } }).catch(() => { });
        console.log('[ContextVault] Claude adapter v3 ready ✓');
    }

    _startBodyObserver() {
        const observer = new MutationObserver((mutations) => {
            let hasNew = false;
            for (const m of mutations) {
                if (m.type === 'childList' && m.addedNodes.length > 0) {
                    for (const node of m.addedNodes) {
                        if (node.nodeType !== Node.ELEMENT_NODE) continue;
                        if (node.matches?.('[data-is-human-turn="true"]') ||
                            node.querySelector?.('[data-is-human-turn="true"]') ||
                            (node.className && typeof node.className === 'string' && node.className.includes('human'))) {
                            hasNew = true; break;
                        }
                    }
                }
                if (hasNew) break;
            }
            if (hasNew) setTimeout(() => this.checkForNewMessages(), 1500);
        });
        observer.observe(document.body, { childList: true, subtree: true });
    }

    _startPolling() {
        this.pollInterval = setInterval(() => this.checkForNewMessages(), 5000);
    }

    listenForInjection() {
        chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
            if (msg.type === CV_CONSTANTS.MSG.INJECT) {
                const success = this.setInputValue(null, msg.payload);
                sendResponse({ success });
            }
            if (msg.type === 'SCAN_PAGE') {
                const allMessages = this.scanAllUserMessages();
                console.log('[ContextVault] SCAN_PAGE (Claude): Found', allMessages.length, 'messages');
                if (allMessages.length > 0) {
                    this.lastSeenMessages.clear();
                    this.checkForNewMessages();
                }
                sendResponse({ found: allMessages.length, messages: allMessages.map(m => m.substring(0, 100)), platform: this.platformId });
            }
        });
    }
}

const claudeAdapter = new ClaudeAdapter();
claudeAdapter.init();
