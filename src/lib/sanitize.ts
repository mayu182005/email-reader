// Server-side HTML sanitizing for email bodies (FR-6, system spec section 6 "Body rendering").
import 'server-only';
import DOMPurify from 'isomorphic-dompurify';

/**
 * DOMPurify's defaults already remove <script>, <iframe>, event handler attributes (onerror, onclick...)
 * and javascript: URLs. We also forbid elements that would escape the body's container:
 * <style> (restyles the whole page) and form controls (phishing forms posting elsewhere).
 */
const FORBID_TAGS = [
  'script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'base', 'link', 'meta', 'style',
  'form', 'input', 'button', 'select', 'option', 'textarea',
];

/** Sanitizes an HTML email body; links open in a new tab with `rel="noopener noreferrer"`. */
export function sanitizeEmailHtml(html: string): string {
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A' && node.hasAttribute('href')) {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });
  try {
    return DOMPurify.sanitize(html, { FORBID_TAGS });
  } finally {
    DOMPurify.removeHook('afterSanitizeAttributes');
  }
}
