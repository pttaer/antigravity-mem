# Architecture Decisions

## No subprocess dependency for semantic search

Upstream claude-mem's semantic search fans out to a `uvx`-spawned ChromaDB
subprocess, falling back to keyword search if `uvx`/chroma-mcp is
unavailable. This project deliberately does not do that.

**Why:** this project independently hit and fixed a Windows-specific bug
where an unrelated `uvx`-wrapped MCP server (tree-sitter) hung on SIGTERM
and blocked the whole IDE's `RefreshMcpServers` call — starving every other
configured MCP server, not just the hung one. A second `uvx` child process
for semantic search would reintroduce that exact failure class on the exact
platform (Windows) this project targets first.

**What we do instead:** semantic search (`MemoryDatabase.semanticSearch`,
`src/core/database.ts`) uses the Gemini API's `text-embedding-004` model
(`GeminiClient.embedText`, `src/gemini/client.ts`) to get a vector, stores
it as a BLOB column, and compares via brute-force cosine similarity in JS
at query time. No subprocess, no new dependency — the same
`@google/generative-ai` SDK already used for summarization.

**Trade-off accepted:** embeddings require a real `GEMINI_API_KEY`. When
running through the agy CLI fallback (this project's default when no key
is set — agy has no embedding endpoint, it's a chat CLI), semantic search
silently degrades to keyword-only FTS5 search. This is the same degradation
shape claude-mem itself uses when its Chroma path is unavailable, just with
a different unavailability condition.

**Enforced by:** `test/test-architecture.ts` (`npm run test:architecture`)
fails the build if `uvx`, `chromadb`, or `chroma-mcp` ever appears in `src/`
or in `package.json`'s dependencies. If a future change genuinely needs to
cross this line, that test failing is the signal to have this conversation
again first, not to delete the test.
