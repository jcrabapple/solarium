// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { build } from 'vite';
import type { OutputChunk, RollupOutput } from 'rollup';

describe('Production bundle code-splitting regression check', () => {
  it('keeps the entry JS chunk below 500 kB and excludes mockClient, modals, secondary views, and inspector', async () => {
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
    const jsChunks: OutputChunk[] = outputs
      .flatMap((out) => out.output)
      .filter((item): item is OutputChunk => item.type === 'chunk');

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
  }, 30_000);
});
