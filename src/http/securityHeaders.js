// Build 9: HTTP security headers applied to every response.
// Content-Security-Policy disallows inline scripts and untrusted origins.

export const SECURITY_HEADERS = Object.freeze({
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
});

export function applySecurityHeaders(response, pathname = '') {
  for (const [header, value] of Object.entries(SECURITY_HEADERS)) {
    // Keep /docs usable when loading the Scalar API reference script from CDN.
    if (header === 'content-security-policy' && (pathname === '/docs' || pathname === '/docs.html')) {
      continue;
    }
    response.setHeader(header, value);
  }
}
