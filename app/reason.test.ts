// The reason line is how a screen says why it refused something (DESIGN.md, Reason line).

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Reason } from '@/components/ui';

describe('the reason line', () => {
  it('is announced when it answers a button press (WCAG 4.1.3)', () => {
    const html = renderToStaticMarkup(createElement(Reason, { alert: true, children: 'Pick a value first.' }));
    expect(html).toMatch(/^<p role="alert"/);
    expect(html).toContain('Pick a value first.');
  });

  it('is plain text when a field points at it with aria-describedby', () => {
    expect(renderToStaticMarkup(createElement(Reason, { id: 'x-problem', children: 'Fill this in.' }))).not.toContain('role=');
  });
});
