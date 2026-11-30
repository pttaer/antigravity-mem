# mem-search Skill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a `mem-search` skill (`/mem-search`) that teaches the agent to use the layered-retrieval MCP tools (`memory_search_index` → `memory_timeline` → `memory_get_observations`) already built, installed automatically by `antigravity-mem init` alongside the existing hooks.json/MCP config writes.

**Architecture:** One static `SKILL.md` file, packaged inside the `antigravity-memory` npm package under `skills/mem-search/`, copied verbatim into Antigravity's verified global skills root (`~/.gemini/config/skills/mem-search/SKILL.md`) by a new function in `src/cli/init.ts`, called from `runInit()` the same way `writeHooksConfig`/`writeIdeConfig` already are.

**Tech Stack:** No new dependency — plain `fs` copy, same pattern as the existing hooks.json writer.

**Spec:** This plan's design rationale is the conversation preceding it — the `SKILL.md` format and the global skills root were verified directly against `C:\Users\Dell\.gemini\antigravity-cli\builtin\skills\agy-customizations\docs\skills.md` and the real, populated `~/.gemini/config/skills/` directory, not assumed from Claude Code's convention.

## Global Constraints

- **Verified skill format** (from `skills.md`, not guessed): a directory `skills/<name>/` containing a required `SKILL.md` with YAML frontmatter (`name`, `description` — both required), markdown body below. Optional `scripts/`, `examples/`, `resources/`, `references/` subdirectories — not needed for this skill.
- **Verified global install location**: `~/.gemini/config/` is a real, documented, global "customization root" (per `json_configs.md` line 8-9), and `~/.gemini/config/skills/` already exists on this machine populated with other real skills — confirms this is the correct global path, matching the precedent already set by this project's own `~/.gemini/config/hooks.json` install.
- **No merge-safety logic needed** (unlike `hooks.json`) — each skill owns its own subdirectory; installing `skills/mem-search/` cannot collide with or overwrite any other tool's skill directory. A plain recursive-copy-if-missing-or-changed is sufficient; there is no shared file to merge into.
- **The skill only references tools that exist**: `memory_search_index`, `memory_timeline`, `memory_get_observations` (added in the layered-retrieval plan) and the pre-existing `memory_list_sessions`. Do not reference any tool or capability not already built.
- **Follow existing test convention** — this is a static file + a copy function; no `assert`-based test applies (nothing computed, nothing to assert against). Verification is a manual round-trip: run `init`, read the file back from its installed location, confirm the frontmatter is valid.

---

### Task 1: `mem-search` skill content + automatic install

**Files:**
- Create: `skills/mem-search/SKILL.md`
- Modify: `src/cli/init.ts`
- Modify: `package.json`

**Interfaces:**
- Produces: `installSkills(): void` in `src/cli/init.ts`, called from `runInit()`
- Consumes (existing): the `pkgRoot`-relative-path pattern already established by `resolveHookCommand` in the same file (`path.join(__dirname, '..', '..')` from the compiled `dist/cli/init.js` resolves to the package root regardless of dev/prod invocation)

- [ ] **Step 1: Write the skill content**

Create `skills/mem-search/SKILL.md`:

```markdown
---
name: mem-search
description: >-
  Search antigravity-memory's persistent cross-session memory (past
  sessions, notes, and captured tool observations) for this project. Use
  when the user asks "did we already do this?", "how did we solve X
  before?", "what did we decide about Y?", or wants to recall past work
  instead of re-reading code or re-deriving a decision already made in an
  earlier session.
---

# Memory Search

Search past sessions, notes, and captured observations using
antigravity-memory's layered retrieval MCP tools — cheap index first,
expand only what's actually needed.

## Steps

1.  **Search the index.** Call `memory_search_index` with the user's query
    (and `projectPath` if known; omit it or pass `"all"` to search every
    tracked project). This returns a compact list — `id`, `type`
    (`session`/`note`/`observation`), `title`, `snippet`, `score` — no full
    content yet.

2.  **Read the index, don't fetch everything.** Scan titles and snippets to
    judge what's actually relevant. Most questions are answerable from the
    snippet alone — a session's structured summary (files changed / key
    decisions / open items) is often enough on its own.

3.  **Drill down only into what's relevant, using the entity's own id:**
    - For an `observation` id: call `memory_timeline(anchorId)` to see the
      few tool calls immediately before/after it in the same session —
      useful for "what led up to this" or "what happened right after."
    - For any `observation` id (from the index or from a timeline window):
      call `memory_get_observations([ids])` for full, unsummarized content
      — but only for the specific ids actually needed, not the whole
      result set.
    - For a `session` id whose full prose summary (not just the compact
      structured one) is needed: use the existing `memory_list_sessions`
      tool.

4.  **Answer from what was found.** Cite the session's date and, where
    relevant, which files/decisions the past work involved — the user is
    asking because they don't want to re-derive something already settled.

## When search comes up empty

If `memory_search_index` returns no matches, say so plainly. Do not guess
at or fabricate a past decision that was never actually recorded.
```

