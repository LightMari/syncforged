import { createConnectorDrawTool } from './draw-factory.ts';
import type { ToolContext, ToolHandler } from './types.ts';

export function createLineTool(ctx: ToolContext): ToolHandler {
  return createConnectorDrawTool(ctx, {
    id: 'line',
    defaultLength: 140,
    withArrowHead: false,
    explicitStroke: true,
  });
}
