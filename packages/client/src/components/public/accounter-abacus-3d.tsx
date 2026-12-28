import type { CSSProperties, ReactElement } from 'react';

/**
 * The Accounter abacus as a small 3D scene for the one-time opening: pearl beads on chrome rods
 * between two capsule rails, built from stacked slices so it turns with real depth and tilts with
 * the pointer. It is pure CSS 3D; the intro's keyframes move the beads, float the scene, split the
 * rails and zoom it away before the hero takes over. Everything is hidden outside `.pub-intro`.
 */

const pct = (value: number): number => Number(((value / 600) * 100).toFixed(4));

const SLICE_T = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];

const BEADS = [
  { x: 250, y: 145, slide: -58 },
  { x: 400, y: 145, slide: 28 },
  { x: 200, y: 300, slide: -28 },
  { x: 300, y: 300, slide: 0 },
  { x: 400, y: 300, slide: 28 },
  { x: 350, y: 450, slide: 42 },
];

const CAPS = [
  { x: 100, y: 100 },
  { x: 500, y: 100 },
  { x: 100, y: 500 },
  { x: 500, y: 500 },
];

const RAILS = [
  { x: 100, side: 'left' },
  { x: 500, side: 'right' },
];

const RAIL_Z = [-16, -12, -8, -4, 0, 4, 8, 12];

function Sphere({
  x,
  y,
  size,
  depth,
  slide,
  index,
  className,
}: {
  x: number;
  y: number;
  size: number;
  depth: number;
  slide?: number;
  index?: number;
  className?: string;
}): ReactElement {
  const style = {
    '--bx': pct(x),
    '--by': pct(y),
    '--size': pct(size),
    ...(slide === undefined ? {} : { '--slide': slide, '--i': index ?? 0 }),
  } as CSSProperties;

  return (
    <div className={`pub-abacus-sphere ${className ?? ''}`} style={style}>
      {SLICE_T.map(t => (
        <span
          key={t}
          className={`pub-abacus-slice${t === 1 ? ' is-front' : ''}`}
          style={
            {
              '--z': t * depth,
              '--s': Math.sqrt(1 - 0.75 * t * t),
              '--b': 0.58 + 0.42 * ((t + 1) / 2),
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

export function AccounterAbacus3D(): ReactElement {
  return (
    <div className="pub-abacus-scene" aria-hidden="true">
      <div className="pub-abacus-float">
        <div className="pub-abacus-turn">
          <div className="pub-abacus">
            {[145, 300, 450].map(y => (
              <div key={y} className="pub-abacus-rod" style={{ top: `${pct(y)}%` }} />
            ))}

            {RAILS.map(rail => (
              <div
                key={rail.side}
                className={`pub-abacus-rail pub-abacus-rail--${rail.side}`}
                style={
                  {
                    '--bx': pct(rail.x),
                    '--size': pct(50),
                    '--height': pct(386),
                  } as CSSProperties
                }
              >
                {RAIL_Z.map(z => (
                  <span
                    key={z}
                    className={`pub-abacus-rail-slice${z === 12 ? ' is-front' : ''}`}
                    style={
                      {
                        '--z': z,
                        '--b': 0.56 + 0.44 * ((z + 16) / 28),
                      } as CSSProperties
                    }
                  />
                ))}
              </div>
            ))}

            {CAPS.map(cap => (
              <Sphere
                key={`${cap.x}-${cap.y}`}
                x={cap.x}
                y={cap.y}
                size={50}
                depth={10}
                className="pub-abacus-cap"
              />
            ))}

            {BEADS.map((bead, index) => (
              <Sphere
                key={index}
                x={bead.x}
                y={bead.y}
                size={90}
                depth={16}
                slide={bead.slide}
                index={index}
                className="pub-abacus-bead"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
