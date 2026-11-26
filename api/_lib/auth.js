// Caller checks shared by api/* routes (SEC-006).
// Files under api/_lib are not exposed as routes by Vercel.
//
// TODO(SEC-001): the app has no server-verifiable session yet, so this only
// checks the Origin. Once Supabase Auth sessions exist, verify the caller's
// access token here and gate privileged actions (e.g. test dispatches) on role.

const DEFAULT_ALLOWED_ORIGINS = [
  'https://www.digihust.tech',
  'https://digihust.tech',
  'https://digihust.vercel.app',
];

/** Allowed browser origins: env ALLOWED_ORIGINS (comma-separated), else the defaults. */
export function getAllowedOrigins() {
  const raw = process.env.ALLOWED_ORIGINS;
  if (!raw || !raw.trim()) return DEFAULT_ALLOWED_ORIGINS;
  return raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function isAllowedOrigin(origin) {
  return typeof origin === 'string' && origin !== '' && getAllowedOrigins().includes(origin);
}

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

/** Sets CORS headers. Access-Control-Allow-Origin is only sent for allowlisted origins. */
export function applyCors(req, res, methods) {
  const origin = req.headers?.origin || '';
  if (isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Credentials', 'false');
}

/**
 * Returns null when the caller may proceed, otherwise { status, error }.
 * - A request with an Origin header must come from an allowlisted origin.
 * - Browsers omit Origin only on same-origin GET/HEAD; accept those when
 *   Sec-Fetch-Site or Referer shows our own site. Everything else is rejected.
 */
export function checkCaller(req) {
  const headers = req.headers || {};
  const origin = headers.origin;

  if (origin) {
    return isAllowedOrigin(origin) ? null : { status: 403, error: 'Forbidden' };
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    if (headers['sec-fetch-site'] === 'same-origin') return null;
    if (isAllowedOrigin(originOf(headers.referer || ''))) return null;
  }

  return { status: 403, error: 'Forbidden' };
}
