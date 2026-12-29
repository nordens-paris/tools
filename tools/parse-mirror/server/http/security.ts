// Response headers that limit what a page served from here may do, and a check that keeps local installs local.
import type express from 'express';

/**
 * What the page may load: its own files, Google Fonts, Wowhead's tooltips and icons, Warcraft Logs' ability icons, and
 * Warcraft Logs itself (the browser reads reports with the visitor's own key). 'wasm-unsafe-eval' lets the sims
 * compile WebAssembly; styles may be inline because React and Wowhead's tooltips set them on elements.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://wow.zamimg.com https://nether.wowhead.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://wow.zamimg.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https://wow.zamimg.com https://*.wowhead.com https://assets.rpglogs.com",
  "connect-src 'self' https://*.warcraftlogs.com https://nether.wowhead.com https://wow.zamimg.com",
  "worker-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

export function securityHeaders(): express.RequestHandler {
  return (_req, res, next) => {
    res.set({
      'Content-Security-Policy': CONTENT_SECURITY_POLICY,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
    });
    next();
  };
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Answers only requests addressed to this pc by name. A local install is bound to 127.0.0.1, but a web page can still
 * point a name it controls at that address (DNS rebinding) and read the answers as its own; such requests carry that
 * name in Host and are refused. `publicHosts`: names a proxy on this machine passes on (PUBLIC_HOST).
 */
export function localHostsOnly(publicHosts: string[] = []): express.RequestHandler {
  const allowed = new Set([...LOCAL_HOSTS, ...publicHosts.map((h) => h.trim().toLowerCase())]);
  return (req, res, next) => {
    const host = (req.get('host') ?? '').replace(/:\d+$/, '').toLowerCase();
    if (allowed.has(host)) return next();
    res.status(403).json({ error: 'This server only answers on localhost.' });
  };
}
