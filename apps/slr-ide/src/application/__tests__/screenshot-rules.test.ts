import { describe, it, expect } from 'vitest';
import { evaluateScreenshotRules } from '../../../e2e/helpers/screenshot-rules';

interface MockNode {
  nodeType: number;
  nodeValue?: string | null;
  tagName?: string;
  attributes?: Record<string, string>;
  childNodes: MockNode[];
  textContent?: string;
  innerText?: string;
  offsetParent?: object | null;
  style?: Record<string, string>;
  scrollHeight?: number;
  scrollWidth?: number;
  clientHeight?: number;
  clientWidth?: number;
  hasAttribute?: (name: string) => boolean;
  getAttribute?: (name: string) => string | null;
}

function createTextNode(text: string): MockNode {
  return {
    nodeType: 3,
    nodeValue: text,
    childNodes: [],
  };
}

function createElement(
  tagName: string,
  attrs: Record<string, string> = {},
  children: MockNode[] = [],
  props: Partial<MockNode> = {}
): MockNode {
  const node: MockNode = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    attributes: attrs,
    childNodes: children,
    textContent: children.map((c) => c.textContent ?? c.nodeValue ?? '').join(''),
    innerText: children.map((c) => c.innerText ?? c.nodeValue ?? '').join(' '),
    offsetParent: {},
    hasAttribute(name: string) {
      return Object.prototype.hasOwnProperty.call(attrs, name);
    },
    getAttribute(name: string) {
      return attrs[name] ?? null;
    },
    ...props,
  };
  return node;
}

