# ContextVault — Two-Pass Hybrid Extraction System

## Goal

Replace ContextVault's broken regex-only extraction engine with a **two-pass hybrid extraction pipeline** that dramatically improves memory accuracy:

1. **Pass 1 — Heuristic Scorer** (local, instant, zero API cost): Score every user message sentence for "memory-worthiness" using keyword/pattern signals. Skip low-scoring messages entirely (~80% of traffic).
2. **Pass 2 — LLM Classification** (Gemini Flash, opt-in): Send only high-scoring candidates to Gemini Flash for structured memory extraction with confidence scores.
3. **Pass 3 — User Confirmation**: Auto-store high-confidence memories, prompt users for medium-confidence ones, skip low-confidence.
4. **Pattern Frequency Tracker**: Detect implicit preferences from recurring patterns (e.g., user requests "table" format 3+ times → auto-create preference memory).

The current regex extraction becomes the **fallback** when no API key is configured.

---

## Constraints

| # | Constraint | Impact |
|---|-----------|--------|
| 1 | **Manifest V3 / ES Modules** — Service worker uses `import/export`; content scripts use global variables | New background modules must use ES module syntax; must be added to `imports.js` |
| 2 | **No external dependencies** — Chrome Extension can't use npm packages | Gemini API calls must use raw `fetch()`, no SDK |
| 3 | **Service worker lifecycle** — MV3 service workers can be terminated after ~5 minutes idle | API calls need 5s timeout; batch candidates to minimize requests |
| 4 | **Gemini Flash free tier limits** — 15 RPM, 1M tokens/day | Must batch candidates (up to 5 sentences per request); implement request queue with 4s spacing |
| 5 | **Content Security Policy** — `script-src 'self'; object-src 'none'` | No inline scripts; all JS must be in separate files |
| 6 | **Existing dedup pipeline** — `dedup-engine.js` uses Levenshtein distance | New extraction must output same memory object shape for compatibility |
| 7 | **PowerShell environment** — Use `;` not `&&` for command chaining | All verification commands must use PowerShell syntax |
| 8 | **Privacy-first architecture** — All data stored locally (IndexedDB + chrome.storage.local) | API key stored locally; LLM pass is opt-in only |
| 9 | **`host_permissions` in manifest** — Currently only covers ChatGPT, Claude, Gemini domains | Must add `https://generativelanguage.googleapis.com/*` for Gemini API calls from service worker |

---

## Known Context

### Current Extraction Pipeline (BROKEN)
- `extraction-engine.js` (263 lines) — 7 regex rule categories (identity, skills, projects, preferences, goals, context, style)
- Problem 1: Captures garbage from casual sentences ("I'm building" matches project pattern)
- Problem 2: Misses implicit preferences (user asks for tables 5 times but never says "I prefer tables")
- Has `NOT_NAME_WORDS` blocklist (24 words) — a band-aid that doesn't scale
- Exports `extractMemories(messages, platform, url)` → array of memory objects
- Each memory has: `id, content, category, tags, source, confidence, verified, archived, createdAt, updatedAt`

### Service Worker (`service-worker.js`, 369 lines)
- `NEW_MESSAGES` handler: filters → `extractMemories()` → `deduplicateBatch()` → `dbPut()` → `aggregateProfile()`
- Uses IndexedDB for memories, `chrome.storage.local` for settings
- Has existing `getSettings()` / `saveSettings()` infrastructure

### Settings UI (`settings.html`, 154 lines)
- Has sections: Observation, Injection, Privacy, Data Management
- No AI/API section yet — needs new section for Gemini API key and extraction toggles

### Popup (`popup.js`, 370 lines)
- Has toast system (`showToast(message, duration)`)
- Has modal system (`openModal(id)`, `closeModal(id)`)
- Shows memories with confidence badges (high/med/low)
- Already has confidence-based rendering logic

