import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import './style.css';
import { createCanvasApp, type CanvasApp } from './render/app.ts';
import { createSceneController, type SceneController } from './render/scene.ts';
import { createToolManager, type ToolManager } from './tools/manager.ts';
import { createToolbar } from './ui/toolbar.ts';
import { createColorPalette } from './ui/palette.ts';
import { createNoteTextEditor, type NoteTextEditor } from './ui/text-editor.ts';
import { createUserNameController, type UserNameController } from './ui/name-prompt.ts';
import { createStatusBar, type StatusBarHandle } from './ui/status-bar.ts';
import { createEmptyHint } from './ui/empty-hint.ts';
import { createProofPanel, type ProofPanelHandle } from './ui/proof-panel.ts';
import { createAwarenessController, type AwarenessController } from './sync/awareness.ts';
import { createUserList } from './ui/user-list.ts';
import { applyPendingRoomDraft, createRoomModal, type RoomModalHandle } from './ui/room-modal.ts';
import { createPropertiesPanel } from './ui/properties-panel.ts';
import { createLayersPanel } from './ui/layers-panel.ts';
import { createAdhocPanel, type AdhocPanelHandle } from './ui/adhocPanel.ts';
import { setupImageDrop } from './ui/drop-image.ts';
import { createCatchupCard, type CatchupCardHandle } from './ui/catchup-card.ts';
import { announceLive, mountLiveAnnouncer } from './ui/live-region.ts';
import { createSyncProvider, type SyncController } from './sync/provider.ts';
import { createAdhocProvider, type AdhocProvider } from './sync/adhocProvider.ts';
import { startBroadcastAdhoc } from './sync/transport/broadcast.ts';
import { mountWebRTCP2PPanel } from './ui/webrtc-panel.ts';
import { setActiveEditorName } from './doc/api.ts';
import { bindUndoShortcuts, undoController, type UndoController } from './doc/undo.ts';
import { doc, objects, order, localOrigin } from './doc/schema.ts';

interface DebugApi {
  doc: typeof doc;
  objects: typeof objects;
  order: typeof order;
  localOrigin: typeof localOrigin;
  sync: SyncController;
  adhoc: AdhocProvider;
  startBroadcastAdhoc: typeof startBroadcastAdhoc;
  awareness: AwarenessController;
  undo: UndoController;
  canvasApp: CanvasApp;
  scene: SceneController;
  tools: ToolManager;
  noteEditor: NoteTextEditor;
  statusBar: StatusBarHandle;
  roomModal: RoomModalHandle;
  adhocPanel: AdhocPanelHandle;
  catchupCard: CatchupCardHandle;
  proofPanel: ProofPanelHandle;
  userController: UserNameController;
}

function wireSyncStatusBar(
  sync: SyncController,
  adhoc: AdhocProvider,
  statusBar: StatusBarHandle
): void {
  statusBar.setManagedBySync(true);
  let prevStatus = '';
  let prevPeerCount = -1;
  sync.onStatusChange((status) => {
    statusBar.setConnectionStatus(status);
    statusBar.setOfflineMode(sync.isManuallyOffline());
    if (prevStatus && prevStatus !== status) announceLive(`Sync status: ${status}`);
    prevStatus = status;
  });
  adhoc.onStateChange((state) => {
    statusBar.setAdhocInfo({ active: state.mode !== 'offline', peerCount: state.connectedCount });
    if (prevPeerCount !== -1 && prevPeerCount !== state.connectedCount) {
      announceLive(`Ad Hoc peers connected: ${state.connectedCount}`);
    }
    prevPeerCount = state.connectedCount;
  });
  statusBar.onToggleOffline((wantOffline) => {
    if (wantOffline) sync.goOffline();
    else sync.goOnline();
  });
}

function exposeDebugHandle(api: DebugApi): void {
  (window as unknown as { __syncforge?: DebugApi }).__syncforge = api;
}

function wireCatchupUi(opts: {
  mainEl: HTMLElement;
  canvasApp: CanvasApp;
  scene: SceneController;
  toolManager: ToolManager;
  sync: SyncController;
  adhoc: AdhocProvider;
  getUserName: () => string;
}): CatchupCardHandle {
  const catchupCard = createCatchupCard({
    host: opts.mainEl,
    canvasApp: opts.canvasApp,
    scene: opts.scene,
    toolManager: opts.toolManager,
    getUserName: opts.getUserName,
  });
  opts.sync.onCatchupReady((cycle) => catchupCard.presentCycle(cycle));
  opts.adhoc.onCatchupReady((cycle) => catchupCard.presentCycle(cycle));
  return catchupCard;
}

interface ExposePanelsOpts {
  mainEl: HTMLElement;
  roomId: string;
  hasExplicitRoom: boolean;
  canvasApp: CanvasApp;
  scene: SceneController;
  sync: SyncController;
  adhoc: AdhocProvider;
  toolManager: ToolManager;
  awareness: AwarenessController;
  statusBar: StatusBarHandle;
  roomModal: RoomModalHandle;
  getUserName: () => string;
}