- [ ] **Step 2: Add `installSkills()` to `init.ts`**

In `src/cli/init.ts`, add near the other path constants (after `DB_PATH`, current line 17):

```typescript
const SKILLS_ROOT = path.join(HOME, '.gemini', 'config', 'skills');
```

Add the install function after `writeHooksConfig` (the function added by the earlier hook-based-capture plan):

```typescript
/**
 * Copies this package's bundled skills into Antigravity's verified global
 * skills root (~/.gemini/config/skills/), one subdirectory per skill. No
 * merge logic needed — unlike hooks.json, each skill owns its own directory,
 * so installing ours can't collide with or overwrite anyone else's skill.
 */
function installSkills(): void {
  const pkgRoot = path.join(__dirname, '..', '..');
  const bundledSkillsDir = path.join(pkgRoot, 'skills');
  if (!fs.existsSync(bundledSkillsDir)) return;

  for (const skillName of fs.readdirSync(bundledSkillsDir)) {
    const srcFile = path.join(bundledSkillsDir, skillName, 'SKILL.md');
    if (!fs.existsSync(srcFile)) continue;

    const destDir = path.join(SKILLS_ROOT, skillName);
    const destFile = path.join(destDir, 'SKILL.md');
    if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
    fs.copyFileSync(srcFile, destFile);
  }
}
```

- [ ] **Step 3: Call it from `runInit()`**

In `src/cli/init.ts`, inside `runInit()`, immediately after the lifecycle-hooks block (the `try { writeHooksConfig(hooksPath); success(...); } catch (err: any) { warn(...); }` block added by the earlier plan), add:

```typescript
  try {
    installSkills();
    success(`Skills installed in ${SKILLS_ROOT}`);
  } catch (err: any) {
    warn(`Failed to install skills: ${err.message}`);
  }
```

- [ ] **Step 4: Ship the `skills/` directory with the npm package**

In `package.json`, update the `files` field (current lines 19-21):

```json
  "files": [
    "dist/**/*",
    "skills/**/*"
  ],
```

- [ ] **Step 5: Build**

Run: `npm run build`
Expected: no TypeScript errors.

- [ ] **Step 6: Manual round-trip verification**

Run the install function directly (no need for the full interactive wizard):

```bash
node -e "
const path = require('path');
const fs = require('fs');
process.chdir(__dirname);
const initModule = require('./dist/cli/init.js');
// installSkills is not exported (internal to runInit) — verify via the
// actual bundled source and destination paths it uses instead:
const bundled = path.join(__dirname, 'skills', 'mem-search', 'SKILL.md');
console.log('bundled exists:', fs.existsSync(bundled));
"
```

Then run the real thing end to end:

```bash
node dist/cli/index.js init
```
(answer the prompts, or reuse an existing key if offered), then confirm the file actually landed and is well-formed:

```bash
cat "$HOME/.gemini/config/skills/mem-search/SKILL.md" | head -5
```
Expected: prints the YAML frontmatter (`---`, `name: mem-search`, `description: >-`, `---`) exactly as authored in Step 1 — confirms the file was copied correctly and is at the real, verified global skills path, not a guessed one.

- [ ] **Step 7: Commit**

```bash
git add skills/ src/cli/init.ts package.json
git commit -m "feat: add mem-search skill, auto-installed by init"
```

---

## Self-Review

**Spec coverage:** Skill content (frontmatter format, body instructions referencing only tools that exist) → Step 1. Automatic install into the verified global skills root → Steps 2-3. Packaging so it ships with the npm package → Step 4. Manual verification against the real, documented location → Step 6.

**Placeholder scan:** none — full `SKILL.md` content, full `installSkills()` implementation, exact `runInit()` call site, exact `package.json` diff.

**Type consistency:** `installSkills()` takes no parameters and returns `void`, matching the style of the existing `writeHooksConfig(hooksPath: string): void` it sits next to. `SKILLS_ROOT` is a module-level constant following the exact pattern of the existing `HOME`/`DATA_DIR`/`DB_PATH` constants already in the file.

**Scope check:** single, small, bounded task — one static content file plus one small installer function, no changes to any existing behavior (hooks, MCP tools, settings, summarizer are all untouched).
