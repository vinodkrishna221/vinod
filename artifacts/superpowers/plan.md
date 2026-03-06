# ContextVault — Two-Pass Hybrid Extraction System — Implementation Plan

## Goal

Replace the broken regex-only extraction engine with a two-pass hybrid pipeline (heuristic scorer → LLM classifier) plus a pattern frequency tracker. Phased delivery: Phase 1 (heuristic + patterns, zero API) → Phase 2 (LLM + settings UI + confirmation toast).

## Assumptions

1. The user's approved brainstorm (Option D: Phased Two-Pass) is the spec.
2. All new background modules use ES module syntax (`import`/`export`).
3. Constants must be mirrored in **both** `shared/constants.js` (global) and `background/imports.js` (ES module).
4. The memory object shape (`id, content, category, tags, source, confidence, verified, archived, createdAt, updatedAt`) must be preserved. An optional `extractionMethod` field (`"ai"` | `"rule"` | `"pattern"`) is added.
5. No npm dependencies — all API calls use raw `fetch()`.
6. The existing regex extraction in `extraction-engine.js` becomes the fallback for when no API key is present.
7. No existing test framework — verification will use a standalone Node.js test script + manual Chrome extension testing.

---

## Plan

---

### Step 1: Add New Constants & Storage Keys

**Files**: `shared/constants.js`, `background/imports.js`

**Change**:
- Add to `MSG`: `CONFIRM_MEMORY`, `REJECT_MEMORY`
- Add to `STORAGE_KEYS`: `GEMINI_API_KEY: 'cv_gemini_api_key'`, `PATTERN_COUNTS: 'cv_pattern_counts'`, `AI_SETTINGS: 'cv_ai_settings'`
- Add `DEFAULT_AI_SETTINGS` object:
  ```js
  DEFAULT_AI_SETTINGS: {
      enabled: false,
      showConfirmation: true,
      autoStoreThreshold: 0.8,
  }
  ```
- Mirror all additions identically in `background/imports.js`

**Verify**:
```powershell
# Ensure both files define CONFIRM_MEMORY, REJECT_MEMORY, and AI_SETTINGS
Select-String -Path "d:\mlmodel\contextvault\shared\constants.js" -Pattern "CONFIRM_MEMORY"
Select-String -Path "d:\mlmodel\contextvault\background\imports.js" -Pattern "CONFIRM_MEMORY"
Select-String -Path "d:\mlmodel\contextvault\shared\constants.js" -Pattern "GEMINI_API_KEY"
Select-String -Path "d:\mlmodel\contextvault\background\imports.js" -Pattern "GEMINI_API_KEY"
```

---

### Step 2: Create `heuristic-scorer.js`

**Files**: `background/heuristic-scorer.js` [NEW]

**Change**:
Create the heuristic scoring module with:
- `splitSentences(message)` — splits on `.?!` while respecting abbreviations and code blocks
- `scoreSentence(sentence)` — applies positive/negative signal rules, returns `{ score, signals[] }`
- `scoreMessage(message)` — splits message, scores each sentence, returns `{ score, signals[], sentences[] }` where sentences includes each sentence with its individual score, and `candidateSentences` (score ≥ 2)

Positive signals (per the spec):
- Contains "always"/"never"/"prefer"/"I like"/"don't ever" → +3
- Contains "I am"/"I'm a"/"my name is"/"I work at" → +3
- Starts with "no,"/"not like that"/"instead"/"actually" → +3 (corrections)
- Contains format instructions ("in table"/"as bullet points"/"in JSON"/"use markdown") → +2
- Short message < 50 chars with instruction tone → +2
- Contains "please use"/"keep it"/"make it" → +1

