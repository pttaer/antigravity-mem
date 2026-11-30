import fs from 'fs';
import path from 'path';
import assert from 'assert';

const SRC_ROOT = path.join(__dirname, '..', 'src');
const FORBIDDEN_PATTERNS = [/\buvx\b/, /\bchromadb\b/, /\bchroma-mcp\b/];

function listTsFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  let files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files = files.concat(listTsFiles(full));
    } else if (entry.name.endsWith('.ts')) {
      files.push(full);
    }
  }
  return files;
}

async function main() {
  console.log('=== ARCHITECTURE GUARD: no subprocess-based search dependency ===');

  // 1. No forbidden subprocess tooling referenced anywhere in src/.
  const tsFiles = listTsFiles(SRC_ROOT);
  for (const file of tsFiles) {
    const content = fs.readFileSync(file, 'utf-8').toLowerCase();
    for (const pattern of FORBIDDEN_PATTERNS) {
      assert.ok(!pattern.test(content), `${file} must not reference a subprocess vector-store tool (matched ${pattern}) — semantic search must stay in-process (Gemini API embeddings + cosine similarity), never a spawned uvx/chromadb subprocess. See ARCHITECTURE.md.`);
    }
  }
  console.log(`✓ No forbidden subprocess tooling found across ${tsFiles.length} source files`);

  // 2. No forbidden dependency declared in package.json.
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf-8'));
  const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  for (const depName of Object.keys(allDeps)) {
    for (const pattern of FORBIDDEN_PATTERNS) {
      assert.ok(!pattern.test(depName.toLowerCase()), `package.json must not depend on ${depName} — this project intentionally never adds a subprocess-based vector store.`);
    }
  }
  console.log('✓ No forbidden dependency declared in package.json');

  console.log('=== ALL ARCHITECTURE GUARDS PASSED ===');
}

main().catch((err) => {
  console.error('Architecture guard failed:', err.message);
  process.exit(1);
});
