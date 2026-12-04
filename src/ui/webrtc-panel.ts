import type { AdhocProvider } from '../sync/adhocProvider.ts';
import type { Transport } from '../sync/transport/types.ts';
import {
  createRtcDataChannelTransport,
  decodeSignalToken,
  encodeSignalToken,
  waitForIceGatheringComplete,
} from '../sync/transport/webrtc.ts';
import { P2P_HTML, renderQr, wireCopyBtn, wireP2PDom, type P2PDom } from './webrtc-dom.ts';

export interface WebRTCP2PHandle {
  destroy(): void;
}

interface P2PState {
  pendingHostPc: RTCPeerConnection | null;
  pendingHostAttach: { transport: Transport; setLabel: (next: string) => void } | null;
  pendingJoinPc: RTCPeerConnection | null;
}

interface P2PActionOpts {
  dom: P2PDom;
  state: P2PState;
  adhoc: AdhocProvider;
  setStatus: (t: string, err?: boolean) => void;
  onBeforeConnect?: () => void;
}

function safeClosePc(pc: RTCPeerConnection | null): void {
  if (!pc) return;
  try {
    pc.close();
  } catch {
    // Ignore close errors
  }
}

async function runHostCreateOffer(
  dom: P2PDom,
  state: P2PState,
  getUserName: () => string,
  setStatus: (t: string, err?: boolean) => void
): Promise<void> {
  if (typeof RTCPeerConnection === 'undefined')
    return setStatus('WebRTC is not supported in this browser.', true);
  dom.createOfferBtn.disabled = true;
  dom.hostStage.style.display = 'block';
  dom.joinStage.style.display = 'none';
  setStatus('Creating WebRTC Offer & gathering local ICE candidates…');

  try {
    const pc = new RTCPeerConnection({ iceServers: [] });
    state.pendingHostPc = pc;
    const dc = pc.createDataChannel('syncforge', { ordered: true });
    state.pendingHostAttach = createRtcDataChannelTransport(pc, dc, 'P2P Peer');
    await pc.setLocalDescription(await pc.createOffer());
    await waitForIceGatheringComplete(pc);
    const token = encodeSignalToken('o', pc.localDescription?.sdp ?? '', getUserName());
    dom.offerOut.value = token;
    await renderQr(dom.offerQr, token);
    setStatus('Offer ready — share QR/code with peer, then paste their Answer.');
  } catch (err) {
    setStatus(err instanceof Error ? err.message : 'Failed to create WebRTC Offer.', true);
    safeClosePc(state.pendingHostPc);
    state.pendingHostPc = null;
    state.pendingHostAttach = null;
  } finally {
    dom.createOfferBtn.disabled = false;
  }
}

async function runHostAcceptAnswer(opts: P2PActionOpts): Promise<void> {
  const { dom, state, adhoc, setStatus, onBeforeConnect } = opts;
  if (!state.pendingHostPc || !state.pendingHostAttach)
    return setStatus('Create an Offer first.', true);
  try {
    const decoded = decodeSignalToken(dom.answerIn.value);
    if (decoded.t !== 'a')
      throw new Error('Expected an Answer token from peer, got an Offer token.');
    const pc = state.pendingHostPc;
    const { transport, setLabel } = state.pendingHostAttach;
    state.pendingHostPc = state.pendingHostAttach = null;
    const peerName = decoded.n ? `P2P · ${decoded.n}` : 'P2P Peer';
    setLabel(peerName);
    onBeforeConnect?.();
    adhoc.clearError();
    adhoc.setMode('adhoc-p2p');
    adhoc.addTransport(transport);
    setStatus('Connecting DataChannel…');
    await pc.setRemoteDescription({ type: 'answer', sdp: decoded.sdp });
    const unsubOpen = transport.onOpen(
      () => (
        unsubOpen(),
        setStatus(`Connected to ${peerName} via direct WebRTC DataChannel.`),
        (dom.hostStage.style.display = 'none')
      )
    );
  } catch (err) {
    setStatus(err instanceof Error ? err.message : 'Failed to accept Answer token.', true);
  }
}

