export interface ScreenshotRuleViolation {
  readonly rule: number;
  readonly message: string;
  readonly offendingText?: string;
}

export function evaluateScreenshotRules(
  doc: Document,
  win: Window,
  fileName: string
): ScreenshotRuleViolation[] {
  const violations: ScreenshotRuleViolation[] = [];

  // 1. Raw codes: /\b[A-Z][A-Z0-9]+_[A-Z0-9_]+\b/, /\b[a-z]+_[a-z_]+\b/ outside [data-identifier],
  // whole-word uppercase status (COMPLETED, SUCCEEDED, FROZEN, INCLUDED, MOCK, GEMINI, PILOT),
  // and any all-caps word of >= 4 letters outside an allow-list of real acronyms.
  const upperSnakeRegex = /\b[A-Z][A-Z0-9]+_[A-Z0-9_]+\b/g;
  const lowerSnakeRegex = /\b[a-z0-9]+_[a-z0-9_]+\b/g;
  const upperStatusRegex = /\b(COMPLETED|SUCCEEDED|FROZEN|INCLUDED|MOCK|GEMINI|PILOT)\b/g;
  const allCapsFourPlusRegex = /\b[A-Z]{4,}\b/g;

  const allowedAcronyms = new Set([
    'PRISMA',
    'IEEE',
    'DOI',
    'SHA',
    'CSV',
    'RIS',
    'PDF',
    'API',
    'MCU',
    'SBC',
    'FPGA',
    'HIL',
    'USD',
    'JSON',
    'SVG',
    'BIBTEX',
    'KPI',
    'HTML',
    'HTTP',
    'HTTPS',
    'URL',
    'E2E',
    'WCET',
    'ITCM',
    'DTCM',
    'ARM',
    'PLC',
    'BIM',
    'SIL',
    'REST',
    'CORS',
    'UUID',
    'MIME',
    'SEMVER',
    'STEM',
    'AGRI',
    'HMAC',
    'RTOS',
    'PBKDF2',
    'MQTT',
    'WIFI',
    'UART',
    'CORTEX',
    'MIMO',
    'TINYML',
    'MATLAB',
    'CMSIS',
    'SIMD',
    'SRAM',
    'HSEM',
    'IGBT',
    'SVPWM',
    'NRMSE',
    'IWDG',
    'PMSM',
    'VIII',
    'BOTH',
    'TITLE',
    'LATENCY',
    'PABAK',
    'MPPT',
  ]);

  function collectTextOutsideIdentifiers(root: Element): string[] {
    const texts: string[] = [];
    function walk(node: Node) {
      if (node.nodeType === 1) {
        const el = node as Element;
        if (el.hasAttribute('data-identifier') || el.getAttribute('data-identifier') !== null) {
          return;
        }
        if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
        for (let i = 0; i < el.childNodes.length; i++) {
          const child = el.childNodes[i];
          if (child) walk(child);
        }
      } else if (node.nodeType === 3) {
        const val = node.nodeValue;
        if (val && val.trim().length > 0) {
          texts.push(val);
        }
      }
    }
    walk(root);
    return texts;
  }

  const collected = doc.body ? collectTextOutsideIdentifiers(doc.body) : [];
  const bodyText = collected.join(' ');

  const upperMatches = Array.from(new Set(bodyText.match(upperSnakeRegex) ?? []));
  if (upperMatches.length > 0) {
    violations.push({
      rule: 1,
      message: `Raw uppercase snake_case code(s) outside [data-identifier]: ${upperMatches.join(', ')}`,
      offendingText: upperMatches.join(', '),
    });
  }

  const lowerMatches = Array.from(new Set(bodyText.match(lowerSnakeRegex) ?? []));
  if (lowerMatches.length > 0) {
    violations.push({
      rule: 1,
      message: `Raw lowercase snake_case code(s) outside [data-identifier]: ${lowerMatches.join(', ')}`,
      offendingText: lowerMatches.join(', '),
    });
  }

  const statusMatches = Array.from(new Set(bodyText.match(upperStatusRegex) ?? []));
  if (statusMatches.length > 0) {
    violations.push({
      rule: 1,
      message: `Raw uppercase status code(s): ${statusMatches.join(', ')}`,
      offendingText: statusMatches.join(', '),
    });
  }

  const rawFourPlus = Array.from(new Set(bodyText.match(allCapsFourPlusRegex) ?? []));
  const disallowedAllCaps = rawFourPlus.filter(
    (w) => !allowedAcronyms.has(w)
  );
  if (disallowedAllCaps.length > 0) {
    violations.push({
      rule: 1,
      message: `Raw all-caps word(s) of >= 4 letters outside [data-identifier]: ${disallowedAllCaps.join(', ')}`,
      offendingText: disallowedAllCaps.join(', '),
    });
  }

  // 2. Toast visible unless screenshot name includes -toast
  const isToastScreenshot = fileName.includes('-toast');
  if (!isToastScreenshot) {
    const toasts = doc.querySelectorAll('[data-sonner-toast]');
    for (const t of Array.from(toasts)) {
      const el = t as HTMLElement;
      const isVisible =
        el.offsetParent !== null ||
        (win.getComputedStyle ? win.getComputedStyle(el).display !== 'none' && win.getComputedStyle(el).visibility !== 'hidden' : true);
      const text = el.innerText ?? el.textContent ?? '';
      if (isVisible && text.trim()) {
        violations.push({
          rule: 2,
          message: `Visible toast detected on non-toast screenshot: "${text.trim()}"`,
          offendingText: text.trim(),
        });
        break;
      }
    }
  }

  // 3. Persistent success banner is visible (role="status" inside main area)
  const mainBanners = doc.querySelectorAll(
    'main [role="status"], [role="main"] [role="status"], #main-content [role="status"]'
  );
  for (const b of Array.from(mainBanners)) {
    const el = b as HTMLElement;
    const isVisible =
      el.offsetParent !== null ||
      (win.getComputedStyle ? win.getComputedStyle(el).display !== 'none' && win.getComputedStyle(el).visibility !== 'hidden' : true);
    const text = el.innerText ?? el.textContent ?? '';
    if (isVisible && text.trim()) {
      violations.push({
        rule: 3,
        message: `Persistent success banner ([role="status"]) inside main area: "${text.trim()}"`,
        offendingText: text.trim(),
      });
      break;
    }
  }

  // 4. Project selector in main area
  const mainProjectSelectors = doc.querySelectorAll(
    'main select[id*="project" i], main select[aria-label*="project" i], [role="main"] select[id*="project" i], [role="main"] select[aria-label*="project" i]'
  );
  if (mainProjectSelectors.length > 0) {
    const first = mainProjectSelectors[0] as HTMLElement;
    violations.push({
      rule: 4,
      message: `Project selector found inside main area (only allowed in top bar). Found ${mainProjectSelectors.length} selector(s).`,
      offendingText: first.outerHTML?.slice(0, 100),
    });
  }

  // 5. Page scrolls (scrollHeight > innerHeight) or overflows horizontally
  const docEl = doc.documentElement;
  const scrollingEl = doc.scrollingElement || docEl;
  if (scrollingEl && win.innerHeight && scrollingEl.scrollHeight > win.innerHeight) {
    violations.push({
      rule: 5,
      message: `Page scrolls vertically: scrollHeight (${scrollingEl.scrollHeight}px) > innerHeight (${win.innerHeight}px)`,
      offendingText: `scrollHeight: ${scrollingEl.scrollHeight}, innerHeight: ${win.innerHeight}`,
    });
  }
  if (
    docEl &&
    ((docEl.clientWidth && docEl.scrollWidth > docEl.clientWidth) ||
      (win.innerWidth && scrollingEl && scrollingEl.scrollWidth > win.innerWidth))
  ) {
    violations.push({
      rule: 5,
      message: `Page overflows horizontally: scrollWidth (${docEl.scrollWidth}px) > clientWidth (${docEl.clientWidth}px)`,
      offendingText: `scrollWidth: ${docEl.scrollWidth}, clientWidth: ${docEl.clientWidth}`,
    });
  }

  // 6. Milestone or capability codes appear in visible text in headings (/\b(M\d|C\d{1,2})\b/)
  const headings = doc.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]');
  const headingCodeRegex = /\b(M\d|C\d{1,2})\b/;
  for (const h of Array.from(headings)) {
    const text = (h as HTMLElement).innerText ?? (h as HTMLElement).textContent ?? '';
    const match = text.match(headingCodeRegex);
    if (match) {
      violations.push({
        rule: 6,
        message: `Milestone/capability code "${match[1]}" found in heading: "${text.trim()}"`,
        offendingText: text.trim(),
      });
    }
  }

  return violations;
}
