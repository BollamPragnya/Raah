import sanitizeHtml from 'sanitize-html';

/**
 * The formatting an editor may use in a rich-text block. Everything else (script, style, iframe, img, event handlers,
 * javascript: and data: links) is removed before the block is saved. Kept identical to the storefront's renderer
 * (apps/customer-web/src/components/common/blocks.tsx), which cleans again on display.
 */
export function cleanRichText(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li', 'a', 'h2', 'h3', 'h4', 'blockquote', 'hr'],
    allowedAttributes: { a: ['href', 'title', 'rel'] }, // rel is set by the transform below
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    transformTags: { a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer nofollow' }) },
  }).trim();
}
