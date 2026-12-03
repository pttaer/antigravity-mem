import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  const root = path.resolve(__dirname, '..');
  const templatePath = path.join(root, 'src', 'mcp-app', 'viewer.html');
  const entryPath = path.join(root, 'src', 'mcp-app', 'app.ts');
  const outDir = path.join(root, 'dist', 'mcp-app');
  const outHtmlPath = path.join(outDir, 'viewer.html');

  const result = await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    minify: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    legalComments: 'none',
  });

  const jsCode = result.outputFiles[0].text.replace(/<\/(script)/gi, '<\\/$1');
  const template = fs.readFileSync(templatePath, 'utf-8');
  if (!template.includes('<!-- BUNDLE_SCRIPT -->')) {
    throw new Error('Missing <!-- BUNDLE_SCRIPT --> placeholder in src/mcp-app/viewer.html');
  }

  const finalHtml = template.replace(
    '<!-- BUNDLE_SCRIPT -->',
    () => `<script>\n${jsCode}\n</script>`
  );
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(outHtmlPath, finalHtml, 'utf-8');

  const sizeKb = (Buffer.byteLength(finalHtml, 'utf-8') / 1024).toFixed(1);
  console.log(`[build-mcp-app] Built single-file MCP App viewer -> ${outHtmlPath} (${sizeKb} KiB)`);
}

main().catch((err) => {
  console.error('[build-mcp-app] Failed:', err);
  process.exit(1);
});
