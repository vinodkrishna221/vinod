/**
 * ContextVault — Gemini Adapter (v3 — robust)
 * Content script for gemini.google.com
 * 
 * Uses document.body observer + periodic polling for reliability.
 */

class GeminiAdapter extends CVBaseAdapter {
    constructor() {
        super(CV_CONSTANTS.PLATFORMS.GEMINI);
        this.lastSeenMessages = new Set();
        this.pollInterval = null;
    }

    scanAllUserMessages() {
        const selectors = [
            'user-query',
            '[data-turn-role="user"]',
            '.user-query',
            '.query-content',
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
        const textSelectors = ['.query-text', '.query-content', 'p', 'span'];
        for (const sel of textSelectors) {
            const inner = el.querySelector(sel);
            if (inner?.textContent?.trim()) return inner.textContent.trim();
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
            console.log(`[ContextVault] Gemini: Found ${newMessages.length} new user messages`);
            this.sendToBackground(newMessages);
        }
    }

    sendToBackground(messages) {
        chrome.runtime.sendMessage({
            type: CV_CONSTANTS.MSG.NEW_MESSAGES,
            data: { platform: this.platformId, userMessages: messages, conversationUrl: window.location.href },
        }).then((r) => {
            if (r?.extracted > 0) console.log(`[ContextVault] Gemini: Extracted ${r.extracted} memories!`);
        }).catch(() => { });
    }

    setInputValue(el, text) {
        const richTextArea = document.querySelector('rich-textarea');
        if (richTextArea) {
            const innerEditor = richTextArea.querySelector('.ql-editor, [contenteditable="true"]');
            if (innerEditor) {
                innerEditor.focus();
                const sel = window.getSelection();
                const range = document.createRange();
                range.selectNodeContents(innerEditor);
                sel.removeAllRanges();
                sel.addRange(range);
                document.execCommand('insertText', false, text);
                return true;
            }
            const textarea = richTextArea.querySelector('textarea');
            if (textarea) {
                textarea.focus();
                textarea.value = text;
                textarea.dispatchEvent(new Event('input', { bubbles: true }));
                return true;
            }
        }
        const editable = document.querySelector('div[contenteditable="true"]');
        if (editable) {
            editable.focus();
            document.execCommand('selectAll');
            document.execCommand('insertText', false, text);
            return true;
        }
        return false;
    }

    init() {
        console.log('[ContextVault] Gemini adapter v3 initializing...');
        this.listenForInjection();
        this._startBodyObserver();
        this._startPolling();
        chrome.runtime.sendMessage({ type: CV_CONSTANTS.MSG.ADAPTER_READY, data: { platform: this.platformId } }).catch(() => { });
        console.log('[ContextVault] Gemini adapter v3 ready ✓');
    }

    _startBodyObserver() {
        const observer = new MutationObserver((mutations) => {
            let hasNew = false;
            for (const m of mutations) {
                if (m.type === 'childList' && m.addedNodes.length > 0) {
                    for (const node of m.addedNodes) {
                        if (node.nodeType !== Node.ELEMENT_NODE) continue;
                        const tag = node.tagName?.toLowerCase();
                        if (tag === 'user-query' ||
                            node.dataset?.turnRole === 'user' ||
                            node.querySelector?.('user-query, [data-turn-role="user"]')) {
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
                console.log('[ContextVault] SCAN_PAGE (Gemini): Found', allMessages.length, 'messages');
                if (allMessages.length > 0) {
                    this.lastSeenMessages.clear();
                    this.checkForNewMessages();
                }
                sendResponse({ found: allMessages.length, messages: allMessages.map(m => m.substring(0, 100)), platform: this.platformId });
            }
        });
    }
}

const geminiAdapter = new GeminiAdapter();
geminiAdapter.init();
