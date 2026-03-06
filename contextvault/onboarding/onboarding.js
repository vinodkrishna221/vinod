/**
 * ContextVault — Onboarding Wizard Logic
 */

(function () {
    'use strict';

    const TOTAL_STEPS = 7;
    let currentStep = 1;

    const MSG = CV_CONSTANTS.MSG;

    function send(type, data = {}) {
        return new Promise((resolve) => {
            chrome.runtime.sendMessage({ type, data }, (response) => resolve(response || {}));
        });
    }

    // ──── Navigation ────

    function showStep(step) {
        document.querySelectorAll('.ob-step').forEach((el) => {
            el.classList.remove('active');
        });
        const target = document.querySelector(`.ob-step[data-step="${step}"]`);
        if (target) target.classList.add('active');

        // Update progress bar
        const pct = Math.round((step / TOTAL_STEPS) * 100);
        document.getElementById('progress-bar').style.width = `${pct}%`;

        // Update nav dots
        updateDots();

        // Update button text
        const btn = document.getElementById('btn-next');
        if (step === 1) btn.textContent = 'Get Started';
        else if (step === TOTAL_STEPS) btn.textContent = 'Finish ✨';
        else btn.textContent = 'Continue';

        // Show/hide skip
        document.getElementById('btn-skip').style.visibility = step === TOTAL_STEPS ? 'hidden' : 'visible';
    }

    function updateDots() {
        const container = document.getElementById('nav-dots');
        container.innerHTML = '';
        for (let i = 1; i <= TOTAL_STEPS; i++) {
            const dot = document.createElement('div');
            dot.className = `ob-nav-dot${i === currentStep ? ' active' : ''}`;
            container.appendChild(dot);
        }
    }

    function goToStep(step) {
        if (step < 1 || step > TOTAL_STEPS) return;
        currentStep = step;
        showStep(step);
    }

    // ──── Data Collection ────

    function collectData() {
        const name = document.getElementById('ob-name')?.value.trim();
        const profession = document.getElementById('ob-profession')?.value.trim();
        const industry = document.getElementById('ob-industry')?.value.trim();
        const skills = document.getElementById('ob-skills')?.value.trim();
        const tone = document.getElementById('ob-tone')?.value;
        const format = document.getElementById('ob-format')?.value;
        const projects = document.getElementById('ob-projects')?.value.trim();
        const goals = document.getElementById('ob-goals')?.value.trim();
        const captureReview = document.getElementById('ob-capture-review')?.checked || false;

        return { name, profession, industry, skills, tone, format, projects, goals, captureReview };
    }

    function buildSummary(data) {
        const parts = [];
        if (data.name) parts.push(`<strong>Name:</strong> ${data.name}`);
        if (data.profession) parts.push(`<strong>Profession:</strong> ${data.profession}`);
        if (data.industry) parts.push(`<strong>Industry:</strong> ${data.industry}`);
        if (data.skills) parts.push(`<strong>Skills:</strong> ${data.skills}`);
        if (data.tone) parts.push(`<strong>Tone:</strong> ${data.tone}`);
        if (data.format) parts.push(`<strong>Format:</strong> ${data.format}`);
        if (data.projects) parts.push(`<strong>Projects:</strong> ${data.projects}`);
        if (data.goals) parts.push(`<strong>Goals:</strong> ${data.goals}`);

        if (parts.length === 0) {
            return '<em>No information provided — that\'s okay! ContextVault will learn as you chat.</em>';
        }
        return parts.join('<br>');
    }

    // ──── Save to Extension ────

    async function saveOnboardingData(data) {
        const now = new Date().toISOString();
        const memories = [];

        function addMemory(content, category, tags) {
            if (!content) return;
            memories.push({
                content,
                category,
                tags,
            });
        }

        if (data.name) addMemory(data.name, 'identity', ['name', 'identity']);
        if (data.profession) addMemory(data.profession, 'identity', ['profession', 'identity']);
        if (data.industry) addMemory(`Works in ${data.industry}`, 'context', ['industry', 'context']);

        if (data.skills) {
            const skillList = data.skills.split(',').map((s) => s.trim()).filter(Boolean);
            addMemory(skillList.join(', '), 'skills', ['skill', 'skills']);
        }

        if (data.tone) addMemory(data.tone, 'style', ['tone', 'style']);
        if (data.format) addMemory(data.format, 'style', ['response_style', 'style']);

        if (data.projects) {
            data.projects.split('\n').filter(Boolean).forEach((p) => {
                addMemory(p.trim(), 'projects', ['project', 'projects']);
            });
        }

        if (data.goals) {
            data.goals.split('\n').filter(Boolean).forEach((g) => {
                addMemory(g.trim(), 'goals', ['goal', 'goals']);
            });
        }

        // Save each memory
        for (const mem of memories) {
            await send(MSG.ADD_MEMORY, mem);
        }

        // Save settings with capture review preference
        const settings = await send(MSG.GET_SETTINGS);
        if (settings.settings) {
            settings.settings.observation.captureReviewEnabled = data.captureReview;
            await send(MSG.SAVE_SETTINGS, { settings: settings.settings });
        }

        // Mark onboarding done
        chrome.storage.local.set({ [CV_CONSTANTS.STORAGE_KEYS.ONBOARDING_DONE]: true });
    }

    // ──── Event Handlers ────

    document.getElementById('btn-next').addEventListener('click', async () => {
        if (currentStep < TOTAL_STEPS) {
            // If going to summary step, build summary
            if (currentStep === TOTAL_STEPS - 1) {
                const data = collectData();
                document.getElementById('ob-summary').innerHTML = buildSummary(data);
            }
            goToStep(currentStep + 1);
        } else {
            // Finish
            const data = collectData();
            await saveOnboardingData(data);
            window.close();
        }
    });

    document.getElementById('btn-skip').addEventListener('click', async () => {
        chrome.storage.local.set({ [CV_CONSTANTS.STORAGE_KEYS.ONBOARDING_DONE]: true });
        window.close();
    });

    // ──── Init ────
    showStep(1);
    updateDots();
})();
