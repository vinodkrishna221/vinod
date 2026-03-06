/**
 * ContextVault — Base Adapter
 * Abstract base class for platform-specific content script adapters.
 */

class CVBaseAdapter {
    constructor(platformId) {
        this.platformId = platformId;
        this.observer = null;
        this.debounceTimer = null;
        this.pendingMessages = [];
        this.isObserving = false;
        this.processedNodes = new WeakSet();
    }

    // ──── Override these in subclasses ────
    getChatContainerSelector() { return ''; }
    getUserMessageSelector() { return ''; }
    getAIMessageSelector() { return ''; }
    getInputFieldSelector() { return ''; }

    /**
     * Extract text from a message DOM node
     */
    extractText(node) {
        return (node.textContent || node.innerText || '').trim();
    }

    /**
     * Determine if a DOM node is a user message
     */
    isUserMessage(node) {
        return !!node.closest?.(this.getUserMessageSelector()) || node.matches?.(this.getUserMessageSelector());
    }

    // ──── Core Methods ────

    /**
     * Start observing the chat container for new messages
     */
    startObserving() {
        const container = this.findChatContainer();
        if (!container) {
            // Retry after a delay — SPA may be loading
            setTimeout(() => this.startObserving(), 2000);
            return;
        }

        if (this.isObserving) return;

        this.observer = new MutationObserver((mutations) => {
            this.handleMutations(mutations);
        });

        this.observer.observe(container, {
            childList: true,
            subtree: true,
        });

        this.isObserving = true;
        console.log(`[ContextVault] ${this.platformId} adapter: observing started.`);

        // Notify service worker
        chrome.runtime.sendMessage({
            type: CV_CONSTANTS.MSG.ADAPTER_READY,
            data: { platform: this.platformId },
        });
    }

    /**
     * Stop observing
     */
    stopObserving() {
        if (this.observer) {
            this.observer.disconnect();
            this.observer = null;
        }
        this.isObserving = false;
        console.log(`[ContextVault] ${this.platformId} adapter: observing stopped.`);
    }

    /**
     * Handle DOM mutations
     */
    handleMutations(mutations) {
        for (const mutation of mutations) {
            if (mutation.type !== 'childList') continue;
            for (const node of mutation.addedNodes) {
                if (node.nodeType !== Node.ELEMENT_NODE) continue;
                if (this.processedNodes.has(node)) continue;

                // Check if this is a user message container
                const userMsgEl = node.matches?.(this.getUserMessageSelector())
                    ? node
                    : node.querySelector?.(this.getUserMessageSelector());

                if (userMsgEl && !this.processedNodes.has(userMsgEl)) {
                    this.processedNodes.add(userMsgEl);
                    const text = this.extractText(userMsgEl);
                    if (text && text.length > 5) {
                        this.pendingMessages.push(text);
                        this.debounceSend();
                    }
                }
            }
        }
    }

    /**
     * Debounced send to service worker
     */
    debounceSend() {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => {
            if (this.pendingMessages.length === 0) return;

            const messages = [...this.pendingMessages];
            this.pendingMessages = [];

            chrome.runtime.sendMessage({
                type: CV_CONSTANTS.MSG.NEW_MESSAGES,
                data: {
                    platform: this.platformId,
                    userMessages: messages,
                    conversationUrl: window.location.href,
                },
            }).catch(() => {
                // Service worker may be inactive — messages lost, acceptable for MVP
            });
        }, 1500);
    }

    /**
     * Inject context text into the AI's input field
     */
    injectContext(payload) {
        const inputEl = document.querySelector(this.getInputFieldSelector());
        if (!inputEl) {
            console.warn(`[ContextVault] ${this.platformId}: Could not find input field.`);
            return false;
        }

        this.setInputValue(inputEl, payload);
        return true;
    }

    /**
     * Set value on input element (handles different element types)
     */
    setInputValue(el, text) {
        if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
            el.value = text;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        } else if (el.contentEditable === 'true') {
            el.textContent = text;
            el.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
            // Try inner textarea or contenteditable
            const inner = el.querySelector('textarea, [contenteditable="true"]');
            if (inner) {
                this.setInputValue(inner, text);
            }
        }
        el.focus();
    }

    /**
     * Find the chat container element
     */
    findChatContainer() {
        const selector = this.getChatContainerSelector();
        return document.querySelector(selector);
    }

    /**
     * Listen for messages from service worker
     */
    listenForInjection() {
        chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
            if (msg.type === CV_CONSTANTS.MSG.INJECT) {
                const success = this.injectContext(msg.payload);
                sendResponse({ success });
            }
            if (msg.type === CV_CONSTANTS.MSG.TOGGLE_OBSERVATION) {
                if (msg.data?.enabled) {
                    this.startObserving();
                } else {
                    this.stopObserving();
                }
                sendResponse({ ok: true });
            }
        });
    }

    /**
     * Initialize the adapter
     */
    init() {
        this.listenForInjection();
        this.startObserving();
    }
}

// Expose globally for content scripts
if (typeof globalThis !== 'undefined') {
    globalThis.CVBaseAdapter = CVBaseAdapter;
}
