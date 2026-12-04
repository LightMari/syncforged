import { createConnectorDrawTool } from './draw-factory.ts';
import type { ToolContext, ToolHandler } from './types.ts';

export function createArrowTool(ctx: ToolContext): ToolHandler {
  return createConnectorDrawTool(ctx, {
    id: 'arrow',
    defaultLength: 120,
    withArrowHead: true,
    explicitStroke: false,
  });
}
