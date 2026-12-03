import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

function normalizeBasePath(raw?: string): string {
  const trimmed = (raw || '/').trim();
  if (!trimmed || trimmed === '/') return '/';
  if (trimmed === './') return './';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export default defineConfig(() => {
  const basePath = normalizeBasePath(process.env.VITE_BASE_PATH);

  return {
    base: basePath,
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ and adds .nojekyll + 404.html for GitHub Pages
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          if (fs.existsSync(distDir)) {
            fs.writeFileSync(path.join(distDir, '.nojekyll'), '');

            // Build self-contained index.html (inlining JS and CSS) for bulletproof GitHub Pages deployment
            const indexPath = path.join(distDir, 'index.html');
            if (fs.existsSync(indexPath)) {
              let html = fs.readFileSync(indexPath, 'utf8');

              const inlineAssets: Record<string, string> = {};
              const imageRelPaths = [
                'assets/aistudio/IMG-20260708-WA0000_78ffaa86.jpg',
                'src/assets/images/hero_color_suite_1795585783818.jpg',
              ];
              for (const rel of imageRelPaths) {
                const abs = path.join(distDir, rel);
                if (fs.existsSync(abs)) {
                  const b64 = fs.readFileSync(abs).toString('base64');
                  inlineAssets[rel] = `data:image/jpeg;base64,${b64}`;
                }
              }

              const resolveDistAsset = (hrefOrSrc: string): string => {
                let rel = hrefOrSrc.trim();
                if (basePath && basePath !== '/' && basePath !== './' && rel.startsWith(basePath)) {
                  rel = rel.slice(basePath.length);
                }
                rel = rel.replace(/^\.\//, '').replace(/^\/+/, '');
                return path.join(distDir, rel);
              };

              const cssMatch = html.match(
                /<link\s+rel="stylesheet"[^>]*href="([^"]+\.css)"[^>]*>/i
              );
              if (cssMatch) {
                const cssAbs = resolveDistAsset(cssMatch[1]);
                if (fs.existsSync(cssAbs)) {
                  const cssText = fs.readFileSync(cssAbs, 'utf8').replace(/<\/style>/gi, '<\\/style>');
                  html = html.replace(cssMatch[0], () => `<style>\n${cssText}\n</style>`);
                }
              }

              const jsMatch = html.match(
                /<script\s+type="module"[^>]*src="([^"]+\.js)"[^>]*><\/script>/i
              );
              if (jsMatch) {
                const jsAbs = resolveDistAsset(jsMatch[1]);
                if (fs.existsSync(jsAbs)) {
                  const jsText = fs.readFileSync(jsAbs, 'utf8').replace(/<\/script/gi, '<\\/script');
                  const inlineAssetsScript = `<script>window.__RUDRA_INLINE_ASSETS__=${JSON.stringify(inlineAssets)};</script>`;
                  html = html.replace(jsMatch[0], '');
                  html = html.replace(
                    '</body>',
                    () => `${inlineAssetsScript}\n<script type="module">\n${jsText}\n</script>\n</body>`
                  );
                }
              }

              fs.writeFileSync(indexPath, html, 'utf8');
            }

            const indexHtml = path.join(distDir, 'index.html');
            const notFoundHtml = path.join(distDir, '404.html');
            if (fs.existsSync(indexHtml)) {
              fs.copyFileSync(indexHtml, notFoundHtml);
            }
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': rootDir,
      },
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
