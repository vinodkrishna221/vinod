/**
 * ContextVault — Popup Dashboard Logic
 */

(function () {
    'use strict';

    const MSG = CV_CONSTANTS.MSG;
    const CAT_META = CV_CONSTANTS.CATEGORY_META;
    const PLAT_META = CV_CONSTANTS.PLATFORM_META;

    let allMemories = [];
    let currentFilter = 'all';
    let currentSearch = '';

    // ──────────── Helpers ────────────

    function send(type, data = {}) {
        return new Promise((resolve) => {
            chrome.runtime.sendMessage({ type, data }, (response) => {
                resolve(response || {});
            });
        });
    }

    function showToast(message, duration = 2500) {
        const toast = document.getElementById('toast');
        const toastMsg = document.getElementById('toast-message');
        toastMsg.textContent = message;
        toast.style.display = 'block';
        setTimeout(() => { toast.style.display = 'none'; }, duration);
    }

    function openModal(id) {
        document.getElementById(id).style.display = 'flex';
    }

    function closeModal(id) {
        document.getElementById(id).style.display = 'none';
    }

    function getCatColor(category) {
        return CAT_META[category]?.color || '#6C63FF';
    }

    function getCatIcon(category) {
        return CAT_META[category]?.icon || '📌';
    }

    function getConfidenceClass(confidence) {
        if (confidence >= 0.8) return 'cv-confidence-high';
        if (confidence >= 0.5) return 'cv-confidence-med';
        return 'cv-confidence-low';
    }

    function getConfidenceLabel(confidence) {
        if (confidence >= 0.8) return 'High';
        if (confidence >= 0.5) return 'Med';
        return 'Low';
    }

    function getExtractionBadge(method) {
        switch (method) {
            case 'ai': return '<span class="cv-extraction-badge cv-badge-ai">🤖 AI</span>';
            case 'rule': return '<span class="cv-extraction-badge cv-badge-rule">📝 Rule</span>';
            case 'pattern': return '<span class="cv-extraction-badge cv-badge-pattern">🔄 Pattern</span>';
            default: return '';
        }
    }

    // ──────────── Rendering ────────────

    function renderProfile(profile) {
        const nameEl = document.getElementById('profile-name');
        const roleEl = document.getElementById('profile-role');
        const tagsEl = document.getElementById('profile-tags');
        const badgeEl = document.getElementById('memory-count-badge');

        nameEl.textContent = profile?.name || 'Your AI Profile';
        roleEl.textContent = profile?.profession || 'Add memories to build your profile';
        badgeEl.textContent = profile?.stats?.totalMemories || 0;

        // Tags
        tagsEl.innerHTML = '';
        const skills = profile?.skills || [];
        skills.slice(0, 6).forEach((skill) => {
            const tag = document.createElement('span');
            tag.className = 'cv-profile-tag';
            tag.textContent = skill;
            tagsEl.appendChild(tag);
        });
        if (skills.length > 6) {
            const more = document.createElement('span');
            more.className = 'cv-profile-tag';
            more.textContent = `+${skills.length - 6} more`;
            tagsEl.appendChild(more);
        }
    }

    function renderMemories(memories) {
        const list = document.getElementById('memory-list');
        const empty = document.getElementById('empty-state');
        const footerStats = document.getElementById('footer-stats');

        // Filter
        let filtered = memories;
        if (currentFilter !== 'all') {
            filtered = filtered.filter((m) => m.category === currentFilter);
        }
        if (currentSearch) {
            const q = currentSearch.toLowerCase();
            filtered = filtered.filter(
                (m) => m.content.toLowerCase().includes(q) || m.tags?.some((t) => t.toLowerCase().includes(q))
            );
        }

        // Clear existing items (keep empty state)
        list.querySelectorAll('.cv-memory-item').forEach((el) => el.remove());

        if (filtered.length === 0) {
            empty.style.display = 'block';
            footerStats.textContent = `${memories.length} memories total`;
            return;
        }

        empty.style.display = 'none';
        footerStats.textContent = `${filtered.length}${filtered.length !== memories.length ? ` / ${memories.length}` : ''} memories`;

        filtered.forEach((mem, idx) => {
            const item = document.createElement('div');
            item.className = 'cv-memory-item';
            item.style.animationDelay = `${idx * 30}ms`;

            const platMeta = PLAT_META[mem.source?.platform] || { label: 'Manual', icon: '✍️' };
            const catColor = getCatColor(mem.category);
            const confClass = getConfidenceClass(mem.confidence);
            const confLabel = getConfidenceLabel(mem.confidence);
            const dateStr = CV_UTILS.formatDate(mem.createdAt);

            item.innerHTML = `
        <div class="cv-memory-top">
          <div class="cv-memory-cat-dot" style="background:${catColor}"></div>
          <div class="cv-memory-content">${CV_UTILS.escapeHtml(mem.content)}</div>
          <div class="cv-memory-actions">
            <button class="cv-memory-action-btn" data-action="edit" data-id="${mem.id}" title="Edit">✏️</button>
            <button class="cv-memory-action-btn" data-action="delete" data-id="${mem.id}" title="Delete">🗑️</button>
          </div>
        </div>
        <div class="cv-memory-meta">
          <span class="cv-memory-source">${platMeta.icon} ${platMeta.label} • ${dateStr}</span>
          <span class="cv-memory-badge ${confClass}">${confLabel}</span>
          ${getExtractionBadge(mem.extractionMethod)}
          ${mem.verified ? '<span class="cv-verified-badge">✓ Verified</span>' : ''}
        </div>
      `;

            list.insertBefore(item, empty);
        });
    }

    // ──────────── Data Loading ────────────

    async function loadData() {
        const [memRes, profRes] = await Promise.all([
            send(MSG.GET_MEMORIES),
            send(MSG.GET_PROFILE),
        ]);

        allMemories = memRes.memories || [];
        renderProfile(profRes.profile);
        renderMemories(allMemories);
    }

    // ──────────── Event Handlers ────────────

    // Search
    document.getElementById('search-input').addEventListener('input', (e) => {
        currentSearch = e.target.value;
        renderMemories(allMemories);
    });

    // Filter chips
    document.querySelectorAll('.cv-filter-chip').forEach((chip) => {
        chip.addEventListener('click', () => {
            document.querySelectorAll('.cv-filter-chip').forEach((c) => c.classList.remove('active'));
            chip.classList.add('active');
            currentFilter = chip.dataset.filter;
            renderMemories(allMemories);
        });
    });

    // Add memory button(s)
    document.getElementById('btn-add').addEventListener('click', () => openModal('modal-add'));
    document.getElementById('btn-add-first')?.addEventListener('click', () => openModal('modal-add'));

    // Scan page for memories
    document.getElementById('btn-scan').addEventListener('click', async () => {
        showToast('🔍 Scanning current page...');
        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (!tab) {
                return showToast('❌ No active tab found');
            }
            // Send SCAN_PAGE to content script on the active tab
            chrome.tabs.sendMessage(tab.id, { type: 'SCAN_PAGE' }, async (response) => {
                if (chrome.runtime.lastError) {
                    showToast('❌ No adapter active on this page. Visit ChatGPT, Claude, or Gemini first.');
                    return;
                }
                if (response && response.found > 0) {
                    showToast(`✅ Found ${response.found} messages on ${response.platform}! Extracting...`);
                    // Wait for extraction to complete, then reload
                    setTimeout(async () => {
                        await loadData();
                        showToast(`🧠 Done! Check your memories below.`);
                    }, 2000);
                } else {
                    showToast('No user messages found on this page. Try chatting first!');
                }
            });
        } catch (err) {
            showToast('❌ Scan failed: ' + err.message);
        }
    });

    // Save new memory
    document.getElementById('btn-save-memory').addEventListener('click', async () => {
        const content = document.getElementById('add-memory-content').value.trim();
        const category = document.getElementById('add-memory-category').value;
        if (!content) return showToast('Please enter a memory');

        await send(MSG.ADD_MEMORY, { content, category });
        document.getElementById('add-memory-content').value = '';
        closeModal('modal-add');
        showToast('✅ Memory saved!');
        await loadData();
    });

    // Edit memory (delegated)
    document.getElementById('memory-list').addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;

        const action = btn.dataset.action;
        const id = btn.dataset.id;

        if (action === 'delete') {
            await send(MSG.DELETE_MEMORY, { id });
            showToast('🗑️ Memory deleted');
            await loadData();
        }

        if (action === 'edit') {
            const mem = allMemories.find((m) => m.id === id);
            if (!mem) return;
            document.getElementById('edit-memory-content').value = mem.content;
            document.getElementById('edit-memory-category').value = mem.category;
            document.getElementById('edit-memory-id').value = mem.id;
            openModal('modal-edit');
        }
    });

    // Update memory
    document.getElementById('btn-update-memory').addEventListener('click', async () => {
        const id = document.getElementById('edit-memory-id').value;
        const content = document.getElementById('edit-memory-content').value.trim();
        const category = document.getElementById('edit-memory-category').value;
        if (!content) return showToast('Content cannot be empty');

        await send(MSG.UPDATE_MEMORY, { id, updates: { content, category } });
        closeModal('modal-edit');
        showToast('✅ Memory updated!');
        await loadData();
    });

    // Inject context
    document.getElementById('btn-inject').addEventListener('click', async () => {
        const res = await send(MSG.INJECT_CONTEXT, {});
        if (!res.briefing) {
            return showToast('No memories to inject. Add some first!');
        }
        document.getElementById('inject-preview-text').textContent = res.briefing;
        openModal('modal-inject');
    });

    document.getElementById('btn-confirm-inject').addEventListener('click', async () => {
        // Get the current active tab
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab) {
            await send(MSG.INJECT_CONTEXT, { tabId: tab.id });
            closeModal('modal-inject');
            showToast('💉 Context injected!');
        } else {
            showToast('No active tab found');
        }
    });

    document.getElementById('btn-copy-inject').addEventListener('click', () => {
        const text = document.getElementById('inject-preview-text').textContent;
        navigator.clipboard.writeText(text).then(() => {
            showToast('📋 Copied to clipboard!');
        });
    });

    // Export
    document.getElementById('btn-export-json').addEventListener('click', async () => {
        const res = await send(MSG.EXPORT_DATA, { format: 'json' });
        if (res.content) {
            const blob = new Blob([JSON.stringify(res.content, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `contextvault-export-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
            showToast('📤 Exported successfully!');
        }
    });

    // Import
    document.getElementById('btn-import').addEventListener('click', () => openModal('modal-import'));

    document.getElementById('import-file').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (evt) => {
            try {
                const data = JSON.parse(evt.target.result);
                const count = data.memories?.length || 0;
                document.getElementById('import-preview').style.display = 'block';
                document.getElementById('import-preview').textContent = `Found ${count} memories in this file.`;
                document.getElementById('btn-confirm-import').disabled = false;
                document.getElementById('btn-confirm-import')._importData = evt.target.result;
            } catch (err) {
                document.getElementById('import-preview').style.display = 'block';
                document.getElementById('import-preview').textContent = '❌ Invalid JSON file.';
                document.getElementById('btn-confirm-import').disabled = true;
            }
        };
        reader.readAsText(file);
    });

    document.getElementById('btn-confirm-import').addEventListener('click', async () => {
        const jsonData = document.getElementById('btn-confirm-import')._importData;
        if (!jsonData) return;

        const res = await send(MSG.IMPORT_DATA, { jsonData });
        closeModal('modal-import');
        if (res.error) {
            showToast(`❌ ${res.error}`);
        } else {
            showToast(`📥 Imported ${res.imported} memories (${res.skipped} skipped)`);
            await loadData();
        }
    });

    // Settings
    document.getElementById('btn-settings').addEventListener('click', () => {
        chrome.tabs.create({ url: chrome.runtime.getURL('settings/settings.html') });
    });

    // Close modals
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
        btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });

    // Close modal on overlay click
    document.querySelectorAll('.cv-modal-overlay').forEach((overlay) => {
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) overlay.style.display = 'none';
        });
    });

    // ──────────── Pending Memory Confirmation ────────────

    let pendingMemories = [];
    let currentPendingIndex = 0;

    async function loadPendingMemories() {
        const res = await send(MSG.GET_PENDING_MEMORIES);
        pendingMemories = res.pending || [];
        currentPendingIndex = 0;
        showNextPending();
    }

    function showNextPending() {
        const toast = document.getElementById('confirm-toast');
        if (currentPendingIndex >= pendingMemories.length) {
            toast.style.display = 'none';
            return;
        }
        const mem = pendingMemories[currentPendingIndex];
        document.getElementById('confirm-toast-message').textContent =
            `New memory: "${mem.content.substring(0, 60)}${mem.content.length > 60 ? '...' : ''}"`;
        toast.style.display = 'flex';
    }

    document.getElementById('btn-confirm-yes').addEventListener('click', async () => {
        if (currentPendingIndex >= pendingMemories.length) return;
        const mem = pendingMemories[currentPendingIndex];
        await send(MSG.CONFIRM_MEMORY, { id: mem.id });
        showToast('✅ Memory saved!');
        currentPendingIndex++;
        showNextPending();
        await loadData();
    });

    document.getElementById('btn-confirm-no').addEventListener('click', async () => {
        if (currentPendingIndex >= pendingMemories.length) return;
        const mem = pendingMemories[currentPendingIndex];
        await send(MSG.REJECT_MEMORY, { id: mem.id });
        showToast('❌ Memory skipped');
        currentPendingIndex++;
        showNextPending();
    });

    // ──────────── Init ────────────

    loadData();
    loadPendingMemories();
})();