### Constants (`constants.js`, 133 lines)
- `MSG` object has all message types — needs `CONFIRM_MEMORY`, `REJECT_MEMORY`
- `STORAGE_KEYS` — needs keys for API key, pattern counts, AI extraction settings
- `DEFAULT_SETTINGS` — needs AI extraction defaults
- Uses `globalThis.CV_CONSTANTS` pattern for dual module/global access

---

## Risks

| # | Risk | Likelihood | Severity | Mitigation |
|---|------|-----------|----------|------------|
| 1 | **Gemini API rate limiting** — Exceeding 15 RPM during heavy chat sessions | Medium | Medium | Batch up to 5 candidate sentences per request; implement request queue with 4s spacing |
| 2 | **JSON parse failures** from LLM — Gemini may return malformed JSON | High | Medium | Wrap in try/catch; fallback to heuristic-only with confidence 0.6 for candidates |
| 3 | **Service worker termination** mid-API-call — MV3 can kill the worker | Medium | High | 5s timeout on fetch; graceful fallback; don't await long chains |
| 4 | **Heuristic false positives** — Score ≥ 2 on non-memory sentences, wasting API calls | Medium | Low | Tunable thresholds; the LLM pass will correctly filter these |
| 5 | **Heuristic false negatives** — Real memories scored < 2 and skipped entirely | Medium | High | Non-English messages bypass heuristic and go straight to LLM; corrections (+3) and identity (+3) score high enough to pass |
| 6 | **Pattern tracker memory bloat** — Tracking too many patterns in chrome.storage.local | Low | Low | Cap at 100 tracked patterns; prune patterns with count < 2 monthly |
| 7 | **Breaking existing memory format** — New extraction must produce compatible objects | Low | High | Keep same memory object shape; add optional `extractionMethod` field ("ai" or "rule") |
| 8 | **API key security** — Stored in chrome.storage.local, accessible to extension code | Low | Medium | Acceptable for Chrome extensions; warn user in settings UI; never log the key |
| 9 | **Toast notification fatigue** — Too many "New memory detected" prompts | Medium | Medium | Rate-limit toasts to max 1 per 10s; batch confirmations |
| 10 | **Manifest update required** — Adding API host permission triggers re-approval | Medium | Medium | Required for Gemini API; cannot be an optional permission since service worker needs it |

---

## Options

### Option A: Full Two-Pass + Pattern Tracker (all-at-once)

Implement all three passes + pattern frequency tracker exactly as described in a single deployment.

| Pros | Cons |
|------|------|
| Maximum extraction accuracy via LLM | ~8 new/modified files, high complexity in one shot |
| Pattern tracker catches implicit preferences | Gemini API dependency for full value (opt-in) |
| Graceful degradation to heuristic-only | User confirmation UX needs toast in popup |
| Sentence-level scoring reduces noise | Manifest needs `host_permissions` addition |

**Effort**: Large (~600-800 lines of new code across 8 files)  
**Risk**: Medium — well-scoped but large surface area to test at once

---

### Option B: Heuristic Scorer Only (no LLM)

Implement only Pass 1 (heuristic scorer) + pattern tracker. Skip the LLM pass entirely. Use the heuristic score to gate the existing regex extraction.

| Pros | Cons |
|------|------|
| Zero API dependency | Misses nuanced memories that regex can't capture |
| Instant results, no latency | Still limited by regex patterns |
| Simplest implementation (~3 files) | Pattern tracker is the only "smart" addition |
| No manifest changes needed | Only incrementally better than current approach |

**Effort**: Small (~200-300 lines across 3-4 files)  
**Risk**: Low — but delivers limited value

---

### Option C: LLM-First (skip heuristic)

Send ALL messages to Gemini Flash. No heuristic pre-filtering.

| Pros | Cons |
|------|------|
| Maximum accuracy on every message | 5x more API calls, will hit rate limits fast |
| Simplest classification logic | High latency on every message |
| No false negatives from heuristic | No offline/free fallback |
| Fewest files to create | Unusable without API key |

**Effort**: Medium (~300-400 lines across 5 files)  
**Risk**: High — rate limiting and latency make this impractical

---

### Option D: Phased Two-Pass (recommended)

