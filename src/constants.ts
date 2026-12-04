/** Shared numeric limits, network ports, rendering bounds, and timing constants. */

export const DEFAULT_WS_PORT = 1234;
export const DEFAULT_HOST_PORT = 4173;

export const MIN_ZOOM = 0.15;
export const MAX_ZOOM = 4.0;
export const ZOOM_STEP_FACTOR = 1.18;
export const GRID_SPACING = 32;

export const MIN_OBJECT_SIZE = 12;
export const DEFAULT_GROUP_MIN_SIZE = 24;
export const DUPLICATE_OFFSET_PX = 24;
export const DEFAULT_OBJECT_SIZE = 100;

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_INITIAL_IMAGE_DIM = 480;
export const MIN_IMAGE_DIM = 24;

export const MAX_TEXT_LENGTH = 20_000;
export const MAX_NAME_LENGTH = 64;
export const MAX_DISPLAY_NAME_LENGTH = 24;
export const MAX_STROKE_POINTS = 10_000;
export const MAX_BOARD_OBJECTS = 5_000;
export const MAX_WS_PAYLOAD_BYTES = 1024 * 1024;

export const UNDO_CAPTURE_TIMEOUT_MS = 500;
export const TOAST_DURATION_MS = 4_500;
export const COPY_FEEDBACK_MS = 1_600;
export const AWARENESS_THROTTLE_MS = 40;
export const SNAP_TOLERANCE_PX = 8;