async function runJoinGenerateAnswer(
  opts: P2PActionOpts & { getUserName: () => string }
): Promise<void> {
  const { dom, state, adhoc, getUserName, setStatus, onBeforeConnect } = opts;
  if (typeof RTCPeerConnection === 'undefined')
    return setStatus('WebRTC is not supported in this browser.', true);
  safeClosePc(state.pendingJoinPc);
  state.pendingJoinPc = null;
  dom.generateAnswerBtn.disabled = true;
  try {
    const decoded = decodeSignalToken(dom.offerIn.value);
    if (decoded.t !== 'o')
      throw new Error('Expected an Offer token from host, got an Answer token.');
    setStatus('Creating Answer & gathering local ICE candidates…');
    const pc = new RTCPeerConnection({ iceServers: [] });
    state.pendingJoinPc = pc;
    const peerLabel = decoded.n ? `P2P · ${decoded.n}` : 'P2P Host';
    const { transport, attachChannel } = createRtcDataChannelTransport(pc, null, peerLabel);
    pc.ondatachannel = (ev) => attachChannel(ev.channel);
    await pc.setRemoteDescription({ type: 'offer', sdp: decoded.sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await waitForIceGatheringComplete(pc);

    const token = encodeSignalToken('a', pc.localDescription?.sdp ?? '', getUserName());
    dom.answerBox.style.display = 'block';
    dom.answerOut.value = token;
    await renderQr(dom.answerQr, token);
    onBeforeConnect?.();
    adhoc.clearError();
    adhoc.setMode('adhoc-p2p');
    adhoc.addTransport(transport);
    state.pendingJoinPc = null;
    const unsubOpen = transport.onOpen(
      () => (unsubOpen(), setStatus(`Connected to ${peerLabel} via direct WebRTC DataChannel.`))
    );
    setStatus('Answer ready — send back to host to open the link');
  } catch (err) {
    setStatus(err instanceof Error ? err.message : 'Failed to create WebRTC Answer.', true);
    safeClosePc(state.pendingJoinPc);
    state.pendingJoinPc = null;
  } finally {
    dom.generateAnswerBtn.disabled = false;
  }
}

function wireP2PButtons(opts: {
  dom: P2PDom;
  state: P2PState;
  adhoc: AdhocProvider;
  getUserName: () => string;
  setStatus: (t: string, err?: boolean) => void;
  closeHost: () => void;
  closeJoin: () => void;
  onBeforeConnect?: () => void;
}): void {
  const { dom, state, adhoc, getUserName, setStatus, closeHost, closeJoin, onBeforeConnect } = opts;
  dom.createOfferBtn.addEventListener(
    'click',
    () => (closeHost(), void runHostCreateOffer(dom, state, getUserName, setStatus))
  );
  dom.showJoinerBtn.addEventListener(
    'click',
    () => (
      (dom.hostStage.style.display = 'none'),
      (dom.joinStage.style.display = 'block'),
      (dom.answerBox.style.display = 'none'),
      setStatus('Paste the Host Offer code and generate an Answer.')
    )
  );
  dom.cancelOfferBtn.addEventListener(
    'click',
    () => (closeHost(), (dom.hostStage.style.display = 'none'), setStatus(''))
  );
  dom.acceptAnswerBtn.addEventListener(
    'click',
    () => void runHostAcceptAnswer({ dom, state, adhoc, setStatus, onBeforeConnect })
  );
  dom.generateAnswerBtn.addEventListener(
    'click',
    () => void runJoinGenerateAnswer({ dom, state, adhoc, getUserName, setStatus, onBeforeConnect })
  );
  dom.cancelJoinBtn.addEventListener(
    'click',
    () => (
      closeJoin(),
      (dom.offerIn.value = dom.answerOut.value = ''),
      (dom.answerBox.style.display = 'none'),
      setStatus('')
    )
  );
  wireCopyBtn(dom.copyOfferBtn, dom.offerOut, 'Copy Offer');
  wireCopyBtn(dom.copyAnswerBtn, dom.answerOut, 'Copy Answer');
}

export function mountWebRTCP2PPanel(
  container: HTMLElement,
  adhoc: AdhocProvider,
  getUserName: () => string,
  onBeforeConnect?: () => void
): WebRTCP2PHandle {
  container.innerHTML = P2P_HTML;
  const dom = wireP2PDom(container);
  const state: P2PState = { pendingHostPc: null, pendingHostAttach: null, pendingJoinPc: null };
  const setStatus = (t: string, err = false): void => (
    (dom.statusEl.textContent = t),
    void dom.statusEl.classList.toggle('is-error', err)
  );
  const closeHost = (): void => {
    if (state.pendingHostAttach) adhoc.removeTransport(state.pendingHostAttach.transport.id);
    state.pendingHostAttach = null;
    safeClosePc(state.pendingHostPc);
    state.pendingHostPc = null;
  };
  const closeJoin = (): void => (
    safeClosePc(state.pendingJoinPc),
    void (state.pendingJoinPc = null)
  );
  wireP2PButtons({
    dom,
    state,
    adhoc,
    getUserName,
    setStatus,
    closeHost,
    closeJoin,
    onBeforeConnect,
  });
  return { destroy: () => (closeHost(), closeJoin()) };
}
