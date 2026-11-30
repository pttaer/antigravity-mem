# Project Memory: Antigravity Memory (`antigravity-mem`)

## Architecture & Implementation Status

### Complete Lifecycle Hook & Daemon System
1. **Worker Daemon (`src/worker/daemon.ts`)**:
   - Persistent Node HTTP/SSE server running on `127.0.0.1:37788` (configurable via `ANTIGRAVITY_MEM_PORT`).
   - Responds to hook requests in `<15ms` by offloading compression and summarization to an async background queue.
   - Streams live events (sessions, observations, summaries, stats) to the real-time web dashboard via Server-Sent Events (`/api/stream`).
2. **Hook Runner (`src/cli/hook-runner.ts`)**:
   - Lightweight, standalone client invoked by Antigravity IDE/CLI hooks (`antigravity-mem hook <event>`).
   - Automatically detects if the worker daemon is running; if not, spawns it detached and retries seamlessly.
   - Provides safe fallback responses if the daemon ever fails, ensuring the IDE loop is never hung.
3. **Lifecycle Hooks Configuration (`src/cli/init.ts`)**:
   - Safely emits `hooks.json` in `~/.gemini/config/hooks.json` — the only location `hooks.md` documents (Global or per-workspace `.agents/hooks.json`; no per-IDE hooks.json path exists, unlike `mcp_config.json`).
   - `merge: true` preserves any pre-existing hooks (such as `claude-mem`) without modification.
   - Configures `PreInvocation`, `PreToolUse`, `PostToolUse`, `PostInvocation`, and `Stop`.
   - IDE `mcp_config.json` writes are `chmod 600`'d (best-effort, POSIX only) since they hold a plaintext `GEMINI_API_KEY`.
4. **Automated Memory Cycle**:
   - `PreInvocation`: Injects formatted prior-session context into the model's prompt via `injectSteps` without requiring model tool cooperation.
   - `PreToolUse` & `PostToolUse`: Automatically captures every tool call (name, arguments, outputs) into the SQLite `observations` table.
   - `Stop`: Unconditionally triggers session summarization in the background on session completion (`model_stop` / `fullyIdle`).
5. **Hardened Summarizer (`src/gemini/summarizer.ts`)**:
   - Extracts both compressed observations and pending/raw observations.
   - Enforces quality checks (`MIN_SUMMARY_LENGTH = 200`), retries with targeted prompts, and applies deterministic file/action enrichment on short summaries.
   - Best-effort structured summary (`summary_json`: filesChanged/investigated/learned/openItems) stored alongside the prose summary; never fails the session over a parse error.
6. **Gemini Client Resilience (`src/gemini/client.ts`)**:
   - Shared backoff helper (5s, 30s) for rate-limit errors, used by both compression and summarization calls instead of duplicated one-shot 60s retries.
6. **Ranked Retrieval Layer (`src/core/database.ts` & `src/core/context-manager.ts`)**:
   - Blends FTS5 BM25 keyword matching with exponential recency decay ($\exp(-\lambda \times \Delta t)$) across sessions, notes, and observations.
7. **Antigravity Memory Viewer (`web/viewer.html`, `web/viewer-bundle.js`, `web/tv.html`)**:
   - Replicated the complete `claude-mem viewer` experience at `http://127.0.0.1:37788/` (and `/tv` for Observation TV).
   - Features: Project switcher, light/dark theme toggle, real-time SSE stream (`/stream`), live observation cards with badges (`completed`, `investigated`, `learned`, `next-steps`, `change`, `discovery`), collapsible tool inputs/outputs, file read/modified badges, summary cards, search filter, and settings modal.
   - Daemon endpoints: `/api/projects`, `/api/observations`, `/api/summaries`, `/api/prompts`, `/api/stats`, `/api/settings`, `/api/processing-status`, `/api/context/preview`, `/api/logs`, and `/stream`.
8. **Manual / Debug MCP Tools (`src/mcp/server.ts`)**:
   - 12 MCP tools registered (9 original tools + 3 layered retrieval tools).
9. **Layered Retrieval Architecture (`searchIndex` -> `getTimeline` -> `getObservationsByIds`)**:
   - Three-stage progressive disclosure API matching claude-mem's search -> timeline -> get_observations pattern:
     - `memory_search_index`: Step 1 lightweight index returning entity-level IDs (`obs_...`, `note_...`, `sess_...`), types, titles, and snippets (truncated to 150 chars). Uses shared BM25 + recency score (`scoreMatch`).
     - `memory_timeline`: Step 2 observation timeline windowing around an anchor observation ID.
     - `memory_get_observations`: Step 3 batch retrieval of full observation payloads for chosen IDs.

## UI/UX Backlog

### P0 - Critical Usability & Fatal Errors
1. **[CRITICAL BUG] Console Drawer Fatal Crash on Open**:
   - `/api/logs` returns JSON `{ logs: string[], count: number }` where `logs` is an array. The viewer bundle component `i1` executes `l.split('\n')` expecting a single newline-separated string, throwing `TypeError: l.split is not a function` and triggering the React error boundary ("Something went wrong").
   - Fix: Return `{ logs: this.logBuffer.join('\n'), count: this.logBuffer.length }` in `daemon.ts`.