Negative signals:
- Starts with "Write"/"Create"/"Generate"/"Make me a"/"Draft" → -3
- Contains "essay"/"paragraph"/"article"/"story"/"letter" → -3
- Contains code blocks (```) → -2
- Long message > 500 chars → -2
- Contains "explain"/"what is"/"how does"/"how to" → -1
- Contains file paths, URLs → -1
- Contains "this time"/"for now"/"just this once" → -3 (temporal)

Strip markdown/code blocks before scoring (reuse `stripMarkdownForExtraction` logic).

**Verify**:
```powershell
# Create a quick Node.js test script to validate scoring
node -e "
import('./d:/mlmodel/contextvault/background/heuristic-scorer.js').then(m => {
  const tests = [
    ['I am a Python developer', true],
    ['Write me an essay on AI', false],
    ['I prefer tables over bullet points', true],
    ['What is machine learning?', false],
    ['No, make it shorter please', true],
    ['Just this once, use formal tone', false],
  ];
  let pass = 0;
  tests.forEach(([msg, shouldPass]) => {
    const r = m.scoreMessage(msg);
    const passed = shouldPass ? r.candidateSentences.length > 0 : r.candidateSentences.length === 0;
    console.log(passed ? 'PASS' : 'FAIL', '|', msg, '| score:', r.score, '| candidates:', r.candidateSentences.length);
    if (passed) pass++;
  });
  console.log(pass + '/' + tests.length + ' tests passed');
}).catch(e => console.error(e));
"
```

---

### Step 3: Create `pattern-tracker.js`

**Files**: `background/pattern-tracker.js` [NEW]

**Change**:
Create the pattern frequency tracker with:
- `trackPatterns(message)` — scans message for known trackable patterns and increments counts in chrome.storage.local
- `getNewPatternMemories()` → returns array of memory objects for patterns that crossed the threshold (3+ occurrences)
- `resetPatternCount(patternKey)` — resets a specific pattern after promoting to memory

Tracked patterns:
- **Format requests**: "table", "bullet points", "numbered list", "JSON", "markdown", "code block", "step by step"
- **Tech mentions**: scans for programming language/framework names (Python, JavaScript, React, TypeScript, etc.)
- **Style corrections**: "shorter", "longer", "more detail", "less detail", "simpler", "more formal", "more casual"

Storage: uses `chrome.storage.local` with key `cv_pattern_counts` — value is `{ "table_format": { count: 4, lastSeen: "2026-03-04T..." }, ... }`

Auto-generated memories use category mappings:
- Format → `style`
- Tech → `skills`
- Style corrections → `preferences`

**Verify**:
```powershell
# Verify file exists and exports expected functions
Select-String -Path "d:\mlmodel\contextvault\background\pattern-tracker.js" -Pattern "export.*function"
```

---

### Step 4: Refactor `extraction-engine.js` to Hybrid Pipeline

**Files**: `background/extraction-engine.js` [MODIFY]

**Change**:
- Add imports: `import { scoreMessage } from './heuristic-scorer.js';` and `import { trackPatterns } from './pattern-tracker.js';`
- Keep all existing `EXTRACTION_RULES`, `NOT_NAME_WORDS`, regex patterns, and helper functions
- Rename current `extractMemories` → `extractMemoriesRegex` (internal only)
- Create new `extractMemories(userMessages, platform, conversationUrl)` — the hybrid orchestrator:
  1. For each message: call `scoreMessage()` to get candidate sentences
  2. Run `extractMemoriesRegex()` only on candidate sentences (not all messages)
  3. Call `trackPatterns()` for every message (regardless of score)
  4. Merge regex-extracted memories + pattern-promoted memories
  5. Tag regex memories with `extractionMethod: 'rule'` and pattern memories with `extractionMethod: 'pattern'`
  6. Return combined array
- Export the new `extractMemories` as the default (same function signature — backwards compatible)
- Also export `extractMemoriesRegex` for direct use by LLM fallback in Phase 2

**Verify**:
```powershell
# Verify imports are correct
Select-String -Path "d:\mlmodel\contextvault\background\extraction-engine.js" -Pattern "import.*heuristic"
Select-String -Path "d:\mlmodel\contextvault\background\extraction-engine.js" -Pattern "import.*pattern-tracker"
# Verify both functions are exported
Select-String -Path "d:\mlmodel\contextvault\background\extraction-engine.js" -Pattern "export function extractMemories"
```

---

### Step 5: Create `llm-classifier.js`

**Files**: `background/llm-classifier.js` [NEW]

**Change**:
Create the Gemini Flash LLM classifier module:
- `classifyMemories(candidates, existingMemories, apiKey)` → `{ memories[], skipped[] }`
- Builds the prompt as specified in the brainstorm (memory classifier prompt with categories, DO NOT store rules)
- Includes existing memories for dedup context (summary, not full objects)
- Calls `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent` via `fetch()`
- 5-second `AbortController` timeout
- Parses JSON from response text (handles markdown code fences around JSON)
- On any failure (network, parse, timeout): returns candidates as fallback memories with confidence 0.6
- Batches: accepts up to 5 candidate sentences per call
- Returns memory objects matching the existing shape + `extractionMethod: 'ai'`

**Verify**:
```powershell
# Verify file exists and exports classifyMemories
Select-String -Path "d:\mlmodel\contextvault\background\llm-classifier.js" -Pattern "export.*classifyMemories"
# Verify it uses the correct API endpoint
Select-String -Path "d:\mlmodel\contextvault\background\llm-classifier.js" -Pattern "generativelanguage.googleapis.com"
# Verify timeout is implemented
Select-String -Path "d:\mlmodel\contextvault\background\llm-classifier.js" -Pattern "AbortController"
```

---

### Step 6: Wire LLM into `extraction-engine.js`

**Files**: `background/extraction-engine.js` [MODIFY]

**Change**:
- Add import: `import { classifyMemories } from './llm-classifier.js';`
- Update the hybrid `extractMemories` to accept an optional `options` parameter: `extractMemories(userMessages, platform, conversationUrl, options = {})`
  - `options.apiKey` — Gemini API key (if available)
  - `options.aiEnabled` — whether AI extraction is on
  - `options.autoStoreThreshold` — confidence threshold for auto-store
- Inside the orchestrator:
  1. Score all messages (existing)
  2. If `apiKey` exists AND `aiEnabled` is true: call `classifyMemories(candidateSentences, existingMemories, apiKey)`
  3. Merge AI-classified memories with pattern-promoted memories
  4. If no API key: fall back to regex on candidates (existing behavior)
  5. Return combined results with confidence values and `extractionMethod` tags
- Update the `NEW_MESSAGES` handler call-site in `service-worker.js` to pass `options` from settings

**Verify**:
```powershell
# Verify import added
Select-String -Path "d:\mlmodel\contextvault\background\extraction-engine.js" -Pattern "import.*llm-classifier"
# Verify options parameter
Select-String -Path "d:\mlmodel\contextvault\background\extraction-engine.js" -Pattern "options.*apiKey"
```

---

### Step 7: Update `service-worker.js` for Hybrid Pipeline

**Files**: `background/service-worker.js` [MODIFY]

**Change**:
- In the `NEW_MESSAGES` handler:
  - Read AI settings: `const aiSettings = await getAISettings();`
  - Read API key from `chrome.storage.local` using `CV_CONSTANTS.STORAGE_KEYS.GEMINI_API_KEY`
  - Pass `options` to `extractMemories()`: `{ apiKey, aiEnabled: aiSettings.enabled, autoStoreThreshold: aiSettings.autoStoreThreshold }`
  - After extraction: split results by confidence:
    - `confidence >= autoStoreThreshold` → store directly (existing flow)
    - `0.5 <= confidence < autoStoreThreshold` AND `aiSettings.showConfirmation` → queue for confirmation (store in `chrome.storage.local` as pending)
    - `confidence < 0.5` → skip
- Add new message handlers:
  - `CONFIRM_MEMORY` → move pending memory to IndexedDB
  - `REJECT_MEMORY` → remove from pending queue
- Add `getAISettings()` helper (reads from chrome.storage.local, merges with defaults)

**Verify**:
```powershell
# Verify new message handlers
Select-String -Path "d:\mlmodel\contextvault\background\service-worker.js" -Pattern "CONFIRM_MEMORY"
Select-String -Path "d:\mlmodel\contextvault\background\service-worker.js" -Pattern "REJECT_MEMORY"
# Verify AI settings reading
Select-String -Path "d:\mlmodel\contextvault\background\service-worker.js" -Pattern "getAISettings"
```

---

### Step 8: Update `manifest.json` Host Permissions

**Files**: `manifest.json` [MODIFY]

**Change**:
- Add `"https://generativelanguage.googleapis.com/*"` to the `host_permissions` array

**Verify**:
```powershell
Select-String -Path "d:\mlmodel\contextvault\manifest.json" -Pattern "generativelanguage"
```

---

### Step 9: Add AI Extraction Settings UI

**Files**: `settings/settings.html` [MODIFY], `settings/settings.js` [MODIFY]

**Change in `settings.html`**:
- Add a new section between "Injection" and "Privacy":
  ```
  🤖 AI Extraction
  ├── Gemini API Key (password input, id="set-gemini-api-key")
  ├── Enable AI-powered extraction (toggle, id="set-ai-enabled")
  ├── Show confirmation for uncertain memories (toggle, id="set-ai-confirmation")
  └── Auto-store confidence threshold (range slider 0.5–1.0, id="set-ai-threshold")
  ```
- Add a small help text: "Get a free API key from Google AI Studio"

**Change in `settings.js`**:
- In `loadSettings()`: read API key from `chrome.storage.local` via `GEMINI_API_KEY` key; read AI settings from `AI_SETTINGS` key; populate the new UI fields
- In `collectSettings()`: include the AI settings in the collected object
- In save handler: save API key separately to `chrome.storage.local` (not in the main settings blob); save AI settings to `AI_SETTINGS` key
- Wire up change detection for the new inputs

**Verify**:
```powershell
# Verify new HTML elements
Select-String -Path "d:\mlmodel\contextvault\settings\settings.html" -Pattern "set-gemini-api-key"
Select-String -Path "d:\mlmodel\contextvault\settings\settings.html" -Pattern "set-ai-enabled"
Select-String -Path "d:\mlmodel\contextvault\settings\settings.html" -Pattern "set-ai-threshold"
# Verify JS handles the new fields
Select-String -Path "d:\mlmodel\contextvault\settings\settings.js" -Pattern "gemini-api-key"
Select-String -Path "d:\mlmodel\contextvault\settings\settings.js" -Pattern "ai-enabled"
```

---

### Step 10: Add Confirmation Toast & AI Badge in Popup

**Files**: `popup/popup.html` [MODIFY], `popup/popup.js` [MODIFY], `popup/popup.css` [MODIFY]

**Change in `popup.html`**:
- Add a confirmation toast element after the existing toast:
  ```html
  <div id="confirm-toast" class="cv-confirm-toast" style="display:none">
      <span id="confirm-toast-message"></span>
      <div class="cv-confirm-actions">
          <button id="btn-confirm-yes" class="cv-btn-sm cv-btn-primary">✅ Save</button>
          <button id="btn-confirm-no" class="cv-btn-sm cv-btn-ghost">❌ Skip</button>
      </div>
  </div>
  ```

**Change in `popup.js`**:
- On popup load: check for pending confirmations in `chrome.storage.local`
- Show confirmation toast for first pending memory
- Wire `btn-confirm-yes` → send `CONFIRM_MEMORY` message → advance to next pending
- Wire `btn-confirm-no` → send `REJECT_MEMORY` message → advance to next pending
- In `renderMemories()`: show `extractionMethod` badge:
  - `"ai"` → `🤖 AI`
  - `"rule"` → `📝 Rule`
  - `"pattern"` → `🔄 Pattern`
  - (no field) → no badge (legacy memories)

**Change in `popup.css`**:
- Style `.cv-confirm-toast` — fixed bottom bar with slide-up animation, memory content preview, and confirm/reject buttons
- Style `.cv-extraction-badge` — small pill badge next to the confidence badge

**Verify**:
```powershell
# Verify confirmation toast HTML
Select-String -Path "d:\mlmodel\contextvault\popup\popup.html" -Pattern "confirm-toast"
# Verify JS handlers
Select-String -Path "d:\mlmodel\contextvault\popup\popup.js" -Pattern "CONFIRM_MEMORY"
Select-String -Path "d:\mlmodel\contextvault\popup\popup.js" -Pattern "REJECT_MEMORY"
Select-String -Path "d:\mlmodel\contextvault\popup\popup.js" -Pattern "extractionMethod"
# Verify CSS
Select-String -Path "d:\mlmodel\contextvault\popup\popup.css" -Pattern "cv-confirm-toast"
```

---

## Risks & Mitigations

| Risk | Mitigation |
|------|-----------|
| **Gemini API returns malformed JSON** | `llm-classifier.js` wraps parse in try/catch; strips markdown fences; falls back to heuristic with confidence 0.6 |
| **Service worker killed during API call** | 5s `AbortController` timeout; extraction results are atomic (no partial state) |
| **Heuristic false negatives skip valid memories** | Threshold of 2 is intentionally low; corrections/identity get +3; regex fallback still runs on candidates |
| **Constants out of sync between `constants.js` and `imports.js`** | Step 1 explicitly requires mirroring; verification checks both files |
| **Breaking change to memory object shape** | `extractionMethod` is optional; existing code doesn't read it; dedup/profile/export all ignore unknown fields |
| **Rate limiting on Gemini API** | Batch up to 5 sentences per request; service worker processes one `NEW_MESSAGES` at a time naturally |

## Rollback Plan

1. **Per-step rollback**: Each step is independently revertable via `git checkout -- <file(s)>`
2. **Full rollback**: `git stash` or revert to the commit before Step 1
3. **Feature toggle**: AI extraction is gated by `aiSettings.enabled` (defaults to `false`). Even with all code deployed, the old regex-only path runs unless the user explicitly enables AI extraction and provides an API key.
4. **Heuristic scorer**: If the scorer causes issues, it can be bypassed by setting the threshold to 0 (all messages become candidates → same as old behavior).
