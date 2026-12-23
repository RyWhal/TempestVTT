interface Size { width: number; height: number }

const GAP = 16;
const MARGIN = 8;
/** The session bar floats over the top of the map. */
const TOP_MARGIN = 60;
/** Room for the name under the token. */
const LABEL = 18;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(Math.max(min, max), value));

/**
 * Where to put a token's card: above it, else below, else beside it, and
 * always inside the stage. All values are screen pixels.
 */
export const placeCard = (
  token: { left: number; top: number; size: number },
  card: Size,
  stage: Size
): { left: number; top: number } => {
  const centered = clamp(token.left + token.size / 2 - card.width / 2, MARGIN, stage.width - card.width - MARGIN);
  const above = token.top - GAP - card.height;
  if (above >= TOP_MARGIN) return { left: centered, top: Math.min(above, Math.max(TOP_MARGIN, stage.height - card.height - MARGIN)) };

  const below = token.top + token.size + GAP + LABEL;
  if (below + card.height <= stage.height - MARGIN) return { left: centered, top: Math.max(TOP_MARGIN, below) };

  const right = token.left + token.size + GAP;
  const left = right + card.width <= stage.width - MARGIN ? right : token.left - GAP - card.width;
  return {
    left: clamp(left, MARGIN, stage.width - card.width - MARGIN),
    top: clamp(token.top + token.size / 2 - card.height / 2, TOP_MARGIN, stage.height - card.height - MARGIN),
  };
};
