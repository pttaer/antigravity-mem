import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function buildBundle(entryPath, outPath) {
  await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    minify: true,
    write: true,
    outfile: outPath,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    legalComments: 'none',
  });
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const webDir = path.join(root, 'web');
  fs.mkdirSync(webDir, { recursive: true });

  await Promise.all([
    buildBundle(
      path.join(root, 'src', 'web', 'viewer', 'main.ts'),
      path.join(webDir, 'viewer-bundle.js')
    ),
    buildBundle(
      path.join(root, 'src', 'web', 'work-view', 'main.ts'),
      path.join(webDir, 'work-view-bundle.js')
    ),
  ]);

  fs.copyFileSync(
    path.join(root, 'src', 'web', 'shared', 'theme.css'),
    path.join(webDir, 'theme.css')
  );
  fs.copyFileSync(
    path.join(root, 'src', 'web', 'viewer', 'index.html'),
    path.join(webDir, 'viewer.html')
  );
  fs.copyFileSync(
    path.join(root, 'src', 'web', 'work-view', 'index.html'),
    path.join(webDir, 'work-view.html')
  );

  console.log('[build-web] Built viewer and work-view bundles into web/');
}

main().catch((err) => {
  console.error('[build-web] Failed:', err);
  process.exit(1);
});
