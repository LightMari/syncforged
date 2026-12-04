/** Same-device multi-tab transport using the browser `BroadcastChannel` API. */
import type { AdhocProvider } from '../adhocProvider.ts';
import { createTransportEmitter, type Transport } from './types.ts';

type BcPacket =
  | { kind: 'hello'; from: string; label: string }
  | { kind: 'bye'; from: string }
  | { kind: 'data'; from: string; to: string; payload: number[] };

/** Active BroadcastChannel session handle. */
export interface BroadcastSession {
  localId: string;
  close(): void;
}

interface VirtualPeer {
  transport: Transport;
  setLabel: (label: string) => void;
  emitMessage: (data: Uint8Array) => void;
  emitClose: () => void;
}

function createVirtualPeer(opts: {
  channel: BroadcastChannel;
  localId: string;
  remoteId: string;
  remoteLabel: string;
  onRemove: (id: string) => void;
}): VirtualPeer {
  const emitter = createTransportEmitter();
  let open = true;
  let currentLabel = opts.remoteLabel;

  const transport: Transport = {
    id: opts.remoteId,
    get label() {
      return `${currentLabel} (Tab)`;
    },
    isOpen: () => open,
    send(data: Uint8Array) {
      if (!open) return;
      opts.channel.postMessage({
        kind: 'data',
        from: opts.localId,
        to: opts.remoteId,
        payload: Array.from(data),
      } satisfies BcPacket);
    },
    onMessage: emitter.onMessage,
    onOpen: (cb) => emitter.onOpen(cb, open),
    onClose: emitter.onClose,
    onError: emitter.onError,
    close() {
      if (!open) return;
      open = false;
      opts.onRemove(opts.remoteId);
      emitter.emitClose();
    },
  };

  return {
    transport,
    setLabel: (nextLabel: string) => {
      currentLabel = nextLabel;
    },
    emitMessage: emitter.emitMessage,
    emitClose: () => transport.close(),
  };
}

function dispatchChannelPacket(
  pkt: BcPacket,
  ctx: {
    localId: string;
    localLabel: string;
    channel: BroadcastChannel;
    peers: Map<string, VirtualPeer>;
    provider: AdhocProvider;
    ensurePeer: (remoteId: string, remoteLabel: string) => VirtualPeer;
  }
): void {
  if (pkt.kind === 'hello') {
    if (!ctx.peers.has(pkt.from)) {
      ctx.channel.postMessage({
        kind: 'hello',
        from: ctx.localId,
        label: ctx.localLabel,
      } satisfies BcPacket);
    }
    ctx.ensurePeer(pkt.from, pkt.label || 'Same-device');
  } else if (pkt.kind === 'bye') {
    ctx.peers.get(pkt.from)?.emitClose();
    ctx.provider.removeTransport(pkt.from);
  } else if (pkt.kind === 'data' && pkt.to === ctx.localId) {
    const peer = ctx.peers.get(pkt.from) ?? ctx.ensurePeer(pkt.from, 'Same-device');
    peer.emitMessage(new Uint8Array(pkt.payload));
  }
}

/** Starts same-device collaboration over `BroadcastChannel` for `room`. */
export function startBroadcastAdhoc(
  provider: AdhocProvider,
  room: string,
  localLabel = 'Local Tab'
): BroadcastSession {
  if (typeof BroadcastChannel === 'undefined') {
    throw new Error('BroadcastChannel is not supported in this browser.');
  }
  const localId = `bc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const channel = new BroadcastChannel(`syncforge-adhoc-${room}`);
  const peers = new Map<string, VirtualPeer>();
  let closed = false;

  function ensurePeer(remoteId: string, remoteLabel: string): VirtualPeer {
    const existing = peers.get(remoteId);
    if (existing) {
      if (remoteLabel && remoteLabel !== 'Same-device') existing.setLabel(remoteLabel);
      return existing;
    }
    const vp = createVirtualPeer({
      channel,
      localId,
      remoteId,
      remoteLabel,
      onRemove: (id) => peers.delete(id),
    });
    peers.set(remoteId, vp);
    provider.addTransport(vp.transport);
    return vp;
  }

  const onChannelMessage = (ev: MessageEvent<BcPacket>): void => {
    if (closed || !ev.data || typeof ev.data !== 'object' || ev.data.from === localId) return;
    dispatchChannelPacket(ev.data, { localId, localLabel, channel, peers, provider, ensurePeer });
  };

  const close = (): void => {
    if (closed) return;
    closed = true;
    try {
      channel.postMessage({ kind: 'bye', from: localId } satisfies BcPacket);
    } catch {
      // Ignore closed channel errors
    }
    channel.removeEventListener('message', onChannelMessage);
    window.removeEventListener('beforeunload', close);
    for (const [id, peer] of Array.from(peers.entries())) {
      peer.emitClose();
      provider.removeTransport(id);
    }
    peers.clear();
    channel.close();
  };

  channel.addEventListener('message', onChannelMessage);
  window.addEventListener('beforeunload', close);
  provider.setMode('local-tabs');
  channel.postMessage({ kind: 'hello', from: localId, label: localLabel } satisfies BcPacket);
  return { localId, close };
}
