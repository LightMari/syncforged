/** Shared typed DOM query helpers avoiding non-null assertions across UI modules. */

/** Queries a required descendant element matching `selector`, throwing if absent. */
export function qs<T extends HTMLElement = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Missing required UI element: ${selector}`);
  return el;
}

/** Queries a required HTMLInputElement matching `selector`. */
export const qsInput = (root: ParentNode, selector: string): HTMLInputElement =>
  qs<HTMLInputElement>(root, selector);

/** Queries a required HTMLButtonElement matching `selector`. */
export const qsButton = (root: ParentNode, selector: string): HTMLButtonElement =>
  qs<HTMLButtonElement>(root, selector);

/** Queries a required HTMLTextAreaElement matching `selector`. */
export const qsTextArea = (root: ParentNode, selector: string): HTMLTextAreaElement =>
  qs<HTMLTextAreaElement>(root, selector);
