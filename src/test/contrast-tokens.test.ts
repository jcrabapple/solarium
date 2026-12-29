import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const TOKENS_CSS = readFileSync(resolve(__dirname, '../styles/tokens.css'), 'utf8');
const APP_CSS = readFileSync(resolve(__dirname, '../styles/app.css'), 'utf8');

type RGB = [number, number, number];
type RGBA = [number, number, number, number];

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

function parseColor(value: string): RGBA {
  const trimmed = value.trim();
  if (trimmed.startsWith('#')) {
    const [r, g, b] = parseHexColor(trimmed);
    return [r, g, b, 1];
  }
  const rgbaMatch = trimmed.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/,
  );
  if (rgbaMatch) {
    return [
      Number(rgbaMatch[1]),
      Number(rgbaMatch[2]),
      Number(rgbaMatch[3]),
      rgbaMatch[4] === undefined ? 1 : Number(rgbaMatch[4]),
    ];
  }
  throw new Error(`Unsupported color value: ${value}`);
}

function compositeOver(fg: RGBA, bg: RGB): RGB {
  const alpha = Math.max(0, Math.min(1, fg[3]));
  return [
    fg[0] * alpha + bg[0] * (1 - alpha),
    fg[1] * alpha + bg[1] * (1 - alpha),
    fg[2] * alpha + bg[2] * (1 - alpha),
  ];
}

