import { useMemo } from 'react';
import type { ImportedGarment } from './cloth/garmentImport';

export function saveJson(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ConstructionPanel({ garment: g }: { garment: ImportedGarment }) {
  const { sourcePoints: p, construction: c, openEdges = [], patterns } = g;
  const drawing = useMemo(() => {
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    const point = (i: number) => {
      const x = Math.round(10000 * (p[3 * i] + p[3 * i + 2] * 0.25)) / 10,
        y = Math.round(-10000 * p[3 * i + 1]) / 10;
      left = Math.min(x, left);
      right = Math.max(x, right);
      top = Math.min(y, top);
      bottom = Math.max(y, bottom);
      return x + ',' + y;
    };
    const open = openEdges.map(([a, b]) => 'M' + point(a) + 'L' + point(b)).join('');
    const seams = c?.seams
      ?.flat()
      .map((chain) => 'M' + chain.map(point).join('L'))
      .join('');
    return {
      open,
      seams,
      viewBox: [left - 12, top - 12, right - left + 24, bottom - top + 24].join(' '),
    };
  }, [p, c, openEdges]);
  const download = () =>
    saveJson(g.name + '.fiton.json', {
      version: 1,
      unit: g.placement.unit,
      ...c,
      reference: {
        credit: g.credit,
        indexing: 'Zero-based welded vertex order',
        pointsM: Array.from(p),
        triangles: Array.from(g.sourceTriangles),
        openEdges,
      },
    });
  return (
    <details className="physics-advanced garment-diagnostics">
      <summary>Pattern & seam map</summary>
      {patterns && (
        <p>
          {patterns.length} {g.flatAnchor ? 'flat panels' : 'saved patterns'} in use · 2D rest
          lengths in mm · Estimated seam joins
        </p>
      )}
      {(drawing.open || drawing.seams) && (
        <svg
          viewBox={drawing.viewBox}
          role="img"
          aria-label="Open edges in gray and paired seams in red"
        >
          <path d={drawing.open} stroke="#bbb" vectorEffect="non-scaling-stroke" />
          <path
            d={drawing.seams}
            stroke="#ff4047"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
      <p>
        {openEdges.length} open edges including hems · {c?.seams?.length ?? 0} explicit seam pairs
        {g.flatAnchor ? ' · Side seams inferred' : ''}
      </p>
      <p>
        {c?.fabric ? 'Custom fabric overrides active.' : 'Using the selected fabric preset.'} Supply
        a .fiton.json with the garment to pair edges or specify fabric properties.
      </p>
      <button onClick={download}>Download vertex map</button>
    </details>
  );
}