function createMockDocWin(bodyChildren: MockNode[] = [], winProps: Record<string, unknown> = {}) {
  const body = createElement('BODY', {}, bodyChildren);

  function queryAll(root: MockNode, selector: string): MockNode[] {
    const results: MockNode[] = [];

    function search(node: MockNode) {
      if (selector === '[data-sonner-toast]') {
        if (node.hasAttribute?.('data-sonner-toast')) results.push(node);
      } else if (selector.includes('h1, h2, h3, h4, h5, h6')) {
        const tag = node.tagName?.toLowerCase() ?? '';
        const role = node.getAttribute?.('role') ?? '';
        if (['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(tag) || role === 'heading') {
          results.push(node);
        }
      } else if (selector.includes('role="status"')) {
        const role = node.getAttribute?.('role') ?? '';
        if (role === 'status') results.push(node);
      } else if (selector.includes('select')) {
        const tag = node.tagName?.toLowerCase() ?? '';
        const id = node.getAttribute?.('id') ?? '';
        const aria = node.getAttribute?.('aria-label') ?? '';
        if (tag === 'select' && (/project/i.test(id) || /project/i.test(aria))) {
          results.push(node);
        }
      }
      for (const child of node.childNodes) {
        search(child);
      }
    }
    search(root);
    return results;
  }

  const docEl = createElement('HTML', {}, [body], {
    scrollHeight: 800,
    scrollWidth: 1440,
    clientHeight: 900,
    clientWidth: 1440,
  });

  const doc = {
    body,
    documentElement: docEl,
    scrollingElement: docEl,
    querySelectorAll(sel: string) {
      return queryAll(body, sel);
    },
  } as unknown as Document;

  const win = {
    innerHeight: 900,
    innerWidth: 1440,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    ...winProps,
  } as unknown as Window;

  return { doc, win, docEl };
}

describe('Screenshot Helper Rules Checker (Checkpoint D Section A)', () => {
  it('passes on a clean compliant page with valid UI prose and data-identifiers', () => {
    const { doc, win } = createMockDocWin([
      createElement('H1', {}, [createTextNode('Protocol Version & Codebook')]),
      createElement('MAIN', {}, [
        createElement('P', {}, [createTextNode('Stage 1 screening is completed with high agreement.')]),
        createElement('DIV', { 'data-identifier': 'true' }, [createTextNode('STAGE_1_TA_PROMPT_HASH_A1B2C3D4')]),
      ]),
    ]);

    const violations = evaluateScreenshotRules(doc, win, 'test.png');
    expect(violations).toEqual([]);
  });

  it('Rule 1: fails on raw uppercase enum codes in visible UI text (allow-list: none)', () => {
    const { doc, win } = createMockDocWin([
      createElement('P', {}, [createTextNode('Item status: STAGE_3 · PILOT')]),
    ]);

    const violations = evaluateScreenshotRules(doc, win, 'test.png');
    const r1 = violations.find((v) => v.rule === 1);
    expect(r1).toBeDefined();
    expect(r1?.offendingText).toContain('STAGE_3');
  });

  it('Rule 1: ignores raw codes inside elements with data-identifier attribute', () => {
    const { doc, win } = createMockDocWin([
      createElement('SPAN', { 'data-identifier': 'true' }, [createTextNode('STAGE_1_RAW_PROMPT_HASH')]),
    ]);

    const violations = evaluateScreenshotRules(doc, win, 'test.png');
    expect(violations.filter((v) => v.rule === 1)).toEqual([]);
  });

  it('Rule 2: fails when Sonner toast is visible on non-toast screenshot', () => {
    const { doc, win } = createMockDocWin([
      createElement('DIV', { 'data-sonner-toast': 'true' }, [createTextNode('Project created')]),
    ]);

    const violations = evaluateScreenshotRules(doc, win, 'runs-1440x900-light.png');
    const r2 = violations.find((v) => v.rule === 2);
    expect(r2).toBeDefined();
    expect(r2?.message).toContain('Visible toast detected on non-toast screenshot');
  });

  it('Rule 2: allows Sonner toast on dedicated toast screenshots', () => {
    const { doc, win } = createMockDocWin([
      createElement('DIV', { 'data-sonner-toast': 'true' }, [createTextNode('Project created')]),
    ]);

    const violations = evaluateScreenshotRules(doc, win, 'runs-toast-1440x900-light.png');
    expect(violations.filter((v) => v.rule === 2)).toEqual([]);
  });

  it('Rule 3: fails when persistent success banner (role="status" inside main) is visible', () => {
    const { doc, win } = createMockDocWin([
      createElement('MAIN', {}, [
        createElement('DIV', { role: 'status' }, [createTextNode('Started Stage 3 run for 20 records')]),
      ]),
    ]);

    const violations = evaluateScreenshotRules(doc, win, 'runs-1440x900-light.png');
    const r3 = violations.find((v) => v.rule === 3);
    expect(r3).toBeDefined();
    expect(r3?.message).toContain('Persistent success banner ([role="status"]) inside main area');
  });

  it('Rule 4: fails when project selector exists inside main work area', () => {
    const { doc, win } = createMockDocWin([
      createElement('MAIN', {}, [
        createElement('SELECT', { id: 'select-project-id' }, []),
      ]),
    ]);

    const violations = evaluateScreenshotRules(doc, win, 'runs-1440x900-light.png');
    const r4 = violations.find((v) => v.rule === 4);
    expect(r4).toBeDefined();
    expect(r4?.message).toContain('Project selector found inside main area');
  });

  it('Rule 5: fails on vertical page scroll (scrollHeight > innerHeight)', () => {
    const { doc, win, docEl } = createMockDocWin([], { innerHeight: 900 });
    docEl.scrollHeight = 1250;

    const violations = evaluateScreenshotRules(doc, win, 'test.png');
    const r5 = violations.find((v) => v.rule === 5 && v.message.includes('scrolls vertically'));
    expect(r5).toBeDefined();
    expect(r5?.offendingText).toContain('scrollHeight: 1250');
  });

  it('Rule 5: fails on horizontal page overflow (scrollWidth > clientWidth)', () => {
    const { doc, win, docEl } = createMockDocWin([], { innerWidth: 1440 });
    docEl.scrollWidth = 1600;
    docEl.clientWidth = 1440;

    const violations = evaluateScreenshotRules(doc, win, 'test.png');
    const r5 = violations.find((v) => v.rule === 5 && v.message.includes('overflows horizontally'));
    expect(r5).toBeDefined();
    expect(r5?.offendingText).toContain('scrollWidth: 1600');
  });

  it('Rule 6: fails on milestone or capability codes in headings (e.g. M7, C12)', () => {
    const { doc, win } = createMockDocWin([
      createElement('H2', {}, [createTextNode('Snowballing (C12) & Other Methods')]),
    ]);

    const violations = evaluateScreenshotRules(doc, win, 'test.png');
    const r6 = violations.find((v) => v.rule === 6);
    expect(r6).toBeDefined();
    expect(r6?.offendingText).toContain('Snowballing (C12) & Other Methods');
  });
});
