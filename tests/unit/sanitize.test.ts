import { describe, expect, it } from 'vitest';
import fixture from '../../mocks/graph/messages.json';
import { sanitizeEmailHtml } from '@/lib/sanitize';

describe('sanitizeEmailHtml (FR-6)', () => {
  it('FR-6: strips <script> elements', () => {
    expect(sanitizeEmailHtml('<p>Hi</p><script>window.__xss = true</script>')).toBe('<p>Hi</p>');
  });

  it('FR-6: strips event handlers such as onerror and onclick', () => {
    const out = sanitizeEmailHtml('<img src="x" onerror="window.__xss=true"><p onclick="x()">Hi</p>');
    expect(out).not.toMatch(/onerror|onclick/i);
    expect(out).toContain('<img src="x">');
  });

  it('FR-6: strips javascript: URLs', () => {
    const out = sanitizeEmailHtml('<a href="javascript:window.__xss=true">Verify</a>');
    expect(out).not.toContain('javascript:');
    expect(out).toContain('Verify');
  });

  it('FR-6: strips <iframe>, <object> and <embed>', () => {
    const out = sanitizeEmailHtml('<iframe src="https://example.com"></iframe><object data="x"></object><embed src="x">');
    expect(out).toBe('');
  });

  it('FR-6: strips <style> so the email cannot restyle the page', () => {
    expect(sanitizeEmailHtml('<p>a</p><style>body{display:none}</style><p>b</p>')).toBe('<p>a</p><p>b</p>');
  });

  it('FR-6: strips form controls (phishing forms)', () => {
    const out = sanitizeEmailHtml('<form action="https://evil.example"><input name="pw"><button>Go</button></form><p>ok</p>');
    expect(out).not.toMatch(/<form|<input|<button/);
    expect(out).toContain('<p>ok</p>');
  });

  it('FR-6: links open in a new tab with rel="noopener noreferrer"', () => {
    const out = sanitizeEmailHtml('<a href="https://example.com/help" target="_self">Help</a>');
    expect(out).toBe('<a href="https://example.com/help" target="_blank" rel="noopener noreferrer">Help</a>');
  });

  it('FR-6: anchors without href are left alone', () => {
    expect(sanitizeEmailHtml('<a name="top">Top</a>')).toBe('<a name="top">Top</a>');
  });

  it('FR-6: keeps ordinary formatting, inline styles and images', () => {
    const html = '<p style="color: red"><b>Bold</b> <i>it</i></p><ul><li>one</li></ul><img src="https://example.com/a.png" alt="a">';
    expect(sanitizeEmailHtml(html)).toBe(html);
  });

  it('FR-6: the hook does not leak into other DOMPurify calls', async () => {
    sanitizeEmailHtml('<a href="https://a.example">a</a>');
    const { default: DOMPurify } = await import('isomorphic-dompurify');
    expect(DOMPurify.sanitize('<a href="https://b.example">b</a>')).toBe('<a href="https://b.example">b</a>');
  });

  it('AC-4: the unsafe fixture body keeps its text and safe link but nothing that can run', () => {
    const unsafe = fixture.value.find((m) => m.id === 'AAMkAGI2TG97AAA=')!.body.content;
    const out = sanitizeEmailHtml(unsafe);
    expect(out).not.toMatch(/<script|onerror|javascript:|<iframe|__xss/i);
    expect(out).toContain('Please verify your account by clicking the link below.');
    expect(out).toContain('<a href="https://example.com/help" target="_blank" rel="noopener noreferrer">Help centre</a>');
  });
});
