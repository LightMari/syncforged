import './style.css';
import { createCanvasApp } from './render/app.ts';
import { createSceneController } from './render/scene.ts';
import { doc, objects } from './doc/schema.ts';

async function bootstrap(): Promise<void> {
  const host = document.querySelector<HTMLDivElement>('#app');
  if (!host) throw new Error('#app mount element missing');

  const canvasApp = await createCanvasApp(host);
  const scene = createSceneController(canvasApp);

  (window as unknown as {
    __syncforge?: { doc: typeof doc; objects: typeof objects; scene: typeof scene };
  }).__syncforge = {
    doc,
    objects,
    scene,
  };
}

void bootstrap();
