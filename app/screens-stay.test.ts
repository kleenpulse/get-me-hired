import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// A screen stays when another tab saves, and only the piece a read made untrue starts over. It takes a browser and a
// second tab to run whole: these hold where each rule stands.
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const app = source('./App.tsx');
const card = source('../components/LeadCard.tsx');
const panel = source('../components/LeadPanel.tsx');
const today = source('./screens/Today.tsx');
const board = source('./screens/Board.tsx');

/** The text from one mark up to the next one after it. */
const part = (code: string, from: string, to: string) => {
  const start = code.indexOf(from);
  expect(start, from).toBeGreaterThanOrEqual(0);
  const end = code.indexOf(to, start);
  expect(end, to).toBeGreaterThan(start);
  return code.slice(start, end + to.length);
};

describe('a screen is drawn from nothing only when the tab starts over', () => {
  it('five screens are keyed by it, none by each read, and on Data only the card that reads the folder link is', () => {
    for (const name of ['Today', 'Board', 'History', 'Data', 'Settings']) expect(app).toContain(`<${name} key={starts} />`);
    expect(app).not.toMatch(/key=\{reloads\}/);
    const data = source('./screens/Data.tsx');
    expect(data.match(/key=\{reloads\}/g)).toHaveLength(1);
    expect(data).toContain('<FolderCard key={reloads} last={lastLink} />');
  });
});

describe('the delete question, open while another tab saves', () => {
  it('lists the reports from the data as it is now, and sends the list as last drawn', () => {
    expect(card).toContain('useMemo(() => (asking ? reportsStillNaming(data, lead.key, index, person.name) : NO_REPORTS), [asking, data, lead.key, index, person.name])');
    expect(card).not.toContain('setNaming');
    expect(part(card, 'const remove = async (block: boolean) => {', '\n  };')).toContain('ticked ? naming : []');
  });

  it('another list takes the tick off and starts the question’s time again', () => {
    const effect = part(card, 'const listed = naming.map(', '}, [asking, listed]);');
    // The text too: a tick given for a report that has other words now was given for another report.
    expect(effect).toContain('${report.at}|${report.reportName}|${report.text}');
    expect(effect).toContain('openedAt.current = asking ? performance.now() : Infinity;');
    expect(effect).toContain('setDropNaming(false);');
    expect(card.match(/openedAt\.current = /g)).toHaveLength(1);
  });

  it('is drawn in the page’s body: a card moved in Today’s list would end its modal dialog', () => {
    expect(part(card, '{createPortal(', 'document.body,')).toContain('<dialog');
    expect(card.match(/<dialog\b/g)).toHaveLength(1);
  });

  it('a person gone while their block held the focus gives it to the people section, and only then', () => {
    const effect = part(card, 'if (focusedPerson.current === null', '}, [lead.people]);');
    expect(effect).toContain('const fell = focusFell(document.activeElement, document.body);');
    expect(effect).toContain('if (fell || gone) focusedPerson.current = null;');
    expect(effect).toContain('if (fell && gone) people.current?.focus();');
    // Told when the focus leaves the block too, or it would be taken from wherever the user went since.
    expect(card).toContain('onHold={(held) => (focusedPerson.current = held ? person.name : null)}');
    const block = part(card, '<li\n      onFocus={() => onHold(true)}', '>\n');
    expect(block).toContain('onBlur={(event) => focusLeft(event.target, document.activeElement) && onHold(false)}');
  });

  it('a card gone from Today gives the focus on only while it holds it, by the cards as last drawn', () => {
    const item = part(today, 'onFocus={() => (focusedCard.current = entry.lead.key)}', '}}\n');
    expect(item).toContain('if (focusLeft(event.target, document.activeElement)) focusedCard.current = null;');
    const effect = part(today, 'const keys = shown.map(', '}, [shown]);');
    // Read before this drawing's own keys take its place.
    expect(effect).toContain('const before = [...drawnKeys.current];\n    drawnKeys.current = new Set(keys);\n');
    expect(effect).toContain('focusAfterLeave(focusedCard.current, before, keys, fell);');
    // A card still there can have lost it too: another tab marked the person emailed, and that button went.
    expect(effect).toContain("if (fell || !keys.includes(focusedCard.current ?? '')) focusedCard.current = null;");
  });
});

describe('the offer to clear a folder’s copies', () => {
  it('is held by the screen, never by the card or the panel, which can go while it is open', () => {
    for (const code of [today, board]) {
      expect(code).toContain('const clearing = useClearOffer();');
      expect(code).toContain('onOffer={clearing.offer}');
      expect(code).toContain('{clearing.dialog}');
    }
    for (const code of [card, panel]) expect(code).not.toMatch(/useClearOffer\(|<ClearOfferDialog/);
    // Beside the panel, not in it.
    expect(board).toMatch(/onOffer=\{clearing\.offer\} \/>\}\n\s+\{clearing\.dialog\}/);
  });

  it('comes after the focus went to the people section, where it gives it back', () => {
    const told = part(card, 'onDeleted={(message, failed, offer, left, done) => {', '\n                }}');
    expect(told.indexOf('people.current?.focus();')).toBeGreaterThan(0);
    expect(told.indexOf('people.current?.focus();')).toBeLessThan(told.indexOf('if (offer) onOffer(offer);'));
  });
});

describe('what a delete says', () => {
  it('is drawn, and then brought on the screen, since the focus shows the middle of a section taller than it', () => {
    const told = part(card, 'onDeleted={(message, failed, offer, left, done) => {', '\n                }}');
    const order = ['flushSync(() => {', "setNotDeleted(failed ? message : '');", 'people.current?.focus();', "if (failed || left || done) notes.current?.scrollIntoView({ block: 'nearest' });", 'if (offer) onOffer(offer);'];
    const places = order.map((line) => told.indexOf(line));
    expect(places[0]).toBeGreaterThan(0);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    // The part brought there holds each sentence.
    const box = part(card, '<div ref={notes}', '\n        </div>');
    for (const said of ['{notDeleted}', '{doneNote}', '{leftNote}']) expect(box).toContain(said);
  });
});

describe('the Board, when the lead in hand is changed in another tab', () => {
  it('forgets the open lead when it is gone, so its panel never opens by itself', () => {
    const effect = part(board, 'if (openKey === null || open) return;', '}, [openKey, open]);');
    expect(effect).toContain('setOpenKey(null);');
    expect(effect).toContain("if (focusFell(document.activeElement, document.body)) document.getElementById('main')?.focus();");
  });

  it('ends a drag and the Not now question once the lead isn’t where they began', () => {
    expect(board).toContain('const notNowFor = leadStillAt(data.leads, notNowAt);');
    expect(board).toContain('const dragged = leadStillAt(data.leads, dragAt);');
    const drag = part(board, 'if (!dragAt || dragged) return;', '}, [dragAt, dragged]);');
    expect(drag).toContain('setDragAt(null);');
    expect(drag).toContain('setDropOn(null);');
    const question = part(board, 'if (!notNowAt || notNowFor) return;', '}, [notNowAt, notNowFor]);');
    expect(question.indexOf('dialog.current?.close();')).toBeGreaterThan(0);
    // After the close, which gives the focus back to where it was before the question.
    expect(question.indexOf('dialog.current?.close();')).toBeLessThan(question.indexOf('.focus();'));
  });

  it('an answer forgets the question before the move, which isn’t a change made elsewhere', () => {
    const submit = part(board, 'if (!dateOk) return;', "moved(notNowFor, 'not-now', returnOn);");
    expect(submit).toContain('setNotNowAt(null);');
  });
});