function exposePanelsAndHints(opts: ExposePanelsOpts) {
  const adhocPanel = createAdhocPanel({
    host: document.body,
    roomId: opts.roomId,
    sync: opts.sync,
    adhoc: opts.adhoc,
    awareness: opts.awareness,
    getUserName: opts.getUserName,
  });
  opts.statusBar.onAdhocClick(() => adhocPanel.toggle());
  mountWebRTCP2PPanel(adhocPanel.getP2PContainer(), opts.adhoc, opts.getUserName);

  const catchupCard = wireCatchupUi(opts);

  createUserList(opts.mainEl, opts.statusBar.getRightGroupElement(), opts.awareness, {
    roomId: opts.roomId,
    onCopyInvite: (btn) => opts.roomModal.copyInviteLink(btn),
    onManageRoom: () => opts.roomModal.open(),
  });
  createEmptyHint(opts.mainEl, opts.scene, {
    hasRoom: opts.hasExplicitRoom,
    onCreateRoom: () => opts.roomModal.createRoom(),
    onOpenRooms: () => opts.roomModal.open('join'),
  });
  setupImageDrop({
    overlayParent: opts.mainEl,
    canvasApp: opts.canvasApp,
    scene: opts.scene,
    toolManager: opts.toolManager,
    getUserName: opts.getUserName,
    onImportCatchup: (cycle) => catchupCard.presentCycle(cycle),
  });
  if (!opts.hasExplicitRoom) opts.roomModal.open('create');
  return { adhocPanel, catchupCard };
}

function setupRoomAndAwareness(opts: {
  mainEl: HTMLElement;
  roomId: string;
  hasExplicitRoom: boolean;
  canvasApp: CanvasApp;
  scene: SceneController;
  sync: SyncController;
  toolManager: ToolManager;
  userController: UserNameController;
  statusBar: StatusBarHandle;
}) {
  const {
    mainEl,
    roomId,
    hasExplicitRoom,
    canvasApp,
    scene,
    sync,
    toolManager,
    userController,
    statusBar,
  } = opts;
  const getUserName = (): string => userController.getName();
  const proofPanel = createProofPanel({
    host: document.body,
    rightBarEl: statusBar.getRightGroupElement(),
    canvasApp,
    scene,
    sync,
    getUserName,
  });
  const awareness = createAwarenessController(sync.awareness, canvasApp, getUserName(), scene);
  userController.onChange((name) => awareness.setLocalName(name));
  toolManager.onSelectionChange((ids) => awareness.setLocalSelection(ids));

  const roomModal = createRoomModal(mainEl, roomId, sync.wsUrl);
  statusBar.onRoomClick(() => roomModal.open());
  statusBar.onCreateRoomClick(() =>
    hasExplicitRoom ? roomModal.open('create') : roomModal.createRoom()
  );
  return { getUserName, proofPanel, awareness, roomModal };
}

interface MountPanelsOpts {
  mainEl: HTMLElement;
  roomId: string;
  hasExplicitRoom: boolean;
  canvasApp: CanvasApp;
  scene: SceneController;
  sync: SyncController;
  adhoc: AdhocProvider;
  toolManager: ToolManager;
  noteEditor: NoteTextEditor;
  userController: UserNameController;
}

function mountPanelsAndRooms(opts: MountPanelsOpts): void {
  const statusBar = createStatusBar(document.body, opts.canvasApp, opts.scene, opts.userController);
  wireSyncStatusBar(opts.sync, opts.adhoc, statusBar);
  const ctx = setupRoomAndAwareness({ ...opts, statusBar });
  const { adhocPanel, catchupCard } = exposePanelsAndHints({ ...opts, ...ctx, statusBar });
  exposeDebugHandle({
    doc,
    objects,
    order,
    localOrigin,
    sync: opts.sync,
    adhoc: opts.adhoc,
    startBroadcastAdhoc,
    awareness: ctx.awareness,
    undo: undoController,
    canvasApp: opts.canvasApp,
    scene: opts.scene,
    tools: opts.toolManager,
    noteEditor: opts.noteEditor,
    statusBar,
    roomModal: ctx.roomModal,
    adhocPanel,
    catchupCard,
    proofPanel: ctx.proofPanel,
    userController: opts.userController,
  });
}

async function bootstrap(): Promise<void> {
  const host = document.querySelector<HTMLDivElement>('#app');
  if (!host) throw new Error('#app mount element missing');
  const mainEl = document.querySelector<HTMLElement>('#main-content') ?? document.body;
  mountLiveAnnouncer(mainEl);

  const roomId = new URLSearchParams(window.location.search).get('room')?.trim() ?? '';
  const hasExplicitRoom = roomId.length > 0;
  const sync = createSyncProvider(roomId);
  const adhoc = createAdhocProvider(doc, sync.awareness);
  const canvasApp = await createCanvasApp(host);
  const onVisibility = (): void => {
    if (document.hidden) canvasApp.app.ticker.stop();
    else canvasApp.app.ticker.start();
  };
  document.addEventListener('visibilitychange', onVisibility);

  // Render from IndexedDB as soon as local persistence hydrates (never wait for network)
  await sync.whenLocalReady;
  if (hasExplicitRoom) applyPendingRoomDraft(roomId, localOrigin);

  const scene = createSceneController(canvasApp);
  scene.syncNow();
  const noteEditor = createNoteTextEditor(mainEl, canvasApp, scene);
  const userController = createUserNameController(mainEl, { autoPrompt: hasExplicitRoom });
  setActiveEditorName(userController.getName());
  userController.onChange((name) => setActiveEditorName(name));

  const toolManager = createToolManager({
    canvasApp,
    scene,
    initialColor: '#2563EB',
    getUserName: () => userController.getName(),
    openNoteEditor: (id) => noteEditor.open(id),
    closeNoteEditor: () => noteEditor.close(),
  });
  const toolbar = createToolbar(mainEl, toolManager, undoController);
  createColorPalette(toolbar.element, toolManager);
  bindUndoShortcuts(undoController);
  createPropertiesPanel(document.body, toolManager, canvasApp, scene);
  createLayersPanel(document.body, toolManager);

  mountPanelsAndRooms({
    mainEl,
    roomId,
    hasExplicitRoom,
    canvasApp,
    scene,
    sync,
    adhoc,
    toolManager,
    noteEditor,
    userController,
  });
}

void bootstrap();
