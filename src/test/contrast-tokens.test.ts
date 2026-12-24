import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const TOKENS_CSS = readFileSync(resolve(__dirname, '../styles/tokens.css'), 'utf8');
const APP_CSS = readFileSync(resolve(__dirname, '../styles/app.css'), 'utf8');

type RGB = [number, number, number];

function parseHexColor(hex: string): RGB {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  throw new Error(`Unsupported hex color: ${hex}`);
}

function relativeLuminance([r, g, b]: RGB): number {
  const toLinear = (c: number) => {
    const srgb = c / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(parseHexColor(hexA));
  const l2 = relativeLuminance(parseHexColor(hexB));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function parseCssBlocks(css: string): Array<{ selectors: string[]; vars: Record<string, string> }> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks: Array<{ selectors: string[]; vars: Record<string, string> }> = [];
  const blockRe = /([^{}@]+)\{([^{}]+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(withoutComments)) !== null) {
    const selectors = match[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const body = match[2];
    const vars: Record<string, string> = {};
    const varRe = /(--[\w-]+)\s*:\s*([^;]+);/g;
    let varMatch: RegExpExecArray | null;
    while ((varMatch = varRe.exec(body)) !== null) {
      vars[varMatch[1].trim()] = varMatch[2].trim();
    }
    if (Object.keys(vars).length > 0) {
      blocks.push({ selectors, vars });
    }
  }
  return blocks;
}

const TOKEN_BLOCKS = parseCssBlocks(TOKENS_CSS);

function getThemeTokens(theme: string): Record<string, string> {
  const result: Record<string, string> = {};
  const target = `:root[data-theme='${theme}']`;
  for (const block of TOKEN_BLOCKS) {
    if (block.selectors.includes(target)) {
      Object.assign(result, block.vars);
    }
  }
  return result;
}

function getAccentTokens(accent: string, theme?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (accent === 'high-contrast') {
    const hc = getThemeTokens('high-contrast');
    for (const key of ['--accent', '--accent-strong', '--accent-text', '--accent-soft', '--accent-fg']) {
      if (hc[key]) result[key] = hc[key];
    }
    return result;
  }

  const baseSelector = `:root[data-accent='${accent}']`;
  for (const block of TOKEN_BLOCKS) {
    if (block.selectors.includes(baseSelector)) {
      Object.assign(result, block.vars);
    }
  }
  if (theme) {
    const themedSelector = `:root[data-theme='${theme}'][data-accent='${accent}']`;
    for (const block of TOKEN_BLOCKS) {
      if (block.selectors.includes(themedSelector)) {
        Object.assign(result, block.vars);
      }
    }
  }
  return result;
}

const THEMES = ['sunroom', 'sunroom-light', 'dark', 'light', 'high-contrast'] as const;
const ACCENTS = ['terracotta', 'indigo', 'forest', 'plum', 'amber', 'high-contrast'] as const;

describe('WCAG 2.2 CSS token contrast compliance', () => {
  describe('non-text control contrast (>= 3.0:1)', () => {
    it.each(THEMES)('theme "%s" defines --border-control with >= 3.5:1 against surface and elevated surface', (theme) => {
      const tokens = getThemeTokens(theme);
      expect(tokens['--border-control']).toBeDefined();
      expect(contrastRatio(tokens['--border-control'], tokens['--bg-surface'])).toBeGreaterThanOrEqual(3.5);
      expect(contrastRatio(tokens['--border-control'], tokens['--bg-surface-elevated'])).toBeGreaterThanOrEqual(3.5);
    });

    it.each(THEMES)('theme "%s" unchecked switch thumb (--text-muted on --bg-surface-elevated) achieves >= 5.2:1', (theme) => {
      const tokens = getThemeTokens(theme);
      expect(contrastRatio(tokens['--text-muted'], tokens['--bg-surface-elevated'])).toBeGreaterThanOrEqual(5.2);
    });

    it.each(ACCENTS)('accent "%s" checked switch thumb (--accent-fg on --accent) achieves >= 4.75:1', (accent) => {
      const tokens = getAccentTokens(accent);
      expect(tokens['--accent']).toBeDefined();
      expect(tokens['--accent-fg']).toBeDefined();
      expect(contrastRatio(tokens['--accent-fg'], tokens['--accent'])).toBeGreaterThanOrEqual(4.75);
    });
  });

  describe('text contrast (>= 4.5:1)', () => {
    it.each(THEMES)('theme "%s" text tokens meet >= 4.5:1 against canvas, surface, and elevated surface', (theme) => {
      const tokens = getThemeTokens(theme);
      const backgrounds = [tokens['--bg-canvas'], tokens['--bg-surface'], tokens['--bg-surface-elevated']];
      for (const fgKey of ['--text-primary', '--text-secondary', '--text-muted'] as const) {
        for (const bg of backgrounds) {
          expect(
            contrastRatio(tokens[fgKey], bg),
            `${theme} ${fgKey} (${tokens[fgKey]}) on ${bg}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it.each(THEMES)('theme "%s" semantic action colors meet >= 4.5:1 on surface, elevated, and hover', (theme) => {
      const tokens = getThemeTokens(theme);
      const backgrounds = [tokens['--bg-surface'], tokens['--bg-surface-elevated'], tokens['--bg-surface-hover']];
      for (const fgKey of ['--boost-color', '--fav-color', '--quote-color', '--danger-color'] as const) {
        for (const bg of backgrounds) {
          expect(
            contrastRatio(tokens[fgKey], bg),
            `${theme} ${fgKey} (${tokens[fgKey]}) on ${bg}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it('Warm Paper Light favourite hover state achieves >= 5.5:1 contrast', () => {
      const light = getThemeTokens('light');
      expect(contrastRatio(light['--fav-color'], light['--bg-surface-hover'])).toBeGreaterThanOrEqual(5.5);
      expect(contrastRatio(light['--fav-color'], light['--bg-surface'])).toBeGreaterThanOrEqual(6.5);
    });

    it.each(ACCENTS)('accent "%s" filled buttons (--accent-fg on --accent and --accent-strong) meet >= 4.5:1', (accent) => {
      const tokens = getAccentTokens(accent);
      expect(contrastRatio(tokens['--accent-fg'], tokens['--accent'])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(tokens['--accent-fg'], tokens['--accent-strong'])).toBeGreaterThanOrEqual(4.5);
    });

    it.each(THEMES)('theme "%s" danger filled buttons (--danger-fg on --danger-bg and --danger-bg-hover) meet >= 4.5:1', (theme) => {
      const tokens = getThemeTokens(theme);
      expect(tokens['--danger-bg']).toBeDefined();
      expect(tokens['--danger-bg-hover']).toBeDefined();
      expect(tokens['--danger-fg']).toBeDefined();
      expect(
        contrastRatio(tokens['--danger-fg'], tokens['--danger-bg']),
        `${theme} --danger-fg on --danger-bg`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(tokens['--danger-fg'], tokens['--danger-bg-hover']),
        `${theme} --danger-fg on --danger-bg-hover`,
      ).toBeGreaterThanOrEqual(4.5);
    });

    it('terracotta filled buttons achieve >= 5.0:1 contrast', () => {
      const terracotta = getAccentTokens('terracotta');
      expect(contrastRatio(terracotta['--accent-fg'], terracotta['--accent'])).toBeGreaterThanOrEqual(5.0);
      expect(contrastRatio(terracotta['--accent-fg'], terracotta['--accent-strong'])).toBeGreaterThanOrEqual(6.5);
    });

    it.each(THEMES)('theme "%s" accent text links (--accent-text) meet >= 4.5:1 on surface and elevated surface', (theme) => {
      const themeTokens = getThemeTokens(theme);
      const accentsForTheme = theme === 'high-contrast' ? (['high-contrast'] as const) : (['terracotta', 'indigo', 'forest', 'plum', 'amber'] as const);
      for (const accent of accentsForTheme) {
        const accentTokens = getAccentTokens(accent, theme);
        expect(
          contrastRatio(accentTokens['--accent-text'], themeTokens['--bg-surface']),
          `${theme}/${accent} --accent-text on --bg-surface`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(accentTokens['--accent-text'], themeTokens['--bg-surface-elevated']),
          `${theme}/${accent} --accent-text on --bg-surface-elevated`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    });
  });

  describe('control stylesheet bindings in app.css', () => {
    it('binds .input, .textarea, and .select borders to --border-control', () => {
      const match = APP_CSS.match(/\.input,\s*\.textarea,\s*\.select\s*\{([^}]+)\}/);
      expect(match).not.toBeNull();
      expect(match![1]).toContain('border: 1px solid var(--border-control);');
      expect(match![1]).not.toContain('var(--border-subtle)');
    });

    it('renders .switch-btn as an outlined pill with --border-control, --text-muted unchecked thumb, and --accent-fg checked thumb', () => {
      const baseMatch = APP_CSS.match(/\.switch-btn\s*\{([^}]+)\}/);
      const checkedMatch = APP_CSS.match(/\.switch-btn\[aria-checked='true'\]\s*\{([^}]+)\}/);
      const thumbMatch = APP_CSS.match(/\.switch-btn::after\s*\{([^}]+)\}/);
      const checkedThumbMatch = APP_CSS.match(/\.switch-btn\[aria-checked='true'\]::after\s*\{([^}]+)\}/);

      expect(baseMatch).not.toBeNull();
      expect(baseMatch![1]).toContain('background: var(--bg-surface-elevated);');
      expect(baseMatch![1]).toContain('border: 1.5px solid var(--border-control);');

      expect(checkedMatch).not.toBeNull();
      expect(checkedMatch![1]).toContain('background: var(--accent);');
      expect(checkedMatch![1]).toContain('border-color: var(--accent);');

      expect(thumbMatch).not.toBeNull();
      expect(thumbMatch![1]).toContain('background: var(--text-muted);');
      expect(thumbMatch![1]).not.toContain('#ffffff');

      expect(checkedThumbMatch).not.toBeNull();
      expect(checkedThumbMatch![1]).toContain('background: var(--accent-fg);');
    });
  });
});
