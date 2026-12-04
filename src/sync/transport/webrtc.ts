/**
 * Headless WebRTC DataChannel transport and `SF1:` SDP signaling token helpers.
 */
import { createTransportEmitter, type Transport } from './types.ts';

const CHUNK_HEADER_BYTES = 8; // [msgId:u32BE, seq:u16BE, total:u16BE]
const MAX_CHUNK_PAYLOAD = 16_000;
const ICE_GATHER_TIMEOUT_MS = 4000;
const MAX_RX_BUFFER_ENTRIES = 64;

/** Compact SDP signaling payload encoded inside `SF1:` codes. */
export interface CompactSignalToken {
  v: 1;
  t: 'o' | 'a';
  sdp: string;
  n?: string;
}

interface RxAssemblyEntry {
  total: number;
  parts: (Uint8Array | undefined)[];
  count: number;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/** Encodes a WebRTC Offer (`o`) or Answer (`a`) SDP into a compact `SF1:` token. */
export function encodeSignalToken(type: 'o' | 'a', sdp: string, name?: string): string {
  const payload: CompactSignalToken = { v: 1, t: type, sdp };
  if (name) payload.n = name.slice(0, 32);
  return 'SF1:' + bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
}

/** Validates and decodes an `SF1:` Offer/Answer token string. */
export function decodeSignalToken(raw: string): CompactSignalToken {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('Paste a signaling token first.');

  const body = trimmed.startsWith('SF1:') ? trimmed.slice(4) : trimmed;
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(base64UrlToBytes(body)));
  } catch {
    throw new Error('Invalid signaling token format. Copy the full SF1:... code.');
  }

  const candidate = parsed as Partial<CompactSignalToken> | null;
  const isValid =
    candidate &&
    typeof candidate === 'object' &&
    candidate.v === 1 &&
    (candidate.t === 'o' || candidate.t === 'a') &&
    typeof candidate.sdp === 'string';
  if (!isValid) throw new Error('Unrecognized SyncForge P2P token.');
  return candidate as CompactSignalToken;
}

/** Waits for ICE gathering completion up to `timeoutMs` so SDP carries local candidates. */
export async function waitForIceGatheringComplete(
  pc: RTCPeerConnection,
  timeoutMs = ICE_GATHER_TIMEOUT_MS
): Promise<void> {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', onChange);
      resolve();
    };
    const onChange = (): void => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onChange);
  });
}

function assembleChunks(
  rxBuffers: Map<number, RxAssemblyEntry>,
  frame: { msgId: number; seq: number; total: number; chunk: Uint8Array }
): Uint8Array | null {
  const { msgId, seq, total, chunk } = frame;
  let entry = rxBuffers.get(msgId);
  if (!entry) {
    entry = { total, parts: new Array<Uint8Array | undefined>(total), count: 0 };
    rxBuffers.set(msgId, entry);
    if (rxBuffers.size > MAX_RX_BUFFER_ENTRIES) {
      const oldestKey = rxBuffers.keys().next().value;
      if (oldestKey !== undefined) rxBuffers.delete(oldestKey);
    }
  }
  if (!entry.parts[seq]) {
    entry.parts[seq] = chunk;
    entry.count++;
  }
  if (entry.count !== entry.total) return null;

  rxBuffers.delete(msgId);
  const totalBytes = entry.parts.reduce((acc, p) => acc + (p ? p.byteLength : 0), 0);
  const assembled = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of entry.parts) {
    if (!part) continue;
    assembled.set(part, offset);
    offset += part.byteLength;
  }
  return assembled;
}

function sendChunked(channel: RTCDataChannel, msgId: number, data: Uint8Array): boolean {
  const total = Math.max(1, Math.ceil(data.byteLength / MAX_CHUNK_PAYLOAD));
  for (let seq = 0; seq < total; seq++) {
    const start = seq * MAX_CHUNK_PAYLOAD;
    const slice = data.subarray(start, Math.min(data.byteLength, start + MAX_CHUNK_PAYLOAD));
    const frame = new Uint8Array(CHUNK_HEADER_BYTES + slice.byteLength);
    const view = new DataView(frame.buffer);
    view.setUint32(0, msgId, false);
    view.setUint16(4, seq, false);
    view.setUint16(6, total, false);
    frame.set(slice, CHUNK_HEADER_BYTES);
    try {
      channel.send(frame);
    } catch {
      return false;
    }
  }
  return true;
}

