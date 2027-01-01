// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { build } from 'vite';
import type { OutputAsset, OutputChunk, RollupOutput } from 'rollup';
import { readAppCss, readFeatureCss } from './styleTestUtils';

describe('Production bundle code-splitting regression check', () => {
  it('keeps the entry JS chunk below 500 kB, splits feature CSS assets, and keeps entry CSS below budget', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    let result;
    try {
      result = await build({
        mode: 'production',
        logLevel: 'silent',
        build: {
          write: false,
        },
      });
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }

    const outputs = Array.isArray(result) ? result : [result as RollupOutput];
    const allItems = outputs.flatMap((out) => out.output);
    const jsChunks: OutputChunk[] = allItems.filter(
      (item): item is OutputChunk => item.type === 'chunk',
    );
    const cssAssets: OutputAsset[] = allItems.filter(
      (item): item is OutputAsset =>
        item.type === 'asset' && item.fileName.endsWith('.css'),
    );

    const entryChunks = jsChunks.filter((chunk) => chunk.isEntry);
    expect(entryChunks).toHaveLength(1);

    const entryChunk = entryChunks[0];
    const entryByteSize = Buffer.byteLength(entryChunk.code, 'utf8');
    expect(entryByteSize).toBeLessThan(500_000);

    // Entry bundle must exclude demo mockClient, ContextualInspector, modals, and secondary views
    const entryModuleIds = entryChunk.moduleIds.map((id) => id.replace(/\\/g, '/'));
    const forbiddenInEntry = [
      'src/api/mockClient.ts',
      'src/components/ContextualInspector.tsx',
      'src/components/ComposerModal.tsx',
      'src/components/EditProfileModal.tsx',
      'src/components/ReportModal.tsx',
      'src/components/ScheduledPostsModal.tsx',
      'src/components/DraftsModal.tsx',
      'src/components/MediaLightbox.tsx',
      'src/components/ShortcutsModal.tsx',
      'src/components/AuthScreen.tsx',
      'src/components/SettingsView.tsx',
      'src/components/NotificationsView.tsx',
      'src/components/MessagesView.tsx',
      'src/components/TopicsView.tsx',
      'src/components/ProfileView.tsx',
      'src/components/ExploreView.tsx',
      'src/components/ListsView.tsx',
      'src/components/SearchView.tsx',
      'src/components/CompactComposer.tsx',
      'src/components/MentionTextarea.tsx',
      'src/components/FileUploadButton.tsx',
      'src/state/useDraftAutosave.ts',
      'src/utils/drafts.ts',
      'src/utils/hashtagAutocomplete.ts',
      'src/utils/emojiAutocomplete.ts',
      'src/constants/visibility.ts',
    ];

    for (const relPath of forbiddenInEntry) {
      expect(
        entryModuleIds.some((id) => id.endsWith(relPath)),
        `Expected entry chunk to exclude ${relPath}`,
      ).toBe(false);
    }

    // Multiple chunks must be emitted, including dedicated lazy chunks
    const nonEntryChunks = jsChunks.filter((chunk) => !chunk.isEntry);
    expect(nonEntryChunks.length).toBeGreaterThanOrEqual(10);

    const hasChunkWith = (relPath: string) =>
      nonEntryChunks.some((chunk) =>
        chunk.moduleIds.some((id) => id.replace(/\\/g, '/').endsWith(relPath)),
      );

    expect(hasChunkWith('src/api/mockClient.ts')).toBe(true);
    expect(hasChunkWith('src/components/ContextualInspector.tsx')).toBe(true);
    expect(hasChunkWith('src/components/CompactComposer.tsx')).toBe(true);
    expect(hasChunkWith('src/utils/drafts.ts')).toBe(true);
    expect(hasChunkWith('src/components/ComposerModal.tsx')).toBe(true);
    expect(hasChunkWith('src/components/SettingsView.tsx')).toBe(true);

    // CSS code-splitting assertions
    expect(cssAssets.length).toBeGreaterThanOrEqual(10);

    const indexHtmlAsset = allItems.find(
      (item): item is OutputAsset => item.type === 'asset' && item.fileName === 'index.html',
    );
    expect(indexHtmlAsset).toBeDefined();
    const indexHtml = String(indexHtmlAsset!.source);
    const linkedStylesheets = [...indexHtml.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="\/?([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(linkedStylesheets).toHaveLength(1);

    const entryCssAsset = cssAssets.find((asset) => asset.fileName === linkedStylesheets[0]);
    expect(entryCssAsset).toBeDefined();

    const entryCssSource =
      typeof entryCssAsset!.source === 'string'
        ? entryCssAsset!.source
        : Buffer.from(entryCssAsset!.source).toString('utf8');
    const entryCssRawBytes = Buffer.byteLength(entryCssSource, 'utf8');
    const entryCssGzipBytes = gzipSync(entryCssSource).byteLength;

    expect(entryCssRawBytes).toBeLessThan(75_000);
    expect(entryCssGzipBytes).toBeLessThan(14_000);

    // Lazy-only selectors must not leak back into the entry stylesheet
    const forbiddenEntrySelectors = [
      '.catchup-header',
      '.search-controls-shell',
      '.language-picker-popover',
      '.listening-pill',
      '.messages-header',
      '.lightbox-shell',
      '.composer-thread-stack',
      '.filter-modal-card',
      '.auth-shell',
      '.profile-banner',
      '.form-grid-2col',
      '.explore-server-bar',
      '.settings-sync-status',
      '.thread-unroll-article',
    ];
    for (const selector of forbiddenEntrySelectors) {
      expect(
        entryCssSource.includes(selector),
        `Expected entry CSS to exclude lazy-only selector ${selector}`,
      ).toBe(false);
    }

    // Entry modules must never directly import lazy feature stylesheets
    for (const entryFile of ['src/main.tsx', 'src/App.tsx']) {
      const source = readFileSync(resolve(process.cwd(), entryFile), 'utf8');
      expect(
        source,
        `Expected ${entryFile} not to import any styles/features/ stylesheet`,
      ).not.toMatch(/styles\/features\//);
    }

    // Mobile search @media (max-width: 720px) overrides must live in search.css after desktop rules
    const appCss = readAppCss();
    const searchCss = readFeatureCss('search.css');
    expect(appCss).not.toContain('.search-empty-landing');
    expect(appCss).not.toContain('.search-section-header-padded');
    const desktopLandingIdx = searchCss.indexOf('.search-empty-landing {');
    const mobile720Idx = searchCss.indexOf('@media (max-width: 720px)');
    const mobile600Idx = searchCss.indexOf('@media (max-width: 600px)');
    expect(desktopLandingIdx).toBeGreaterThan(-1);
    expect(mobile720Idx).toBeGreaterThan(desktopLandingIdx);
    expect(mobile600Idx).toBeGreaterThan(mobile720Idx);
  }, 30_000);
});
