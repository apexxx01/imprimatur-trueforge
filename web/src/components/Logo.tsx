// The Imprimatur mark: a pixel "I" followed by a backslash, cut into a square stamp.
// The I is the stamp's upright; the backslash is the stroke that approves it (and a nod to the ANTHROP\C slash).
import { useEffect, useState } from 'react';

const GRID = [
  '............',
  '.####.##....',
  '..##...##...',
  '..##....##..',
  '..##.....##.',
  '..##......##',
  '.####......#',
  '............',
];
const W = GRID[0].length, H = GRID.length;
const XS = GRID.flatMap((r) => [...r].map((c, x) => (c === '#' ? x : -1))).filter((x) => x >= 0);
const YS = GRID.flatMap((r, y) => (r.includes('#') ? [y] : []));
const BX0 = Math.min(...XS), BW = Math.max(...XS) + 1 - BX0, BY0 = Math.min(...YS), BH = Math.max(...YS) + 1 - BY0;
const CELLS = GRID.flatMap((row, y) => [...row].map((c, x) => (c === '#' ? [x, y] : null)).filter(Boolean) as number[][]);

/** Tile: white square, black pixels. `assemble` animates the pixels into place once. */
export function LogoTile({ size = 64, assemble = false, className, style }: { size?: number; assemble?: boolean; className?: string; style?: React.CSSProperties }) {
  const [on, setOn] = useState(!assemble);
  useEffect(() => { if (assemble) { const t = setTimeout(() => setOn(true), 60); return () => clearTimeout(t); } }, [assemble]);
  // square viewBox centred exactly on the glyph's bounding box
  const S = BW + 5, vx = BX0 + BW / 2 - S / 2, vy = BY0 + BH / 2 - S / 2;
  return (
    <svg className={`logo-tile ${className ?? ''}`} style={style} width={size} height={size} viewBox={`${vx} ${vy} ${S} ${S}`} role="img" aria-label="Imprimatur">
      <rect x={vx} y={vy} width={S} height={S} className="logo-tile__bg" />
      {CELLS.map(([x, y], i) => (
        <rect
          key={i}
          x={x}
          y={y}
          width={1.02}
          height={1.02}
          className="logo-tile__px"
          style={{
            transform: on ? 'none' : `translate(${(x - W / 2) * 3}px, ${(y - H / 2) * 3 + 6}px)`,
            opacity: on ? 1 : 0,
            transition: `transform .9s cubic-bezier(.16,1,.3,1) ${i * 18}ms, opacity .4s ${i * 18}ms`,
          }}
        />
      ))}
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="wordmark">
      <LogoTile size={30} />
      <span className="wordmark__t">Imprimatur</span>
    </span>
  );
}
