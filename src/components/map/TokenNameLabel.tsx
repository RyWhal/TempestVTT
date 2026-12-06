import { useRef } from 'react';
import { Text } from 'react-konva';
import { getTokenPixelSize } from '../../lib/tokenSizing';
import type { TokenProps } from './Token';
import { useGlidePosition } from './useGlidePosition';

type TokenNameLabelProps = Pick<TokenProps, 'id' | 'type' | 'name' | 'x' | 'y' | 'size' | 'gridCellSize' | 'tokenSizeOverrideEnabled' | 'mediumTokenSizePx' | 'isHidden' | 'isGM'> & {
  /** False while the label follows a live drag, so it keeps up with the pointer. */
  glide?: boolean;
};

export function TokenNameLabel({ glide = true, ...props }: TokenNameLabelProps) {
  const labelRef = useRef<unknown>(null);
  const pixelSize = getTokenPixelSize(props);
  const width = Math.max(80, pixelSize, props.gridCellSize * 1.8);
  // Moves with its token: glides when the token glides, snaps when it is dragged.
  useGlidePosition(labelRef, props.x + (pixelSize - width) / 2, props.y + pixelSize + 4, { glide });
  if (props.isHidden && !props.isGM) return null;
  return <Text ref={labelRef as never} name={`token-label:${props.type}:${props.id}`}
    width={width} text={props.name} fontSize={12}
    fill="#e5e7eb" align="center" ellipsis wrap="none" listening={false}
    opacity={props.isHidden ? 0.4 : 1} />;
}