function decodeChunkBuffer(
  rxBuffers: Map<number, RxAssemblyEntry>,
  raw: ArrayBuffer,
  onMessage: (data: Uint8Array) => void
): void {
  const bytes = new Uint8Array(raw);
  if (bytes.byteLength < CHUNK_HEADER_BYTES) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const msgId = view.getUint32(0, false);
  const seq = view.getUint16(4, false);
  const total = view.getUint16(6, false);
  const chunk = bytes.subarray(CHUNK_HEADER_BYTES);
  if (total === 1 && seq === 0) {
    onMessage(chunk);
    return;
  }
  if (total === 0 || seq >= total) return;
  const assembled = assembleChunks(rxBuffers, { msgId, seq, total, chunk });
  if (assembled) onMessage(assembled);
}

function wirePeerClose(
  pc: RTCPeerConnection,
  emitter: ReturnType<typeof createTransportEmitter>,
  closeOnce: () => void
): void {
  pc.addEventListener('connectionstatechange', () => {
    if (pc.connectionState === 'failed') {
      emitter.emitError(
        'WebRTC direct connection failed (zero-STUN LAN/local ICE could not reach peer).'
      );
      closeOnce();
    } else if (pc.connectionState === 'closed') {
      closeOnce();
    }
  });
}

function buildRtcTransportObj(opts: {
  id: string;
  pc: RTCPeerConnection;
  emitter: ReturnType<typeof createTransportEmitter>;
  getChannel: () => RTCDataChannel | null;
  getLabel: () => string;
  isClosed: () => boolean;
  closeOnce: () => void;
}): Transport {
  let nextMsgId = 1;
  return {
    id: opts.id,
    get label() {
      return opts.getLabel();
    },
    isOpen: () => !opts.isClosed() && opts.getChannel()?.readyState === 'open',
    send: (data) => {
      const ch = opts.getChannel();
      if (
        !opts.isClosed() &&
        ch?.readyState === 'open' &&
        !sendChunked(ch, nextMsgId++ >>> 0, data)
      ) {
        opts.emitter.emitError('Failed to send data over WebRTC DataChannel.');
      }
    },
    onMessage: opts.emitter.onMessage,
    onOpen: opts.emitter.onOpen,
    onClose: opts.emitter.onClose,
    onError: opts.emitter.onError,
    close: () => {
      try {
        opts.getChannel()?.close();
      } catch {
        // Ignore close errors
      }
      setTimeout(() => {
        try {
          opts.pc.close();
        } catch {
          // Ignore close errors
        }
      }, 40);
      opts.closeOnce();
    },
  };
}

function bindDataChannelHandlers(opts: {
  dc: RTCDataChannel;
  emitter: ReturnType<typeof createTransportEmitter>;
  rxBuffers: Map<number, RxAssemblyEntry>;
  isClosed: () => boolean;
  closeOnce: () => void;
}): void {
  const { dc, emitter, rxBuffers, isClosed, closeOnce } = opts;
  dc.binaryType = 'arraybuffer';
  dc.onopen = () => {
    if (!isClosed()) emitter.emitOpen();
  };
  dc.onmessage = (ev) => {
    if (ev.data instanceof ArrayBuffer) decodeChunkBuffer(rxBuffers, ev.data, emitter.emitMessage);
    else if (ev.data instanceof Blob)
      void ev.data
        .arrayBuffer()
        .then((buf) => decodeChunkBuffer(rxBuffers, buf, emitter.emitMessage));
  };
  dc.onerror = () => {
    if (!isClosed() && dc.readyState !== 'closing' && dc.readyState !== 'closed') {
      emitter.emitError('WebRTC DataChannel error. Check same Wi-Fi/hotspot or retry pairing.');
    }
  };
  dc.onclose = closeOnce;
}

/** Creates a chunked binary `Transport` wrapping an `RTCPeerConnection` and `RTCDataChannel`. */
export function createRtcDataChannelTransport(
  pc: RTCPeerConnection,
  initialChannel: RTCDataChannel | null,
  initialLabel: string
): {
  transport: Transport;
  attachChannel: (dc: RTCDataChannel) => void;
  setLabel: (next: string) => void;
} {
  const id = `rtc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const emitter = createTransportEmitter();
  const rxBuffers = new Map<number, RxAssemblyEntry>();
  let currentLabel = initialLabel;
  let channel: RTCDataChannel | null = null;
  let closed = false;

  const closeOnce = (): void => {
    if (closed) return;
    closed = true;
    rxBuffers.clear();
    emitter.emitClose();
  };
  const attachChannel = (dc: RTCDataChannel): void => {
    channel = dc;
    bindDataChannelHandlers({ dc, emitter, rxBuffers, isClosed: () => closed, closeOnce });
  };

  wirePeerClose(pc, emitter, closeOnce);
  if (initialChannel) attachChannel(initialChannel);
  const transport = buildRtcTransportObj({
    id,
    pc,
    emitter,
    getChannel: () => channel,
    getLabel: () => currentLabel,
    isClosed: () => closed,
    closeOnce,
  });
  return {
    transport,
    attachChannel,
    setLabel: (next: string) => {
      currentLabel = next;
    },
  };
}
