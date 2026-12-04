# Security Policy

## Reporting a Vulnerability
Please report suspected security vulnerabilities privately to the repository maintainers rather than opening a public issue with exploit steps. Include:
- Affected file or endpoint (`server/ws-core.ts`, `server/host.ts`, client rendering/sync, etc.)
- Reproduction steps and impact assessment

## Implemented Safeguards
- **Browser CSP & Headers (`vercel.json`)**: Restricts scripts and base URIs to `'self'`, disables `object-src`, forbids framing (`frame-ancestors 'none'`, `X-Frame-Options: DENY`), enforces `X-Content-Type-Options: nosniff`, and restricts `img-src` to `'self' data: blob:`.
- **DOM Injection Defense**: User-controlled values (display names, room codes, layer names, sticky note content, file names) are assigned exclusively via `.textContent` or element `.value`—zero user strings are interpolated into `innerHTML`. Image sources reject non-HTTP/image schemes.
- **WebSocket Server Hardening (`server/ws-core.ts`, `server/index.ts`, `server/host.ts`)**:
  - Enforces a 1 MB `maxPayload` cap on WebSocket frames.
  - Validates room identifiers (`^[a-zA-Z0-9._-]{1,64}$`) and rejects path-traversal inputs with WebSocket close code `1008`.
  - Enforces optional Origin allow-listing (`ALLOWED_ORIGINS`) during WebSocket upgrades and CORS responses.
  - Bounds concurrent rooms (`200`), peers per room (`50`), per-IP connections (`30`), and per-socket message bursts (`120/s`), and catches malformed Yjs/lib0 binary frames safely (`1003`).
- **Document Growth Caps (`src/constants.ts`, `src/doc/api.ts`)**: Caps board objects (`5,000`), sticky note/text length (`20,000`), layer names (`64`), dropped images (`10 MB`), and freehand stroke coordinates (`10,000`).

## Scope & Caveats
- Rooms identified by `?room=` URL are collaborative workspace tokens without user accounts or server-side ACLs.
- LAN Host (`npm run host`) intentionally serves HTTP/WS over local hotspot Wi-Fi; browser guest networks with AP isolation may block local peer connections.