2. **[PARSING] Console Log Level & Component Extraction**:
   - In `daemon.ts`, `this.log(comp, msg)` writes `[timestamp] [component] message`. The viewer regex `$S` expects `[TIMESTAMP] [LEVEL] [COMPONENT] [CORRELATION] message`. Because the level tag is absent, every line falls back to `raw`, preventing filtering by DEBUG/INFO/WARN/ERROR and component chips.
   - Fix: Format logs with explicit level: `[${timestamp}] [${lvl}] [${comp}] ${message}`.

### P1 - Layout & Visual Distinction
3. **[WIDESCREEN] Fluid Responsive Viewport**:
   - `.feed-content` is hardcoded to `max-width: 650px`, wasting 65%+ of 1080p and 1440p displays with vast empty gutters.
   - Fix: Upgrade `.feed-content` to `max-width: min(1200px, 94vw); width: 100%;` with clean card grid styling and readable text measure.
4. **[BRANDING] Native Antigravity Platform Source Pill**:
   - Platform sources `claude`, `codex`, and `cursor` have distinctive pill colors, but `antigravity` source has no CSS rule and renders unstyled with a transparent border.
   - Fix: Add `.source-antigravity` with vibrant gradient purple/cyan styling (`#8b5cf6`, `#06b6d4`).
5. **[SCROLL] Permanent Scrollbar Track Elimination**:
   - `.feed` has `overflow-y: scroll`, forcing an unnecessary scrollbar on short pages.
   - Fix: Change to `overflow-y: auto; scrollbar-gutter: stable;`.
6. **[CARD POLISH] Card Depth & Glassmorphism Tokens**:
   - Add subtle top accent borders, elevated box shadows on hover (`0 8px 24px rgba(0,0,0,0.12)`), smooth micro-interactions, and refined typography.

### P2 - Features & Navigation
### 1. Antigravity Memory Viewer (`web/viewer.html`, `web/viewer-bundle.js`)
- Preserves the exact, simple `claude-mem viewer` architecture on `http://127.0.0.1:37788/`.
- Clean single-page feed with Antigravity branding:
  - Header: Orbital atom logomark (`antigravity-logomark.svg`), logo text "antigravity-mem", project dropdown, theme toggle (light/dark/system), welcome button, and settings modal.
  - Social clutter, trial promo banners, and external widgets removed.
  - Native `.source-antigravity` badge.
  - Standard feed of tool observations and session summaries.
- Zero extraneous pages (no separate TV, no secondary dashboards, no injected DOM toolbars).


## Implemented Feature: Dashboard Workspace Dropdown & Structured Summary Cards (COMPLETED)
- **Interactive Workspace Selector**: Replaced static auto-detected label with an interactive `<select id="project-filter">` populated dynamically from `/api/projects`. Allows switching between `🌐 All Workspaces` and specific tracked projects, automatically reloading sessions and ranked search.
- **Visual Structured Metadata Badges**: Parsed `s.summary_json` in `web/ui.html` to render visual chips for Changed Files (`📄 file.ts`), Key Decisions (`💡 decision`), and Open Items (`📌 task`) directly inside session cards.
- **Real-Time Event Stream Controls**: Added interactive filter pills (`All`, `Tools`, `Summaries`, `Tokens`) and a 1-click `✕` clear action to the Live Dashboard event timeline.
- **Fallback Polling**: Added 15s background polling for stats and sessions in case SSE disconnects or stalls.

## Implemented Fixes: Branding, Real Settings, and Agy Resilience (COMPLETED)
- **Branding & License Compliance**: Deleted orphaned `claude-mem-*.webp/png` files, rebranded remaining bundle strings and localStorage keys to `antigravity-mem`, purged promotional links, and added `NOTICE` + `THIRD_PARTY_LICENSES/claude-mem-APACHE-2.0.LICENSE`.
- **Real Persistent Settings**: Replaced fake mock `/api/settings` with `src/core/settings-store.ts` managing `recentLimit` persisted to `~/.antigravity-mem/settings.json`, dynamically wired into `ContextManager.buildContext` for both `/context` and `PreInvocation` hooks.
- **Agy Retry & Stranded Session Resilience**: Added 1-retry with 3s backoff to `viaAgyOrThrow` in `src/gemini/client.ts`. Updated `src/gemini/summarizer.ts` so `summarize()` catches model failures and falls back to deterministic enrichment (`enrichShortSummary`) before calling `endSession(sessionId, summary, 'summarized')`, guaranteeing sessions never remain stuck in `active` status.

## Implemented Skill: mem-search Skill (COMPLETED)
- **Skill Definition (`skills/mem-search/SKILL.md`)**: Teaches the agent to use the three-stage layered retrieval MCP tools (`memory_search_index` → `memory_timeline` → `memory_get_observations`).
- **Auto-Installer (`src/cli/init.ts`)**: `installSkills()` copies bundled skills to Antigravity's global skills root (`~/.gemini/config/skills/mem-search/SKILL.md`), wired into `antigravity-mem init`.
- **Packaging (`package.json`)**: Included `"skills/**/*"` in the npm package payload.

## Verification
- Unit test suite: `test/test-memory.ts` (100% passing).
- Build: `npm run build` (0 TypeScript errors).
- Skill installation verified at `~/.gemini/config/skills/mem-search/SKILL.md`.

