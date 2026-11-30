# Antigravity Memory

**Persistent, local-first memory for Antigravity IDE, Gemini CLI, and MCP-compatible AI coding agents.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](#license)
[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933.svg)](https://nodejs.org/)
[![SQLite FTS5](https://img.shields.io/badge/Storage-SQLite%20FTS5-003B57.svg)](https://www.sqlite.org/fts5.html)
[![MCP](https://img.shields.io/badge/Protocol-MCP%20%2B%20MCP%20App-6f42c1.svg)](https://modelcontextprotocol.io/)

Stop re-explaining your codebase, architectural decisions, and past bugfixes every time you start a new chat. **Antigravity Memory** automatically captures tool observations, compresses them in the background, synthesizes structured session summaries, and injects compact, high-signal context into every new session.

---

## Why Antigravity Memory?

- **Zero-Friction Capture via Lifecycle Hooks** — Automatically records tool calls, file edits, discoveries, and decisions across sessions without manual copy-pasting.
- **Token-Efficient 3-Step Progressive Retrieval** — Injects a compact index at session start and lets your agent fetch full timelines, observations, or notes only when needed.
- **Structured Session Summaries & Mid-Session Checkpoints** — Summarizes work into clear sections (*Task, Files, Investigated, Learned, Open, Key Actions*) with budget-aware checkpoints.
- **Hybrid Local Search (FTS5 + Semantic)** — Instant full-text search via SQLite FTS5 combined with cosine-similarity semantic ranking, stored 100% locally in `~/.antigravity-mem/memory.db`.
- **Interactive Web Dashboard & Embedded MCP App** — Browse sessions, live SSE activity feeds, build stories, and work-view review stacks at `http://127.0.0.1:37788` or directly inside your IDE via `memory_open_viewer`.
- **Flexible LLM Backend** — Works with `GEMINI_API_KEY` or falls back to the local `agy` CLI when no API key is configured.

---

## Architecture

```text
Antigravity IDE / Gemini CLI / MCP Client
  │
  ├── Lifecycle Hooks (SessionStart / PreInvocation / PostTool / Stop)
  │     └──▶ Background Worker Daemon (127.0.0.1:37788)
  │            ├── Signal Filter & Deduplication
  │            ├── Event-Driven Compression & Summarizer Queue
  │            ├── SQLite + FTS5 Store (~/.antigravity-mem/memory.db)
  │            └── Web Viewer & Work View (SSE Live Updates)
  │
  └── MCP Server (stdio + MCP App UI)
        └── 20+ memory_* tools + interactive viewer panel
```

---

## Quick Start

### From Source
```bash
git clone https://github.com/pttaer/antigravity-mem.git
cd antigravity-mem
npm install && npm run setup
```
*(If dependencies are already installed: `npm run setup`)*

### Via NPX
```bash
npx antigravity-memory init -y
```

### Verify Installation
```bash
antigravity-mem verify
```
Then restart your IDE—memory hooks, rules, skills, and MCP tools are active across all projects.

### What `init` Configures Automatically
- Builds TypeScript, the MCP App viewer bundle, and the Web UI bundles
- Registers MCP tools in `~/.gemini/antigravity-ide/mcp_config.json` (also detects Claude Code, Cursor, and Windsurf)
- Configures lifecycle hooks in `~/.gemini/config/hooks.json`
- Installs the `/mem-search` skill to `~/.gemini/config/skills/mem-search/SKILL.md`
- Installs the daemon auto-start rule to `~/.gemini/config/rules/antigravity-memory.md`
- Initializes the local SQLite database at `~/.antigravity-mem/memory.db`

---

## Progressive Retrieval (Saving Context Tokens)

Instead of dumping megabytes of raw logs into your prompt, Antigravity Memory uses a **3-step retrieval flow** (also available via `/mem-search`):

1. **`memory_search_index`** — Search FTS5 + semantic index for lightweight matching IDs (`obs_...`, `note_...`, `sess_...`).
2. **`memory_timeline`** — Inspect the chronological window around any observation anchor.
3. **`memory_get_observations` / `memory_get_notes` / `memory_get_session`** — Fetch full payloads only for the specific items you need.

---

## Web Viewer & Embedded MCP App

Start the background daemon & web dashboard:
```bash
antigravity-mem daemon
```
Open **[http://127.0.0.1:37788](http://127.0.0.1:37788)** in your browser, or ask your agent to call `memory_open_viewer` to open the interactive Memory Viewer directly inside the IDE side pane.

---

## MCP Tools

| Category | Tools |
| :--- | :--- |
| **Session Lifecycle** | `memory_session_start`, `memory_get_or_start_session`, `memory_end_session`, `memory_session_status`, `memory_set_title` |
| **Capture & Notes** | `memory_save_note`, `memory_observe` |
| **Layered Retrieval** | `memory_search_index`, `memory_timeline`, `memory_get_observations`, `memory_get_notes`, `memory_get_session`, `memory_get_context`, `memory_important` |
| **Management** | `memory_list_sessions`, `memory_delete_session`, `memory_cleanup_sessions` |
| **Interactive UI** | `memory_open_viewer` |

---

## CLI Commands

| Command | Description |
| :--- | :--- |
| `antigravity-mem init` | Run the setup wizard (hooks, MCP config, skills, rules) |
| `antigravity-mem verify` | Check database, API keys, and hook configuration |
| `antigravity-mem daemon` | Start worker daemon & web dashboard (`:37788`) |
| `antigravity-mem mcp-serve` | Start the MCP stdio server |
| `antigravity-mem stats` | Show total sessions, observations, notes, and token savings |
| `antigravity-mem context -p .` | Preview memory context injected for a project |
| `antigravity-mem compress` | Run compression on pending observations |
| `antigravity-mem summarize` | Summarize a session on demand |

---

## Configuration (Optional)

Set via environment variables or in your MCP config (`~/.gemini/antigravity-ide/mcp_config.json`):

| Variable | Default | Description |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | *(None)* | Gemini API key (falls back to local `agy` CLI if omitted) |
| `GEMINI_MODEL` | `gemini-2.5-flash-lite` | Model used for compression and summarization |
| `ANTIGRAVITY_MEM_PORT` | `37788` | Web viewer and worker daemon port |
| `ANTIGRAVITY_MEM_DB` | `~/.antigravity-mem/memory.db` | SQLite database file location |

---

## License

MIT
