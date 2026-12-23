import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const appCss = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');

function extractRuleBlock(selectorPattern: RegExp): string {
  const match = appCss.match(selectorPattern);
  expect(match, `Expected CSS rule matching ${selectorPattern}`).not.toBeNull();
  return match![1];
}

describe('Inline link underline accessibility (WCAG 2.2 SC 1.4.1 / G182 / C15)', () => {
  it('restores persistent default underlines on inline prose links (p a, .auth-hero a, .rich-content a)', () => {
    const inlineBlock = extractRuleBlock(
      /p a,\s*\.auth-hero a,\s*\.thread-remote-banner a\s*\{([^}]*)\}/,
    );
    expect(inlineBlock).toContain('text-decoration-line: underline;');
    expect(inlineBlock).toContain('text-decoration-thickness: 1px;');
    expect(inlineBlock).toContain('text-underline-offset: 2px;');
    expect(inlineBlock).toContain('text-decoration-skip-ink: auto;');

    const richBlock = extractRuleBlock(/\.rich-content a\s*\{([^}]*)\}/);
    expect(richBlock).toContain('text-decoration-line: underline;');
    expect(richBlock).toContain('text-decoration-thickness: 1px;');
    expect(richBlock).toContain('text-underline-offset: 2px;');
    expect(richBlock).toContain('text-decoration-skip-ink: auto;');
  });

  it('strengthens inline link underline thickness to 2px on :hover and :focus-visible', () => {
    const inlineHoverFocus = extractRuleBlock(
      /p a:hover,\s*p a:focus-visible,\s*\.auth-hero a:hover,\s*\.auth-hero a:focus-visible,\s*\.thread-remote-banner a:hover,\s*\.thread-remote-banner a:focus-visible\s*\{([^}]*)\}/,
    );
    expect(inlineHoverFocus).toContain('text-decoration-line: underline;');
    expect(inlineHoverFocus).toContain('text-decoration-thickness: 2px;');

    const richHoverFocus = extractRuleBlock(
      /\.rich-content a:hover,\s*\.rich-content a:focus-visible\s*\{([^}]*)\}/,
    );
    expect(richHoverFocus).toContain('text-decoration-line: underline;');
    expect(richHoverFocus).toContain('text-decoration-thickness: 2px;');
  });

  it('explicitly keeps non-inline anchor components free of default underlines', () => {
    const skipLink = extractRuleBlock(/\.skip-link\s*\{([^}]*)\}/);
    expect(skipLink).toContain('text-decoration: none;');

    const previewCard = extractRuleBlock(/\.preview-card\s*\{([^}]*)\}/);
    expect(previewCard).toMatch(/text-decoration:\s*none/);

    const statusTimeLink = extractRuleBlock(/\.status-time a\s*\{([^}]*)\}/);
    expect(statusTimeLink).toContain('text-decoration: none;');

    const btn = extractRuleBlock(/^\.btn\s*\{([^}]*)\}/m);
    expect(btn).toContain('text-decoration: none;');

    const listeningPill = extractRuleBlock(/\.listening-pill\s*\{([^}]*)\}/);
    expect(listeningPill).toContain('text-decoration: none;');
  });
});