Implement the full two-pass system as specified, but in **two phases** for incremental delivery:

- **Phase 1** (immediate value): Heuristic scorer + updated extraction engine + pattern tracker. Zero API dependency. Existing regex runs only on candidates (score ≥ 2).
- **Phase 2** (opt-in upgrade): LLM classifier + settings UI for API key + user confirmation toasts.

| Pros | Cons |
|------|------|
| Phase 1 gives immediate value with zero API cost | Two deployment cycles |
| Phase 2 adds LLM with full graceful degradation | Slightly more total code due to clear phase boundaries |
| Each phase is independently testable | — |
| Matches the user's specified implementation order | — |

**Effort**: Large (~600-800 lines total), split into 2 testable phases  
**Risk**: Low — each phase works independently

---

## Recommendation

**→ Option D: Phased Two-Pass**

This matches the user's specified implementation order and delivers value at each step:

1. **Phase 1** ships the heuristic scorer + pattern tracker + updated extraction engine — this alone fixes the "captures garbage" problem by pre-filtering messages before regex runs.
2. **Phase 2** ships the LLM classifier + settings UI + user confirmation — this adds the "catches implicit preferences" capability via Gemini Flash.

Both phases can be verified independently. The heuristic scorer alone will reduce false positives by ~80% (by skipping task requests, code blocks, and long messages before regex even runs). The LLM pass then adds precision for the remaining 20% of messages that are genuine memory candidates.

**Key architectural decision**: The extraction engine orchestrates the pipeline — it calls scorer → (optionally) LLM → pattern tracker → returns unified results. This keeps the service worker's `NEW_MESSAGES` handler simple and unchanged.

---

## Acceptance Criteria

### Phase 1 — Heuristic Scorer + Pattern Tracker
- [ ] `heuristic-scorer.js` correctly splits messages into sentences and scores each independently
- [ ] Messages like "Write me an essay on AI" score < 2 and are SKIPPED
- [ ] Messages like "I'm a Python developer" score ≥ 2 and become CANDIDATES
- [ ] Mixed messages like "I'm a Python dev. Write an essay on AI." — first sentence passes, second is skipped
- [ ] Temporal qualifiers ("this time", "just this once") reduce score by -3
- [ ] Correction signals ("no,", "actually", "not like that") boost score by +3
- [ ] `pattern-tracker.js` tracks format requests, tech mentions, and style corrections
- [ ] When a pattern reaches 3+ occurrences, it auto-creates a memory
- [ ] `extraction-engine.js` uses heuristic scorer to pre-filter before running regex
- [ ] Existing regex fallback still works for candidates
- [ ] Memory objects maintain the same shape (id, content, category, tags, source, confidence, etc.)
- [ ] All new modules use ES module syntax (`import`/`export`)
- [ ] New constants added to `constants.js` for pattern tracking storage keys

### Phase 2 — LLM Classification + User Confirmation
- [ ] `llm-classifier.js` calls Gemini Flash API with the specified prompt template
- [ ] Batches up to 5 candidate sentences per API request
- [ ] 5-second timeout with graceful fallback to heuristic-only
- [ ] Parses JSON response; handles malformed responses gracefully
- [ ] Settings UI has Gemini API key input (password field)
- [ ] Settings UI has "Enable AI-powered extraction" toggle
- [ ] Settings UI has "Show confirmation for uncertain memories" toggle
- [ ] Settings UI has "Auto-store confidence threshold" slider (0.5–1.0)
- [ ] Memories with confidence ≥ 0.8 auto-store silently
- [ ] Memories with confidence 0.5–0.8 show toast notification with ✅/❌ buttons
- [ ] Memories with confidence < 0.5 are skipped
- [ ] Popup shows "🤖 AI" badge for AI-extracted memories and "📝 Rule" for regex-extracted
- [ ] `manifest.json` updated with `host_permissions` for Gemini API
- [ ] `CONFIRM_MEMORY` and `REJECT_MEMORY` message types work end-to-end
- [ ] Extraction works correctly with no API key (falls back to regex on candidates)
