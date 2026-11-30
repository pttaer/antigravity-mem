# Viewer Accessibility Minimal Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (both tasks are single-file CSS-only changes — a fresh implementer per task is unnecessary ceremony for this size). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix two verified, real accessibility defects in `web/viewer.html` — a failing text-contrast ratio in 3 of its 4 theme blocks, and zero `prefers-reduced-motion` support across 49 transition/animation declarations. Both were found by auditing the file directly (contrast ratios computed by hand against WCAG 2.2's formula, not assumed) and cross-checked against the `ui-ux-pro-max` skill's UX guideline database, not invented from a generic checklist.

**Architecture:** Two independent, additive, CSS-only changes inside `web/viewer.html`'s existing `<style>` block. No HTML structure changes, no JavaScript changes, no changes to `web/viewer-bundle.js` (off-limits per this project's standing constraint — it's a minified upstream artifact). Task 1 repoints three failing `--color-text-muted` custom-property values to each theme block's own `--color-text-secondary` value, which is already present in the same block and already passes contrast — no new colors invented. Task 2 adds one small, standard, purely additive media-query block; it removes nothing.

**Tech Stack:** Plain CSS custom properties inside an existing HTML `<style>` block. No build step, no test framework for this file (it's served as a static asset by the daemon, not compiled).

**Spec:** N/A — derived from a direct audit of `web/viewer.html`, using the `ui-ux-pro-max` skill (installed this session from `https://github.com/nextlevelbuilder/ui-ux-pro-max-skill`) to verify severity and cross-check guidance (`--domain ux` queries for "touch target size icon button" and "reduced motion animation accessibility", both returned Severity: High). Note: an initial hypothesis that the viewer's icon buttons (28-36px) violate touch-target minimums was checked against the skill's own database and found to be **wrong** — WCAG 2.2 AA's web-specific Target Size minimum is 24×24 CSS px (44pt/48dp is native iOS/Android guidance, not web), and every icon button in this file already exceeds that. Not included as a task; flagging it as a task here would have been an unverified assumption presented as a finding.

## Global Constraints

- Do not touch `web/viewer-bundle.js` — minified upstream artifact, off-limits per this project's standing rule.
- Do not change any HTML structure, class names, or JavaScript in `web/viewer.html` — both tasks are CSS-variable/rule additions only.
- Do not introduce new color values without computing their contrast ratio first (see Task 1 — this plan reuses existing, already-compliant tokens specifically to avoid this risk).
- No new npm dependencies, no build step changes — this file is served as-is.

---

### Task 1: Fix failing text-contrast ratios on `--color-text-muted`

**Files:**
- Modify: `web/viewer.html` (3 single-line changes, at lines 72, 141, and 211)

**Interfaces:** none — this only changes CSS custom-property values already consumed by ~19 existing `color: var(--color-text-muted)` rules throughout the file; no selector or property name changes.

**Verified defect (WCAG 2.2 AA requires ≥4.5:1 for normal text; contrast computed via the standard relative-luminance formula):**

| Theme block (line) | Current `--color-text-muted` | Against background | Computed contrast | Fails AA? |
|---|---|---|---|---|
| `:root, [data-theme="light"]` (line 72) | `#8f8a7e` | `--color-bg-card: #ffffff` | 3.44:1 | Yes |
| `[data-theme="dark"]` (line 141) | `#7a7266` | `--color-bg-card: #252320` | 3.31:1 | Yes |
| `@media (prefers-color-scheme: light) { :root:not([data-theme]) }` (line 211) | `#8b949e` | `#ffffff` | 3.08:1 | Yes |
| `@media (prefers-color-scheme: dark) { :root:not([data-theme]) }` (line 281) | `#8b949e` | `#1e1e1e` | 5.42:1 | No — leave unchanged |

Each of the 3 failing blocks already defines a `--color-text-secondary` value in the same block, and each of those values independently passes AA against the same background (computed: 7.69:1, 7.31:1, and 6.39:1 respectively). The fix is to repoint the failing `--color-text-muted` to that already-verified value — no new color is introduced, and the visual change is a text color shifting slightly darker/lighter toward the existing "secondary" text shade already used elsewhere on the same page.

- [x] **Step 1: Fix the light theme block**

At line 72 in `web/viewer.html`, inside the `:root, [data-theme="light"]` block:

```css
      --color-text-muted: #5a5248;
```

(replacing `--color-text-muted: #8f8a7e;` — `#5a5248` is the exact value already used two lines above for `--color-text-secondary` in this same block.)

- [x] **Step 2: Fix the dark theme block**

At line 141 in `web/viewer.html`, inside the `[data-theme="dark"]` block:

```css
      --color-text-muted: #b8b0a4;
```

(replacing `--color-text-muted: #7a7266;` — `#b8b0a4` is the exact value already used two lines above for `--color-text-secondary` in this same block.)

- [x] **Step 3: Fix the system-preference-light block**

At line 211 in `web/viewer.html`, inside `@media (prefers-color-scheme: light) { :root:not([data-theme]) { ... } }`:

```css
        --color-text-muted: #57606a;
```

(replacing `--color-text-muted: #8b949e;` — `#57606a` is the exact value already used two lines above for `--color-text-secondary` in this same block. Note this is the GitHub Primer palette block, a different hue family from the light/dark theme blocks in Steps 1-2 — do not use `#5a5248` here, it belongs to a different theme.)

- [x] **Step 4: Leave the system-preference-dark block unchanged**

Line 281's `--color-text-muted: #8b949e;` (inside `@media (prefers-color-scheme: dark)`) already passes AA (5.42:1 against `#1e1e1e`) — do not modify it. This step exists to make explicit that the omission is deliberate, not missed.

- [x] **Step 5: Manual verification**

Open `web/viewer.html` in a browser (or via the running daemon at `http://127.0.0.1:37788/`) in both light and dark mode (toggle via the theme switcher). Confirm muted text (card timestamps, project labels, secondary metadata) is legibly darker/lighter than before and no layout shifted — this is a pure color-value change, so no element should move or resize.

- [x] **Step 6: Commit**

```bash
git add web/viewer.html
git commit -m "fix: repoint failing --color-text-muted contrast to already-compliant secondary text color"
```

---

### Task 2: Respect `prefers-reduced-motion`

**Files:**
- Modify: `web/viewer.html` (one new CSS block, added once near the top of the existing `<style>` block — e.g. immediately after the existing theme-variable blocks and before the first layout rule)

**Interfaces:** none — purely additive; does not modify or remove any of the file's existing 49 `transition:`/`@keyframes`/`animation:` declarations.

**Verified defect:** `web/viewer.html` has 49 occurrences of `transition:`, `@keyframes`, or `animation:` and zero occurrences of `prefers-reduced-motion`. Confirmed against the `ui-ux-pro-max` skill's UX guideline database (`--domain ux`, query "reduced motion animation accessibility"): `Category: Animation, Issue: Reduced Motion, Platform: All, Severity: High — Do: Check prefers-reduced-motion media query. Don't: Ignore accessibility motion settings.`

- [x] **Step 1: Add the reduced-motion override block**

Add this block to `web/viewer.html`'s `<style>` section, placed after the existing theme-variable (`:root`/`[data-theme]`/`@media (prefers-color-scheme)`) blocks and before the first layout/component rule:

```css
    /* Respect the user's OS-level reduced-motion preference — overrides
       every transition/animation in this file without touching each one
       individually. */
    @media (prefers-reduced-motion: reduce) {
      *,
      *::before,
      *::after {
        animation-duration: 0.01ms !important;
        animation-iteration-count: 1 !important;
        transition-duration: 0.01ms !important;
        scroll-behavior: auto !important;
      }
    }
```

This is the standard, widely-used universal reduced-motion snippet: it forces every animation/transition on the page to be effectively instant when the user has motion sensitivity settings enabled at the OS level, without requiring identification or modification of each of the 49 individual declarations.

- [x] **Step 2: Manual verification**

In a browser with "reduce motion" enabled (Windows: Settings → Accessibility → Visual effects → Animation effects, off; macOS: System Settings → Accessibility → Display → Reduce motion; or via Chrome DevTools → Rendering tab → "Emulate CSS media feature prefers-reduced-motion: reduce"), reload the viewer and confirm hover/focus transitions and any card animations happen instantly instead of animating. With the OS setting off (default), confirm the page looks and animates exactly as it did before this change.

- [x] **Step 3: Commit**

```bash
git add web/viewer.html
git commit -m "feat: respect prefers-reduced-motion across all viewer transitions and animations"
```

---

## Manual Verification

1. **Task 1:** load the viewer in both light and dark mode, confirm muted text is readable and no layout shifted.
2. **Task 2:** confirm the page animates normally by default, and confirm (via DevTools emulation, no OS setting change required) that enabling `prefers-reduced-motion: reduce` makes all transitions instant.
3. **No regression:** the viewer's overall look must be unchanged except for the specific muted-text color shift in Task 1 — this plan deliberately does not touch layout, spacing, icon sizes, or any other visual property.
