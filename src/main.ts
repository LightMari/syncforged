import './style.css';
import { createCanvasApp } from './render/app.ts';
import { createSceneController } from './render/scene.ts';
import { createToolManager } from './tools/manager.ts';
import { createToolbar } from './ui/toolbar.ts';
import { createNoteTextEditor } from './ui/text-editor.ts';
import { doc, objects } from './doc/schema.ts';

async function bootstrap(): Promise<void> {
  const host = document.querySelector<HTMLDivElement>('#app');
  if (!host) throw new Error('#app mount element missing');

  const canvasApp = await createCanvasApp(host);
  const scene = createSceneController(canvasApp);
  const noteEditor = createNoteTextEditor(document.body, canvasApp, scene);

  const toolManager = createToolManager({
    canvasApp,
    scene,
    initialColor: '#FFD34A',
    getUserName: () => 'Local User',
    openNoteEditor: (id) => noteEditor.open(id),
    closeNoteEditor: () => noteEditor.close(),
  });

  createToolbar(document.body, toolManager);

  (window as unknown as {
    __syncforge?: {
      doc: typeof doc;
      objects: typeof objects;
      scene: typeof scene;
      tools: typeof toolManager;
      noteEditor: typeof noteEditor;
    };
  }).__syncforge = {
    doc,
    objects,
    scene,
    tools: toolManager,
    noteEditor,
  };
}

void bootstrap();
