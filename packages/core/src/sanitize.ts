// Sanitizer configuration from spec T2 §6: strip active content, keep styles, classes, data-* and inline SVG.
// Lazily binds to globalThis.window so Node servers can defer loading jsdom until the first write.
import DOMPurify from 'dompurify';

type Purifier = ReturnType<typeof DOMPurify>;
let cached: Purifier | null = null;
let cachedWindow: unknown = null;

function purifier(): Purifier {
  if (typeof DOMPurify.sanitize === 'function') return DOMPurify;
  const win = globalThis.window;
  if (!win) throw new Error('DOM window is required for HTML sanitization');
  if (!cached || cachedWindow !== win) {
    cached = DOMPurify(win as never);
    cachedWindow = win;
  }
  return cached;
}

export function sanitizeBody(html: string): string {
  return purifier().sanitize(html, {
    FORCE_BODY: true,
    ADD_TAGS: ['style'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'base', 'form', 'meta', 'link'],
    CUSTOM_ELEMENT_HANDLING: {
      tagNameCheck: /^[a-z][a-z0-9]*-[a-z0-9-]*$/,
      attributeNameCheck: /^[a-z][a-z0-9-]*$/,
      allowCustomizedBuiltInElements: false,
    },
  });
}
