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

  it('sets no inline style: the style policy has no unsafe-inline', () => {
    const styled = Object.entries(sources)
      .filter(([, text]) => /\sstyle=\{/.test(code(text)))
      .map(([file]) => file);
    expect(styled).toEqual([]);
  });
});
