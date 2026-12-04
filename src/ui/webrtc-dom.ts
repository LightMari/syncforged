import { COPY_FEEDBACK_MS } from '../constants.ts';
import { qs, qsButton, qsTextArea } from './dom.ts';

export const P2P_HTML = `
  <p class="sf-adhoc-hint">Zero-server direct P2P over WebRTC DataChannel (<code>iceServers: []</code>). Works on the same Wi-Fi/hotspot or same browser via Offer/Answer QR or copy-paste.</p>
  <div class="sf-p2p-role-row">
    <button type="button" class="sf-btn sf-btn-primary sf-btn-sm" data-action="create-offer">Host: Create Offer</button>
    <button type="button" class="sf-btn sf-btn-ghost sf-btn-sm" data-action="show-joiner">Join: Paste Offer</button>
  </div>
  <div class="sf-p2p-stage" data-stage="idle"></div>
  <div class="sf-p2p-stage" data-stage="host" style="display:none">
    <div class="sf-room-section-label">1. Share Offer (QR or Code)</div>
    <div class="sf-host-card">
      <canvas class="sf-qr-canvas" data-role="offer-qr" width="132" height="132"></canvas>
      <div class="sf-host-meta">
        <textarea class="sf-p2p-textarea" data-role="offer-out" readonly aria-label="Generated WebRTC Offer token"></textarea>
        <div class="sf-adhoc-btn-row"><button type="button" class="sf-btn sf-btn-ghost sf-btn-sm" data-action="copy-offer">Copy Offer</button><button type="button" class="sf-btn sf-btn-ghost sf-btn-sm" data-action="cancel-offer">Cancel</button></div>
      </div>
    </div>
    <div class="sf-room-section-label">2. Paste Peer's Answer Code</div>
    <textarea class="sf-p2p-textarea" data-role="answer-in" placeholder="Paste SF1:... answer code from peer" aria-label="Peer Answer token"></textarea>
    <div class="sf-adhoc-btn-row"><button type="button" class="sf-btn sf-btn-primary sf-btn-sm" data-action="accept-answer">Connect Peer</button></div>
  </div>
  <div class="sf-p2p-stage" data-stage="join" style="display:none">
    <div class="sf-room-section-label">1. Paste Host's Offer Code</div>
    <textarea class="sf-p2p-textarea" data-role="offer-in" placeholder="Paste SF1:... offer code from host" aria-label="Host Offer token"></textarea>
    <div class="sf-adhoc-btn-row"><button type="button" class="sf-btn sf-btn-primary sf-btn-sm" data-action="generate-answer">Generate Answer</button><button type="button" class="sf-btn sf-btn-ghost sf-btn-sm" data-action="cancel-join">Reset</button></div>
    <div class="sf-p2p-answer-box" data-role="answer-box" style="display:none">
      <div class="sf-room-section-label">2. Send Answer Back to Host</div>
      <div class="sf-host-card">
        <canvas class="sf-qr-canvas" data-role="answer-qr" width="132" height="132"></canvas>
        <div class="sf-host-meta"><textarea class="sf-p2p-textarea" data-role="answer-out" readonly aria-label="Generated WebRTC Answer token"></textarea><button type="button" class="sf-btn sf-btn-ghost sf-btn-sm" data-action="copy-answer">Copy Answer</button></div>
      </div>
    </div>
  </div>
  <div class="sf-p2p-status" data-role="p2p-status" role="status" aria-live="polite"></div>
`;

export async function renderQr(canvas: HTMLCanvasElement, token: string): Promise<void> {
  if (token.length > 2600) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#141720';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#9aa4b2';
    ctx.font = '11px sans-serif';
    ctx.fillText('Token too large for QR', 8, 60);
    ctx.fillText('Use Copy button', 18, 78);
    return;
  }
  const { default: QRCode } = await import('qrcode');
  await QRCode.toCanvas(canvas, token, {
    width: 132,
    margin: 1,
    errorCorrectionLevel: 'L',
    color: { dark: '#0d0f14', light: '#f8fafc' },
  }).catch(() => undefined);
}

export function wireCopyBtn(
  btn: HTMLButtonElement,
  ta: HTMLTextAreaElement,
  idleText: string
): void {
  btn.addEventListener('click', () => {
    if (!ta.value) return;
    void navigator.clipboard?.writeText(ta.value).catch(() => undefined);
    btn.textContent = 'Copied';
    setTimeout(() => {
      btn.textContent = idleText;
    }, COPY_FEEDBACK_MS);
  });
}

export function wireP2PDom(container: HTMLElement) {
  return {
    hostStage: qs(container, '[data-stage="host"]'),
    joinStage: qs(container, '[data-stage="join"]'),
    createOfferBtn: qsButton(container, '[data-action="create-offer"]'),
    showJoinerBtn: qsButton(container, '[data-action="show-joiner"]'),
    offerQr: qs<HTMLCanvasElement>(container, '[data-role="offer-qr"]'),
    offerOut: qsTextArea(container, '[data-role="offer-out"]'),
    copyOfferBtn: qsButton(container, '[data-action="copy-offer"]'),
    cancelOfferBtn: qsButton(container, '[data-action="cancel-offer"]'),
    answerIn: qsTextArea(container, '[data-role="answer-in"]'),
    acceptAnswerBtn: qsButton(container, '[data-action="accept-answer"]'),
    offerIn: qsTextArea(container, '[data-role="offer-in"]'),
    generateAnswerBtn: qsButton(container, '[data-action="generate-answer"]'),
    cancelJoinBtn: qsButton(container, '[data-action="cancel-join"]'),
    answerBox: qs(container, '[data-role="answer-box"]'),
    answerQr: qs<HTMLCanvasElement>(container, '[data-role="answer-qr"]'),
    answerOut: qsTextArea(container, '[data-role="answer-out"]'),
    copyAnswerBtn: qsButton(container, '[data-action="copy-answer"]'),
    statusEl: qs(container, '[data-role="p2p-status"]'),
  };
}

export type P2PDom = ReturnType<typeof wireP2PDom>;