function relativeLuminance([r, g, b]: RGB): number {
  const toLinear = (c: number) => {
    const srgb = c / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatioRgb(rgbA: RGB, rgbB: RGB): number {
  const l1 = relativeLuminance(rgbA);
  const l2 = relativeLuminance(rgbB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function contrastRatio(hexA: string, hexB: string): number {
  return contrastRatioRgb(parseHexColor(hexA), parseHexColor(hexB));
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
    for (const key of ['--accent', '--accent-strong', '--accent-text', '--focus-ring', '--accent-soft', '--accent-fg']) {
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

function getEffectiveTokens(theme: string, accent: string): Record<string, string> {
  const result: Record<string, string> = {};
  const themeSelector = `:root[data-theme='${theme}']`;
  const accentSelector = `:root[data-accent='${accent}']`;
  const combinedSelector = `:root[data-theme='${theme}'][data-accent='${accent}']`;

  // Apply :root defaults first (specificity 0,1,0)
  for (const block of TOKEN_BLOCKS) {
    if (block.selectors.includes(':root')) {
      Object.assign(result, block.vars);
    }
  }
  // Apply single-attribute selectors in source order (specificity 0,2,0)
  for (const block of TOKEN_BLOCKS) {
    if (block.selectors.includes(themeSelector) || block.selectors.includes(accentSelector)) {
      Object.assign(result, block.vars);
    }
  }
  // Apply combined theme+accent overrides last (specificity 0,3,0)
  for (const block of TOKEN_BLOCKS) {
    if (block.selectors.includes(combinedSelector)) {
      Object.assign(result, block.vars);
    }
  }
  return result;
}

function resolveTokenValue(tokens: Record<string, string>, tokenName: string, depth = 0): string {
  if (depth > 8) {
    throw new Error(`Cyclic CSS custom property reference for ${tokenName}`);
  }
  const raw = tokens[tokenName];
  if (!raw) {
    throw new Error(`Missing CSS custom property: ${tokenName}`);
  }
  const varMatch = raw.trim().match(/^var\(\s*(--[\w-]+)\s*\)$/);
  if (varMatch) {
    return resolveTokenValue(tokens, varMatch[1], depth + 1);
  }
  return raw.trim();
}

const THEMES = ['sunroom', 'sunroom-light', 'dark', 'light', 'high-contrast'] as const;
const ACCENT_PALETTES = ['terracotta', 'indigo', 'forest', 'plum', 'amber'] as const;
const ACCENTS = [...ACCENT_PALETTES, 'high-contrast'] as const;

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

    it.each(THEMES)(
      'theme "%s" --focus-ring achieves >= 3.0:1 against canvas, surface, elevated, and hover across all 5 accents',
      (theme) => {
        const surfaceKeys = ['--bg-canvas', '--bg-surface', '--bg-surface-elevated', '--bg-surface-hover'] as const;
        for (const accent of ACCENT_PALETTES) {
          const tokens = getEffectiveTokens(theme, accent);
          const focusRing = resolveTokenValue(tokens, '--focus-ring');
          for (const surfaceKey of surfaceKeys) {
            const surface = resolveTokenValue(tokens, surfaceKey);
            expect(
              contrastRatio(focusRing, surface),
              `${theme}/${accent} --focus-ring (${focusRing}) on ${surfaceKey} (${surface})`,
            ).toBeGreaterThanOrEqual(3.0);
          }
        }
      },
    );

    it.each(THEMES)('theme "%s" secondary .btn border (--border-control on --bg-surface) achieves >= 3.9:1', (theme) => {
      const tokens = getThemeTokens(theme);
      expect(
        contrastRatio(tokens['--border-control'], tokens['--bg-surface']),
        `${theme} --border-control on --bg-surface`,
      ).toBeGreaterThanOrEqual(3.9);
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

    it.each(THEMES)(
      'theme "%s" composited --bg-thread-focus meets >= 4.5:1 for --text-muted and --accent-text across all 5 accents',
      (theme) => {
        for (const accent of ACCENT_PALETTES) {
          const tokens = getEffectiveTokens(theme, accent);
          const surfaceRgb = parseHexColor(resolveTokenValue(tokens, '--bg-surface'));
          const threadFocusRgba = parseColor(resolveTokenValue(tokens, '--bg-thread-focus'));
          const compositedFocusBg = compositeOver(threadFocusRgba, surfaceRgb);

          const textMutedRgb = parseHexColor(resolveTokenValue(tokens, '--text-muted'));
          const accentTextRgb = parseHexColor(resolveTokenValue(tokens, '--accent-text'));

          expect(
            contrastRatioRgb(textMutedRgb, compositedFocusBg),
            `${theme}/${accent} --text-muted on composited --bg-thread-focus`,
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatioRgb(accentTextRgb, compositedFocusBg),
            `${theme}/${accent} --accent-text on composited --bg-thread-focus`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      },
    );

    it.each(THEMES)(
      'theme "%s" composited --op-badge-bg meets >= 4.5:1 for --op-badge-fg on surface, canvas, and focused thread across all 5 accents',
      (theme) => {
        for (const accent of ACCENT_PALETTES) {
          const tokens = getEffectiveTokens(theme, accent);
          const surfaceRgb = parseHexColor(resolveTokenValue(tokens, '--bg-surface'));
          const canvasRgb = parseHexColor(resolveTokenValue(tokens, '--bg-canvas'));
          const threadFocusBg = compositeOver(
            parseColor(resolveTokenValue(tokens, '--bg-thread-focus')),
            surfaceRgb,
          );

          const opBadgeBgRgba = parseColor(resolveTokenValue(tokens, '--op-badge-bg'));
          const opBadgeFgRgb = parseHexColor(resolveTokenValue(tokens, '--op-badge-fg'));

          for (const [label, baseRgb] of [
            ['--bg-surface', surfaceRgb],
            ['--bg-canvas', canvasRgb],
            ['composited --bg-thread-focus', threadFocusBg],
          ] as const) {
            const compositedBadgeBg = compositeOver(opBadgeBgRgba, baseRgb);
            expect(
              contrastRatioRgb(opBadgeFgRgb, compositedBadgeBg),
              `${theme}/${accent} --op-badge-fg on --op-badge-bg over ${label}`,
            ).toBeGreaterThanOrEqual(4.5);
          }
        }
      },
    );

    it.each(THEMES)(
      'theme "%s" autocomplete active option (--bg-option-active) and relationship pill (--mention-rel-pill-bg / --mention-rel-pill-fg) meet >= 4.5:1 across all 5 accents',
      (theme) => {
        for (const accent of ACCENT_PALETTES) {
          const tokens = getEffectiveTokens(theme, accent);
          const elevatedRgb = parseHexColor(resolveTokenValue(tokens, '--bg-surface-elevated'));
          const optionActiveBg = compositeOver(
            parseColor(resolveTokenValue(tokens, '--bg-option-active')),
            elevatedRgb,
          );

          const textPrimaryRgb = parseHexColor(resolveTokenValue(tokens, '--text-primary'));
          const textMutedRgb = parseHexColor(resolveTokenValue(tokens, '--text-muted'));
          const pillBgRgba = parseColor(resolveTokenValue(tokens, '--mention-rel-pill-bg'));
          const pillFgRgb = parseHexColor(resolveTokenValue(tokens, '--mention-rel-pill-fg'));

          expect(
            contrastRatioRgb(textPrimaryRgb, optionActiveBg),
            `${theme}/${accent} --text-primary on --bg-option-active`,
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatioRgb(textMutedRgb, optionActiveBg),
            `${theme}/${accent} --text-muted on --bg-option-active`,
          ).toBeGreaterThanOrEqual(4.5);

          for (const [label, baseRgb] of [
            ['--bg-surface-elevated', elevatedRgb],
            ['--bg-option-active', optionActiveBg],
          ] as const) {
            const compositedPillBg = compositeOver(pillBgRgba, baseRgb);
            expect(
              contrastRatioRgb(pillFgRgb, compositedPillBg),
              `${theme}/${accent} --mention-rel-pill-fg on --mention-rel-pill-bg over ${label}`,
            ).toBeGreaterThanOrEqual(4.5);
          }
        }
      },
    );
  });

  describe('control stylesheet bindings in app.css', () => {
    it('binds .input, .textarea, and .select borders to --border-control', () => {
      const match = APP_CSS.match(/\.input,\s*\.textarea,\s*\.select\s*\{([^}]+)\}/);
      expect(match).not.toBeNull();
      expect(match![1]).toContain('border: 1px solid var(--border-control);');
      expect(match![1]).not.toContain('var(--border-subtle)');
    });

    it('styles ::placeholder for .input, .textarea, and .select with var(--text-muted) and opacity: 1', () => {
      const match = APP_CSS.match(
        /\.input::placeholder,\s*\.textarea::placeholder,\s*\.select::placeholder\s*\{([^}]+)\}/,
      );
      expect(match).not.toBeNull();
      expect(match![1]).toContain('color: var(--text-muted);');
      expect(match![1]).toContain('opacity: 1;');
    });

    it('binds .thread-focus-wrap and .op-badge to surface-safe tokens instead of --accent-soft', () => {
      const focusWrapMatch = APP_CSS.match(/\.thread-focus-wrap\s*\{([^}]+)\}/);
      expect(focusWrapMatch).not.toBeNull();
      expect(focusWrapMatch![1]).toContain('background: var(--bg-thread-focus);');
      expect(focusWrapMatch![1]).not.toContain('var(--accent-soft)');

      const opBadgeMatch = APP_CSS.match(/\.op-badge\s*\{([^}]+)\}/);
      expect(opBadgeMatch).not.toBeNull();
      expect(opBadgeMatch![1]).toContain('background: var(--op-badge-bg);');
      expect(opBadgeMatch![1]).toContain('color: var(--op-badge-fg);');
      expect(opBadgeMatch![1]).not.toContain('var(--accent-soft)');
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

    it('binds .mention-option active/hover and .mention-rel-pill to surface-safe tokens in app.css', () => {
      const optionActiveMatch = APP_CSS.match(
        /\.mention-option\.is-active,\s*\.mention-option:hover\s*\{([^}]+)\}/,
      );
      expect(optionActiveMatch).not.toBeNull();
      expect(optionActiveMatch![1]).toContain('background: var(--bg-option-active);');
      expect(optionActiveMatch![1]).toContain('box-shadow: inset 3px 0 0 var(--accent);');
      expect(optionActiveMatch![1]).not.toContain('var(--accent-soft)');

      const relPillMatch = APP_CSS.match(/\.mention-rel-pill\s*\{([^}]+)\}/);
      expect(relPillMatch).not.toBeNull();
      expect(relPillMatch![1]).toContain('background: var(--mention-rel-pill-bg);');
      expect(relPillMatch![1]).toContain('color: var(--mention-rel-pill-fg);');
      expect(relPillMatch![1]).toContain('border: 1px solid var(--border-subtle);');
      expect(relPillMatch![1]).not.toContain('var(--badge-bg)');
    });

    it('binds :focus-visible outline rules to --focus-ring instead of --accent', () => {
      const globalFocusMatch = APP_CSS.match(/(?:^|\n):focus-visible\s*\{([^}]+)\}/);
      expect(globalFocusMatch).not.toBeNull();
      expect(globalFocusMatch![1]).toContain('outline: 2.5px solid var(--focus-ring);');
      expect(globalFocusMatch![1]).not.toContain('var(--accent)');

      const stretchedTriggerMatch = APP_CSS.match(/\.stretched-card-trigger:focus-visible\s*\{([^}]+)\}/);
      expect(stretchedTriggerMatch).not.toBeNull();
      expect(stretchedTriggerMatch![1]).toContain('outline: 2.5px solid var(--focus-ring);');

      const stretchedCardMatch = APP_CSS.match(
        /\.stretched-card:has\(\.stretched-card-trigger:focus-visible\)\s*\{([^}]+)\}/,
      );
      expect(stretchedCardMatch).not.toBeNull();
      expect(stretchedCardMatch![1]).toContain('outline: 2.5px solid var(--focus-ring);');

      const focalSliderMatch = APP_CSS.match(/\.focal-picker-slider:focus-visible\s*\{([^}]+)\}/);
      expect(focalSliderMatch).not.toBeNull();
      expect(focalSliderMatch![1]).toContain('outline: 2px solid var(--focus-ring);');

      const accentOutlineMatches = APP_CSS.match(/outline\s*:[^;]*var\(--accent\)/g);
      expect(accentOutlineMatches).toBeNull();
    });

    it('binds secondary .btn border to --border-control while preserving primary, danger, and ghost overrides', () => {
      const btnMatch = APP_CSS.match(/(?:^|\n)\.btn\s*\{([^}]+)\}/);
      expect(btnMatch).not.toBeNull();
      expect(btnMatch![1]).toContain('border: 1px solid var(--border-control);');
      expect(btnMatch![1]).not.toContain('var(--border-subtle)');

      const primaryMatch = APP_CSS.match(/(?:^|\n)\.btn-primary\s*\{([^}]+)\}/);
      expect(primaryMatch).not.toBeNull();
      expect(primaryMatch![1]).toContain('border-color: var(--accent);');

      const dangerMatch = APP_CSS.match(/(?:^|\n)\.btn-danger\s*\{([^}]+)\}/);
      expect(dangerMatch).not.toBeNull();
      expect(dangerMatch![1]).toContain('border-color: var(--danger-bg);');

      const ghostMatch = APP_CSS.match(/(?:^|\n)\.btn-ghost\s*\{([^}]+)\}/);
      expect(ghostMatch).not.toBeNull();
      expect(ghostMatch![1]).toContain('border-color: transparent;');
    });

    it('replaces outline: none on focused inputs with transparent outline and --focus-ring border', () => {
      const inputFocusMatch = APP_CSS.match(/\.input:focus,\s*\.textarea:focus,\s*\.select:focus\s*\{([^}]+)\}/);
      expect(inputFocusMatch).not.toBeNull();
      expect(inputFocusMatch![1]).toContain('border-color: var(--focus-ring);');
      expect(inputFocusMatch![1]).toContain('outline: 2px solid transparent;');
      expect(inputFocusMatch![1]).toContain('outline-offset: 2px;');
      expect(inputFocusMatch![1]).not.toContain('outline: none');
    });

    it('defines a @media (forced-colors: active) fallback with Highlight outline for focus-visible and form inputs', () => {
      const forcedColorsIdx = APP_CSS.indexOf('@media (forced-colors: active)');
      expect(forcedColorsIdx).toBeGreaterThan(-1);
      const forcedColorsSlice = APP_CSS.slice(forcedColorsIdx);
      expect(forcedColorsSlice).toContain(':focus-visible');
      expect(forcedColorsSlice).toContain('.input:focus');
      expect(forcedColorsSlice).toContain('.textarea:focus');
      expect(forcedColorsSlice).toContain('.select:focus');
      expect(forcedColorsSlice).toContain('outline: 2px solid Highlight;');    });
  });
});
