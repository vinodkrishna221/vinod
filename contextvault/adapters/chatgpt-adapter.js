/**
 * ContextVault — ChatGPT Adapter (v3 — robust)
 * Content script for chat.openai.com / chatgpt.com
 * 
 * Uses TWO strategies for reliability:
 * 1. MutationObserver on document.body (always available)
 * 2. Periodic DOM polling every 5s as backup
 */

class ChatGPTAdapter extends CVBaseAdapter {
    constructor() {
        super(CV_CONSTANTS.PLATFORMS.CHATGPT);
        this.lastSeenMessages = new Set();
        this.pollInterval = null;
    }

    getUserMessageSelector() {
        return 'article[data-turn="user"], [data-message-author-role="user"]';
    }

    getInputFieldSelector() {
        return 'div#prompt-textarea, #prompt-textarea';
    }

    /**
     * Extract ALL user messages currently on the page
     */
    scanAllUserMessages() {
        const selectors = [
            'article[data-turn="user"]',
            '[data-message-author-role="user"]',
        ];

        const userMessages = [];
        for (const sel of selectors) {
            const elements = document.querySelectorAll(sel);
            elements.forEach((el) => {
                const text = this._extractTextFromElement(el);
                if (text && text.length > 5) {
                    userMessages.push(text);
                }
            });
            if (userMessages.length > 0) break; // Stop at first selector that works
        }
        return userMessages;
    }

    /**
     * Extract text from a user message element
     */
    _extractTextFromElement(el) {
        // Try specific selectors first
        const bubble = el.querySelector('.whitespace-pre-wrap');
        if (bubble) return bubble.textContent.trim();

        const userBubble = el.querySelector('.user-message-bubble-color');
        if (userBubble) return userBubble.textContent.trim();

        // Fallback to textContent but limit length
        const text = el.textContent?.trim();
        return text && text.length < 2000 ? text : null;
    }

    /**
     * Check for NEW messages that haven't been sent yet
     */
    checkForNewMessages() {
        const allMessages = this.scanAllUserMessages();
        const newMessages = [];

        for (const msg of allMessages) {
            // Create a hash to track which messages we've already processed
            const hash = msg.substring(0, 100);
            if (!this.lastSeenMessages.has(hash)) {
                this.lastSeenMessages.add(hash);
                newMessages.push(msg);
            }
        }

        if (newMessages.length > 0) {
            console.log(`[ContextVault] ChatGPT: Found ${newMessages.length} new user messages`);
            this.sendToBackground(newMessages);
        }
    }

    /**
     * Send messages to background service worker for extraction
     */
    sendToBackground(messages) {
        chrome.runtime.sendMessage({
            type: CV_CONSTANTS.MSG.NEW_MESSAGES,
            data: {
                platform: this.platformId,
                userMessages: messages,
                conversationUrl: window.location.href,
            },
        }).then((response) => {
            if (response?.extracted > 0) {
                console.log(`[ContextVault] ChatGPT: Extracted ${response.extracted} memories! Total: ${response.total}`);
            } else if (response?.extracted === 0) {
                console.log('[ContextVault] ChatGPT: Messages processed, no new facts extracted');
            } else if (response?.skipped) {
                console.log('[ContextVault] ChatGPT: Observation paused or platform disabled');
            }
        }).catch((err) => {
            console.warn('[ContextVault] ChatGPT: Could not reach service worker:', err.message);
        });
    }

    /**
     * Inject text into ProseMirror
     */
    setInputValue(el, text) {
        const proseMirror = document.querySelector('div#prompt-textarea.ProseMirror') ||
            document.querySelector('#prompt-textarea[contenteditable]') ||
            document.querySelector('div[contenteditable="true"]');

        if (proseMirror) {
            proseMirror.focus();
            const selection = window.getSelection();
            const range = document.createRange();
            range.selectNodeContents(proseMirror);
            selection.removeAllRanges();
            selection.addRange(range);
            document.execCommand('insertText', false, text);
            proseMirror.dispatchEvent(new InputEvent('input', {
                bubbles: true, cancelable: true, inputType: 'insertText', data: text,
            }));
            console.log('[ContextVault] ChatGPT: Context injected into input');
            return true;
        }
        console.warn('[ContextVault] ChatGPT: Could not find input field');
        return false;
    }

    /**
     * Initialize with BOTH observer and polling
     */
    init() {
        console.log('[ContextVault] ChatGPT adapter v3 initializing...');
        this.listenForInjection();

        // Strategy 1: MutationObserver on document.body (always available)
        this._startBodyObserver();

        // Strategy 2: Periodic polling every 5 seconds
        this._startPolling();

        // Notify service worker
        chrome.runtime.sendMessage({
            type: CV_CONSTANTS.MSG.ADAPTER_READY,
            data: { platform: this.platformId },
        }).catch(() => { });

        console.log('[ContextVault] ChatGPT adapter v3 ready ✓');
    }

    _startBodyObserver() {
        const observer = new MutationObserver((mutations) => {
            let hasNewContent = false;
            for (const mutation of mutations) {
                if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
                    for (const node of mutation.addedNodes) {
                        if (node.nodeType !== Node.ELEMENT_NODE) continue;
                        // Check if the added node contains or IS a user message
                        if (node.matches?.('article[data-turn="user"]') ||
                            node.querySelector?.('article[data-turn="user"]') ||
                            node.matches?.('[data-message-author-role="user"]') ||
                            node.querySelector?.('[data-message-author-role="user"]')) {
                            hasNewContent = true;
                            break;
                        }
                    }
                }
                if (hasNewContent) break;
            }

            if (hasNewContent) {
                // Delay to let the DOM settle (streaming)
                setTimeout(() => this.checkForNewMessages(), 1500);
            }
        });

        observer.observe(document.body, { childList: true, subtree: true });
        console.log('[ContextVault] ChatGPT: Body MutationObserver attached');
    }

    _startPolling() {
        // Poll every 5 seconds as backup
        this.pollInterval = setInterval(() => {
            this.checkForNewMessages();
        }, 5000);
        console.log('[ContextVault] ChatGPT: Polling started (5s interval)');
    }

    /**
     * Listen for injection messages from service worker
     */
    listenForInjection() {
        chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
            if (msg.type === CV_CONSTANTS.MSG.INJECT) {
                const success = this.setInputValue(null, msg.payload);
                sendResponse({ success });
            }
            if (msg.type === CV_CONSTANTS.MSG.TOGGLE_OBSERVATION) {
                if (msg.data?.enabled) {
                    this._startPolling();
                } else {
                    clearInterval(this.pollInterval);
                }
                sendResponse({ ok: true });
            }
            if (msg.type === 'SCAN_PAGE') {
                // Manual scan: report what we find on the page
                const allMessages = this.scanAllUserMessages();
                console.log('[ContextVault] SCAN_PAGE: Found', allMessages.length, 'user messages on page');
                allMessages.forEach((m, i) => console.log(`  [${i}]`, m.substring(0, 80)));

                // Force send these to background for extraction
                if (allMessages.length > 0) {
                    this.lastSeenMessages.clear(); // Reset so all get re-sent
                    this.checkForNewMessages();
                }

                sendResponse({
                    found: allMessages.length,
                    messages: allMessages.map(m => m.substring(0, 100)),
                    platform: this.platformId
                });
            }
        });
    }
}

// Initialize
const chatgptAdapter = new ChatGPTAdapter();
chatgptAdapter.init();
