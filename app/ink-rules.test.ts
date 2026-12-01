// Ink's rules, checked on every component (DESIGN.md, "Do's and Don'ts"):
// no lines anywhere, and no class left over from the Dawn system it replaced.
// The one outline allowed is the keyboard focus ring.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sources = import.meta.glob(['./**/*.tsx', '../components/**/*.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

// Read from disk: Vitest hands a test an empty string for an imported stylesheet.
const stylesheet = readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8');

/** Comments talk about borders and rings. Only the code is checked. */
function code(text: string): string {
  return text
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|\s)\/\/.*$/gm, ' ');
}

/** `md:hover:bg-card` gives `{ variants: ['md', 'hover'], utility: 'bg-card' }`. Colons inside `[...]` don't split. */
function parse(token: string): { variants: string[]; utility: string } {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of token) {
    if (char === '[') depth += 1;
    if (char === ']') depth -= 1;
    if (char === ':' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  return { variants: parts, utility: current.replace(/^[!-]/, '') };
}

const LINE = /^(border|ring|divide|outline)(-[\w[\]/.%#-]+)?$/;
const FOCUS = /focus/;

const DAWN = new RegExp(
  '^(' +
    [
      'bg-(sheet|band|nested|lift|slate|glass|dawn|primary|hairline|scrim|ok(-soft)?|warn(-soft)?|critical(-soft)?)',
      'text-(ok|warn|critical|critical-foreground|primary-foreground|signal-ink)',
      'stroke-(signal|warn|glass|ink-3|foreground)',
      'elev-(lift|overlay)',
      'type-(display|label|caption|action)',
      'rounded-note',
      'ease-dawn',
      'animate-fresh-dot',
    ].join('|') +
    ')(/\\d+)?$',
);

function findings(rule: (variants: string[], utility: string) => boolean): string[] {
  const found: string[] = [];
  for (const [file, text] of Object.entries(sources)) {
    for (const token of code(text).split(/[\s"'`{}()<>,;]+/)) {
      if (!token) continue;
      const { variants, utility } = parse(token);
      if (rule(variants, utility)) found.push(`${file}: ${token}`);
    }
  }
  return found;
}

describe('Ink rules', () => {
  it('reads the components', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(10);
  });

  it('draws no line: no border, ring, divide or outline class', () => {
    const lines = findings((variants, utility) => {
      if (!LINE.test(utility)) return false;
      if (utility === 'outline-none' || utility.startsWith('outline-offset-')) return false;
      // The focus ring is the one outline in the system.
      if (utility.startsWith('outline') && variants.some((variant) => FOCUS.test(variant))) return false;
      return true;
    });
    expect(lines).toEqual([]);
  });

  it('has no <hr>', () => {
    const rules = Object.entries(sources)
      .filter(([, text]) => /<hr[\s/>]/.test(code(text)))
      .map(([file]) => file);
    expect(rules).toEqual([]);
  });

  it('uses no class from the Dawn system', () => {
    expect(findings((_variants, utility) => DAWN.test(utility))).toEqual([]);
  });

  // A focus ring is drawn outside its element. A surface that set `--ring` on itself would draw
  // its own ring in the colour meant for its inside: black on the black card it sits on.
  it('sets the focus ring colour on a surface’s children, never on the surface', () => {
    expect(stylesheet).toContain('.on-inverse > *');
    const onSelf = [...stylesheet.matchAll(/([^{}]+)\{([^{}]*--ring:[^{}]*)\}/g)]
      .map((match) => (match[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, '').trim())
      .filter((selectors) => selectors.includes('.on-'))
      .filter((selectors) => !selectors.split(',').every((selector) => selector.trim().endsWith('> *')));
    expect(onSelf).toEqual([]);
  });

  // The page bar is the overlay in app/scrollbar.ts, so only html hides its native bar. Inner scrollers are restyled,
  // never hidden, in the surface's own ink, and keep the browser's bar in forced colours.
  describe('scrollbars', () => {
    const css = stylesheet.replace(/\/\*[\s\S]*?\*\//g, ' ');
    const blockAt = (from: number) => {
      let depth = 0;
      for (let at = css.indexOf('{', from); at < css.length; at++) {
        if (css[at] === '{') depth += 1;
        if (css[at] === '}' && --depth === 0) return css.slice(from, at + 1);
      }
      return css.slice(from);
    };
    const forcedStart = css.indexOf('@media not (forced-colors: active)');
    const custom = forcedStart === -1 ? '' : blockAt(forcedStart);

    it('hides a native bar only on html', () => {
      const hidden = [...css.matchAll(/([^{}]+)\{[^{}]*scrollbar-width:\s*none[^{}]*\}/g)].map((match) => (match[1] ?? '').trim());
      expect(hidden).toEqual(['html']);
      const gone = [...css.matchAll(/([^{}]+)\{[^{}]*display:\s*none[^{}]*\}/g)].map((match) => (match[1] ?? '').trim()).filter((selectors) => selectors.includes('::-webkit-scrollbar'));
      expect(gone).toEqual(['html::-webkit-scrollbar', '::-webkit-scrollbar-button']);
    });

    it('keeps every inner-scrollbar rule inside the forced-colours guard', () => {
      expect(custom).not.toBe('');
      // Every ::-webkit-scrollbar rule outside the guard, on any selector, other than html's own.
      const outside = css.replace(custom, '').replaceAll('html::-webkit-scrollbar', '');
      expect(outside).not.toMatch(/::-webkit-scrollbar/);
      expect(outside).not.toMatch(/scrollbar-color/);
      expect(custom).toMatch(/@supports not selector\(::-webkit-scrollbar\)/);
    });

    it('colours the thumb from the surface\'s ink, never a literal colour', () => {
      const thumbs = [...custom.matchAll(/::-webkit-scrollbar-thumb[^{]*\{([^{}]*)\}/g)].map((match) => match[1] ?? '');
      expect(thumbs.length).toBe(2);
      expect(thumbs[0]).toMatch(/background:\s*var\(--ink-3\)/);
      expect(thumbs[1]).toMatch(/background-color:\s*var\(--ink-2\)/);
      expect(custom).toMatch(/scrollbar-color:\s*var\(--ink-3\) transparent/);
      expect(custom).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|oklch\(/i);
    });
  });

  it('sets no inline style: the style policy has no unsafe-inline', () => {
    const styled = Object.entries(sources)
      .filter(([, text]) => /\sstyle=\{/.test(code(text)))
      .map(([file]) => file);
    expect(styled).toEqual([]);
  });

  describe('asking the user', () => {
    // Every file of app code, scripts too: an ask can hide in a .ts helper.
    const allCode = import.meta.glob(['./**/*.{ts,tsx}', '../components/**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>;
    /** The browser's own confirm, called in any spelling. Not a `.confirm(` of our own, like a sentence builder. */
    const BROWSER_CONFIRM = /\b(?:window|globalThis|self)\.confirm\s*\(|(?<![.\w$])confirm\s*\(/;

    it('finds the browser confirm however it is called, and nothing of ours', () => {
      for (const call of ['window.confirm(text)', 'globalThis.confirm(text)', 'self.confirm(text)', 'confirm(text)', 'if (!confirm (text))']) {
        expect(BROWSER_CONFIRM.test(call)).toBe(true);
      }
      for (const ours of ['askConfirm(options)', 'r.confirm(1, 2)', 'strings.confirm.leave', '{ confirm: words.verb }']) {
        expect(BROWSER_CONFIRM.test(ours)).toBe(false);
      }
    });

    it('never calls the browser confirm: every ask is askConfirm or askLeave (app/confirm.ts)', () => {
      expect(Object.keys(allCode).length).toBeGreaterThan(Object.keys(sources).length);
      const found = Object.entries(allCode)
        .filter(([, text]) => BROWSER_CONFIRM.test(code(text)))
        .map(([file]) => file);
      expect(found).toEqual([]);
    });
  });

  describe('checkboxes', () => {
    /** A checkbox input in any spelling: double, single or back quotes, with or without braces, any case. */
    const CHECKBOX_INPUT = /\btype\s*=\s*\{?\s*["'`]checkbox["'`]\s*\}?/i;
    const isCheckbox = (file: string) => file.endsWith('/components/Checkbox.tsx');

    it('finds a checkbox input however its type is spelled', () => {
      for (const spelling of ['type="checkbox"', "type='checkbox'", 'type={"checkbox"}', "type={'checkbox'}", 'type={`checkbox`}', 'type = "CheckBox"']) {
        expect(CHECKBOX_INPUT.test(spelling)).toBe(true);
      }
      expect(CHECKBOX_INPUT.test('type="radio"')).toBe(false);
    });

    it('draws every checkbox with components/Checkbox.tsx: no other file holds a checkbox input', () => {
      const found = Object.entries(sources)
        .filter(([file, text]) => !isCheckbox(file) && CHECKBOX_INPUT.test(code(text)))
        .map(([file]) => file);
      expect(found).toEqual([]);
    });

    it('gives the browser its own box back in forced colours, and hides the glyph there', () => {
      const entry = Object.entries(sources).find(([file]) => isCheckbox(file));
      expect(entry).toBeDefined();
      const text = code(entry?.[1] ?? '');
      expect(text).toMatch(/className="[^"]*\bappearance-none\b[^"]*\bforced-colors:appearance-auto\b[^"]*"/);
      expect(text).toMatch(/<svg[^>]*\bforced-colors:hidden\b/);
    });
  });
});
