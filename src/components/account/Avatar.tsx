import React from "react";
import { AVATAR_SIZE, avatarPattern } from "../../utils/avatar";

/** Generated avatar of a member, decorative: the handle is always written or announced next to it. */
export const Avatar: React.FC<{ seed: string; className?: string }> = ({ seed, className = "w-7 h-7" }) => {
  const { hue, cells } = React.useMemo(() => avatarPattern(seed), [seed]);
  return (
    <svg
      viewBox={`-0.5 -0.5 ${AVATAR_SIZE + 1} ${AVATAR_SIZE + 1}`}
      className={`${className} shrink-0 border border-ink`}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <rect x="-0.5" y="-0.5" width={AVATAR_SIZE + 1} height={AVATAR_SIZE + 1} fill={`hsl(${hue} 60% 90%)`} />
      {cells.map(({ x, y }) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={`hsl(${hue} 65% 35%)`} />
      ))}
    </svg>
  );
};
