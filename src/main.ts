import './style.css';
import { createCanvasApp } from './render/app.ts';
import { createSceneController } from './render/scene.ts';
import { createToolManager } from './tools/manager.ts';
import { createToolbar } from './ui/toolbar.ts';
import { createColorPalette } from './ui/palette.ts';
import { createNoteTextEditor } from './ui/text-editor.ts';
import { createUserNameController } from './ui/name-prompt.ts';
import { createStatusBar } from './ui/status-bar.ts';
import { createEmptyHint } from './ui/empty-hint.ts';
import { doc, objects, order, localOrigin } from './doc/schema.ts';

async function bootstrap(): Promise<void> {
  const host = document.querySelector<HTMLDivElement>('#app');
  if (!host) throw new Error('#app mount element missing');

  const canvasApp = await createCanvasApp(host);
  const scene = createSceneController(canvasApp);
  const noteEditor = createNoteTextEditor(document.body, canvasApp, scene);
  const userController = createUserNameController(document.body);

  const toolManager = createToolManager({
    canvasApp,
    scene,
    initialColor: '#FFD34A',
    getUserName: () => userController.getName(),
    openNoteEditor: (id) => noteEditor.open(id),
    closeNoteEditor: () => noteEditor.close(),
  });

  const toolbar = createToolbar(document.body, toolManager);
  createColorPalette(toolbar.element, toolManager);
  const statusBar = createStatusBar(document.body, canvasApp, scene, userController);
  createEmptyHint(document.body, scene);

  (window as unknown as {
    __syncforge?: {
      doc: typeof doc;
      objects: typeof objects;
      order: typeof order;
      localOrigin: typeof localOrigin;
      canvasApp: typeof canvasApp;
      scene: typeof scene;
      tools: typeof toolManager;
      noteEditor: typeof noteEditor;
      statusBar: typeof statusBar;
      userController: typeof userController;
    };
  }).__syncforge = {
    doc,
    objects,
    order,
    localOrigin,
    canvasApp,
    scene,
    tools: toolManager,
    noteEditor,
    statusBar,
    userController,
  };
}

void bootstrap();
