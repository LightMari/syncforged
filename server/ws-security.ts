/** WebSocket & HTTP security helpers: room validation, origin checks, headers, and rate limits. */
import type http from 'node:http';

const ROOM_NAME_RE = /^[a-zA-Z0-9._-]{1,64}$/;

export function parseRoomNameFromUrl(rawUrl: string): string | null {
  const pathPart = (rawUrl.split('?')[0] ?? '/').replace(/^\/+/, '');
  if (!pathPart) return 'demo';
  try {
    const decoded = decodeURIComponent(pathPart);
    if (!decoded || decoded.includes('..') || !ROOM_NAME_RE.test(decoded)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function isOriginAllowed(originHeader: string | undefined, allowedEnv?: string): boolean {
  const raw = allowedEnv?.trim();
  if (!raw || raw === '*') return true;
  if (!originHeader) return false;
  const allowSet = new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  return allowSet.has(originHeader);
}

export function applyHttpSecurityHeaders(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  allowedOriginsEnv?: string
): void {
  const raw = allowedOriginsEnv?.trim();
  const origin = req.headers.origin;
  if (!raw || raw === '*') {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else if (origin && isOriginAllowed(origin, raw)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
}

export function extractClientIp(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  const first = Array.isArray(fwd) ? fwd[0] : fwd?.split(',')[0];
  return first?.trim() || req.socket.remoteAddress || 'unknown';
}

export function createMessageRateLimiter(maxPerSecond: number): () => boolean {
  let windowStart = Date.now();
  let count = 0;
  return () => {
    const now = Date.now();
    if (now - windowStart >= 1000) {
      windowStart = now;
      count = 1;
      return true;
    }
    count += 1;
    return count <= maxPerSecond;
  };
}
