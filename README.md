# Antigravity Memory

**Persistent, local-first memory for Antigravity IDE, Gemini CLI, and MCP-compatible AI coding agents.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](#license)
[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933.svg)](https://nodejs.org/)
[![SQLite FTS5](https://img.shields.io/badge/Storage-SQLite%20FTS5-003B57.svg)](https://www.sqlite.org/fts5.html)
[![MCP](https://img.shields.io/badge/Protocol-MCP%20%2B%20MCP%20App-6f42c1.svg)](https://modelcontextprotocol.io/)

Stop re-explaining your codebase, architectural decisions, and past bugfixes every time you start a new chat. **Antigravity Memory** automatically captures tool observations, compresses them in the background, synthesizes structured session summaries, and injects compact, high-signal context into every new session.

---

## Key Features

- **Zero-Friction Lifecycle Capture** — Hooks (`SessionStart`, `PreInvocation`, `PostToolUse`, `Stop`, `SessionEnd`, `Compact`) automatically record file edits, discoveries, and decisions without manual copy-pasting.
- **Token-Efficient Context & Progressive Retrieval** — Injects a compact start-once context (~1,200 chars) at session start and lets your agent drill down on demand via a 3-step search flow (`/mem-search`).
- **Structured Session Summaries & Checkpoints** — Organizes work into clear sections (*Task, Files, Investigated, Learned, Open, Key Actions*) with budget-aware mid-session checkpoints.
- **Hybrid Local Search (FTS5 + Semantic)** — Instant full-text search via SQLite FTS5 combined with cosine-similarity semantic ranking, stored 100% locally in `~/.antigravity-mem/memory.db`.
- **Web Dashboard & Embedded MCP App** — Browse live activity feeds, work-view review stacks, sessions, notes, behavioral rules, and build stories at `http://127.0.0.1:37788` or directly inside your IDE via `memory_open_viewer`.
- **Flexible LLM Backend** — Works with `GEMINI_API_KEY` (`gemini-flash-latest`) or falls back to the local `agy` CLI when no API key is configured.

---

## Architecture

```text
Antigravity IDE / Gemini CLI / MCP Client
  │
  ├── Lifecycle Hooks (SessionStart / PreInvocation / PostToolUse / Stop / SessionEnd / Compact)
  │     └──▶ Background Worker Daemon (127.0.0.1:37788)
  │            ├── Signal Filter & Deduplication
  │            ├── Event-Driven Compression & Summarizer Queue
  │            ├── SQLite + FTS5 Store (~/.antigravity-mem/memory.db)
  │            └── Web Dashboard & Work View (SSE Live Updates)
  │
  └── MCP Server (stdio + MCP App UI)
        └── 17 agent-facing memory_* tools + embedded interactive viewer
```

---

## Quick Start

### From Source

```bash
git clone https://github.com/pttaer/antigravity-mem.git
cd antigravity-mem
npm install && npm run setup
```

*(If dependencies are already installed, run `npm run setup`.)*

### Via NPX

```bash
npx antigravity-memory init -y
```

### Verify Installation

```bash
antigravity-mem verify
```

Restart your IDE after verification — memory hooks, rules, skills, and MCP tools will be active across all projects.

### What `init` Configures Automatically

- Builds TypeScript, the MCP App viewer bundle, and the Web UI bundles.
- Installs the Antigravity plugin at `~/.gemini/config/plugins/antigravity-memory/` (`plugin.json`, `assets/logo.svg`, `mcp_config.json`, `hooks.json`, `rules/AGENTS.md`, `skills/mem-search/SKILL.md`) and removes legacy loose duplicates.
- Registers the `antigravity-memory` MCP server in detected IDEs (`~/.gemini/antigravity-ide/mcp_config.json`, `~/.gemini/antigravity/mcp_config.json`, Claude Code, Cursor, and Windsurf).
- Initializes the local SQLite database at `~/.antigravity-mem/memory.db`.

---

## How Memory Works (Token-Efficient Retrieval)

To keep prompt overhead minimal, Antigravity Memory separates **start-once injection** from **on-the-fly deep recall**:

1. **Start-Once Injection (`SessionStart` / `PreInvocation`)** — Injects a compact header containing active rules, the current session state (`sessionId`), and 1–2 line recent session summaries.
2. **3-Step Progressive Retrieval (`/mem-search`)** — When your agent needs deeper history:
   - **`memory_search_index`** — Query the FTS5 + semantic index for lightweight matching IDs (`obs_...`, `note_...`, `sess_...`).
   - **`memory_timeline`** — Inspect the chronological window around any observation anchor.
   - **`memory_get_observations` / `memory_get_notes` / `memory_get_session`** — Fetch full payloads only for the specific items needed (or call `memory_get_context` for a full project summary).

---

## Web Viewer & Embedded MCP App

Start the background daemon and web dashboard:

```bash
antigravity-mem daemon
```

Open **[http://127.0.0.1:37788](http://127.0.0.1:37788)** in your browser, or ask your agent to call `memory_open_viewer` to open the interactive Memory Viewer directly inside the IDE side pane or global sidebar.

Available views: **Feed**, **Work View**, **Sessions**, **Notes**, **Rules**, **Story**, and **Search**.

---

## MCP Tools

| Category | Tools |
| :--- | :--- |
| **Session Lifecycle** | `memory_session_start`, `memory_end_session`, `memory_session_status`, `memory_set_title` |
| **Capture & Notes** | `memory_save_note`, `memory_observe` |
| **Progressive Retrieval** | `memory_search_index`, `memory_timeline`, `memory_get_observations`, `memory_get_notes`, `memory_get_session`, `memory_get_context`, `memory_important` |
| **Management** | `memory_list_sessions`, `memory_delete_session`, `memory_cleanup_sessions` |
| **Interactive UI** | `memory_open_viewer` |

---

## CLI Reference

| Command | Description |
| :--- | :--- |
| `antigravity-mem init` | Run the setup wizard (plugin, hooks, MCP config, skills, rules, DB) |
| `antigravity-mem verify` | Check database, API keys, and hook/MCP configuration |
| `antigravity-mem daemon` | Start the background worker daemon & web dashboard (`:37788`) |
| `antigravity-mem mcp-serve` | Start the MCP stdio server |
| `antigravity-mem stats` | Show total sessions, observations, notes, and estimated token savings |
| `antigravity-mem context -p .` | Preview memory context injected for a project |
| `antigravity-mem compress` | Run compression on pending observations |
| `antigravity-mem summarize` | Summarize a session on demand |

---

## Configuration

Set via environment variables or in your MCP config (`~/.gemini/antigravity-ide/mcp_config.json`):

| Variable | Default | Description |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | *(None)* | Gemini API key (falls back to local `agy` CLI if omitted) |
| `GEMINI_MODEL` | `gemini-flash-latest` | Model used for compression and summarization |
| `AGY_MODEL` | *(Auto-detected)* | Explicit model override when using the local `agy` CLI |
| `ANTIGRAVITY_MEM_PORT` | `37788` | Web viewer and worker daemon port |
| `ANTIGRAVITY_MEM_DB` | `~/.antigravity-mem/memory.db` | SQLite database file location |
| `ANTIGRAVITY_MEM_RULES_PATH` | `~/.gemini/config/rules/my-rules.md` | Path to user rules synced into memory |
| `ANTIGRAVITY_MEM_SKIP_HOOKS` | *(Unset)* | Set to `1` to temporarily bypass lifecycle hooks |

---

## Development & Testing

```bash
# Build TypeScript, MCP App bundle, and Web UI bundles
npm run build

# Run end-to-end phase tests
npm test

# Run unit and architecture tests
npm run test:unit
npm run test:architecture
```

---

## License

MIT
