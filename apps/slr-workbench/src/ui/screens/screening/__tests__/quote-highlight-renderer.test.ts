import { describe, expect, it } from 'vitest';
import * as React from 'react';
import { renderTextWithHighlightedQuotes } from '../quote-highlight-renderer';
import type { QuoteCheckResult } from '@/domain/screening/types';

describe('renderTextWithHighlightedQuotes', () => {
  const sampleAbstract =
    'In this work we propose the concept of predictive simulation, which elevates from the testbed. ' +
    'Based on this testbed, we introduce a novel strategy.';

  it('renders separate highlighted marks for multi-segment quotes with ellipsis', () => {
    const quoteCheck: QuoteCheckResult = {
      criterionCode: 'EC-3',
      quote: 'predictive simulation... novel strategy',
      quoteVerified: true,
      matchType: 'ELLIPSIS',
      similarityScore: 1,
      page: null,
    };

    const rendered = renderTextWithHighlightedQuotes(sampleAbstract, [quoteCheck], false);
    expect(React.isValidElement(rendered)).toBe(true);

    const children = React.Children.toArray((rendered as React.ReactElement<{ children: React.ReactNode }>).props.children);
    // Find mark elements
    const marks: string[] = [];
    for (const child of children) {
      if (React.isValidElement(child) && child.type === React.Fragment) {
        const fragChildren = React.Children.toArray((child as React.ReactElement<{ children: React.ReactNode }>).props.children);
        for (const fc of fragChildren) {
          if (React.isValidElement(fc) && fc.type === 'mark') {
            marks.push((fc as React.ReactElement<{ children: React.ReactNode }>).props.children as string);
          }
        }
      }
    }

    expect(marks).toHaveLength(2);
    expect(marks[0]).toBe('predictive simulation');
    expect(marks[1]).toBe('novel strategy');
  });

  it('strips boundary outer quotes for single quote highlight', () => {
    const quoteCheck: QuoteCheckResult = {
      criterionCode: 'EC-3',
      quote: '"novel strategy"',
      quoteVerified: true,
      matchType: 'EXACT',
      similarityScore: 1,
      page: null,
    };

    const rendered = renderTextWithHighlightedQuotes(sampleAbstract, [quoteCheck], false);
    expect(React.isValidElement(rendered)).toBe(true);

    const children = React.Children.toArray((rendered as React.ReactElement<{ children: React.ReactNode }>).props.children);
    const marks: string[] = [];
    for (const child of children) {
      if (React.isValidElement(child) && child.type === React.Fragment) {
        const fragChildren = React.Children.toArray((child as React.ReactElement<{ children: React.ReactNode }>).props.children);
        for (const fc of fragChildren) {
          if (React.isValidElement(fc) && fc.type === 'mark') {
            marks.push((fc as React.ReactElement<{ children: React.ReactNode }>).props.children as string);
          }
        }
      }
    }
    expect(marks).toEqual(['novel strategy']);
  });

  it('returns plain text when hideAi is true or text is empty', () => {
    const quoteCheck: QuoteCheckResult = {
      criterionCode: 'EC-3',
      quote: 'predictive simulation',
      quoteVerified: true,
      matchType: 'EXACT',
      similarityScore: 1,
      page: null,
    };

    expect(renderTextWithHighlightedQuotes(sampleAbstract, [quoteCheck], true)).toBe(sampleAbstract);
    expect(renderTextWithHighlightedQuotes('', [quoteCheck], false)).toBe('No text available.');
  });

  it('returns plain text when showHighlights is false', () => {
    const quoteCheck: QuoteCheckResult = {
      criterionCode: 'EC-3',
      quote: 'predictive simulation',
      quoteVerified: true,
      matchType: 'EXACT',
      similarityScore: 1,
      page: null,
    };

    const rendered = renderTextWithHighlightedQuotes(sampleAbstract, [quoteCheck], false, undefined, false);
    expect(rendered).toBe(sampleAbstract);
  });

  it('applies high-contrast CSS variable tokens to mark elements', () => {
    const quoteCheck: QuoteCheckResult = {
      criterionCode: 'EC-3',
      quote: 'predictive simulation',
      quoteVerified: true,
      matchType: 'EXACT',
      similarityScore: 1,
      page: null,
    };

    const rendered = renderTextWithHighlightedQuotes(sampleAbstract, [quoteCheck], false, undefined, true);
    expect(React.isValidElement(rendered)).toBe(true);
    const children = React.Children.toArray((rendered as React.ReactElement<{ children: React.ReactNode }>).props.children);
    let foundMarkClass = '';
    for (const child of children) {
      if (React.isValidElement(child) && child.type === React.Fragment) {
        const fragChildren = React.Children.toArray((child as React.ReactElement<{ children: React.ReactNode }>).props.children);
        for (const fc of fragChildren) {
          if (React.isValidElement(fc) && fc.type === 'mark') {
            foundMarkClass = (fc as React.ReactElement<{ className: string }>).props.className;
          }
        }
      }
    }
    expect(foundMarkClass).toContain('bg-[var(--quote-verified-bg)]');
    expect(foundMarkClass).toContain('text-[var(--quote-verified-text)]');
    expect(foundMarkClass).toContain('border-[var(--quote-verified-border)]');
  });

  it('falls back to resolveHighlightRangesOnPage for hyphenated multi-line quotes', () => {
    const hyphenText =
      'Background: This study introduces a digital-twin frame-\nwork for real-time control of power converters.';
    const quoteCheck: QuoteCheckResult = {
      criterionCode: 'EC-1',
      quote: 'introduces a digital-twin framework for real-time control',
      quoteVerified: true,
      matchType: 'EXACT',
      similarityScore: 1,
      page: 1,
    };

    const rendered = renderTextWithHighlightedQuotes(hyphenText, [quoteCheck], false, undefined, true);
    expect(React.isValidElement(rendered)).toBe(true);
    const children = React.Children.toArray((rendered as React.ReactElement<{ children: React.ReactNode }>).props.children);
    let markText = '';
    for (const child of children) {
      if (React.isValidElement(child) && child.type === React.Fragment) {
        const fragChildren = React.Children.toArray((child as React.ReactElement<{ children: React.ReactNode }>).props.children);
        for (const fc of fragChildren) {
          if (React.isValidElement(fc) && fc.type === 'mark') {
            markText = String((fc as React.ReactElement<{ children: React.ReactNode }>).props.children);
          }
        }
      }
    }
    expect(markText).toContain('frame-\nwork');
  });
});
