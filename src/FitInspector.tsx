import { ChevronRight, Pause, Play } from 'lucide-react';
import { fitLabel, scales } from './cloth/fit';
import type { FitReport, ViewMode } from './cloth/fit';
import type { ModelState } from './model';
import { fitFor, sizeChart } from './model';
const views = [
  ['fabric', 'Fabric'],
  ['fit', 'Body fit'],
  ['tension', 'Tension'],
  ['stretch', 'Stretch'],
] as const;
const percent = (n: number) => (n * 100).toFixed(1) + '%';
const gapText = (n: number | null) => (n === null ? '—' : Math.round(n) + ' mm');
const force = (n: number) => (n > 0 && n < 0.005 ? '<0.01' : n.toFixed(2)) + ' N';
type MapMode = Exclude<ViewMode, 'fabric'>;
export function FitModes({ mode, change }: { mode: ViewMode; change: (m: ViewMode) => void }) {
  return (
    <div role="group" aria-label="Garment view" className="fit-modes">
      {views.map(([value, label]) => (
        <button key={value} aria-pressed={mode === value} onClick={() => change(value)}>
          {label}
        </button>
      ))}
    </div>
  );
}
export function FitLegend({
  mode,
  report,
  open,
  editing,
  running,
  toggle,
}: {
  mode: MapMode;
  report: FitReport | null;
  open: () => void;
  editing: boolean;
  running: boolean;
  toggle: () => void;
}) {
  const scale = scales[mode];
  const point = report?.selected;
  return (
    <div className="fit-legend">
      <strong>{scale.title}</strong>
      <div
        className="fit-gradient"
        style={{ background: 'linear-gradient(90deg,' + scale.colors.join(',') + ')' }}
      />
      <div className="fit-ticks">
        {scale.labels.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      {editing ? (
        <p>Pin editing active</p>
      ) : point ? (
        <p>
          <b>
            {point.region} · {fitLabel(point.gap)}
          </b>
          <br />
          {gapText(point.gap)} · {force(point.pull)} · {percent(point.stretch)}
        </p>
      ) : (
        <p>Tap the garment to inspect</p>
      )}
      <div className="fit-inspector-actions">
        <button onClick={open}>
          Fit report <ChevronRight size={12} />
        </button>
        {!editing && (
          <button
            type="button"
            aria-label={running ? 'Pause cloth simulation' : 'Run cloth simulation'}
            onClick={toggle}
          >
            {running ? <Pause size={11} /> : <Play size={11} />} {running ? 'Pause' : 'Run'}
          </button>
        )}
      </div>
    </div>
  );
}
export function FitDetails({
  mode,
  report,
  model,
  imported,
  simulated,
  running,
  resize,
}: {
  mode: MapMode;
  report: FitReport | null;
  model: ModelState;
  imported: boolean;
  simulated: boolean;
  running: boolean;
  resize: (size: ModelState['size']) => void;
}) {
  const fit = fitFor(model);
  return (
    <section aria-label="Fit report" className="fit-report">
      <h3>
        Fit report <small>{running ? 'Live' : simulated ? 'Paused' : 'Before drape'}</small>
      </h3>
      {report ? (
        <>
          <div className="fit-totals">
            <span>
              <b>{percent(report.contact)}</b>Contact
            </span>
            <span>
              <b>{percent(report.overlap)}</b>Inside
            </span>
            <span>
              <b>{force(report.peakPull)}</b>Peak pull
            </span>
          </div>
          <table aria-label="Average fit by body area" data-mode={mode}>
            <thead>
              <tr>
                <th>Area</th>
                <th>Gap</th>
                <th>Pull</th>
                <th>Stretch</th>
              </tr>
            </thead>
            <tbody>
              {report.zones.map((z) => (
                <tr key={z.region} className={report.selected?.region === z.region ? 'picked' : ''}>
                  <th>
                    {z.region}
                    <small>{fitLabel(z.gap)}</small>
                  </th>
                  <td>{gapText(z.gap)}</td>
                  <td>{force(z.pull)}</td>
                  <td>{percent(z.stretch)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!simulated ? (
            <p>Press Run to measure tension and stretch.</p>
          ) : report.overlap > 0.01 ? (
            <p className="fit-alert">
              Some cloth sits inside the contact surface. Check placement and pinned points.
            </p>
          ) : null}
          <p>
            {mode === 'fit'
              ? 'Gap is the distance beyond the padded body. Red marks overlap and blue shows extra room.'
              : mode === 'tension'
                ? 'Pull estimates the force on a mesh edge in newtons. Red marks higher tension.'
                : 'Stretch compares current edge lengths with the garment at import or creation.'}
          </p>
          <details>
            <summary>How to read these values</summary>
            <p>
              Rows average the cloth nearest each body area, weighted by its original surface area.
              Contact means within 2 mm of the padded surface, including up to 1 mm inside. Deeper
              overlap counts as inside. Gray means outside the 25 cm measuring range.
            </p>
            <p>
              Force and stretch average the edges around each point. Pull depends on fabric and mesh
              density. These estimates do not measure skin pressure or guarantee sizing.
            </p>
          </details>
          {!imported && (
            <div className="chart-advice">
              <span>Sample size {model.size}</span>
              {fit.inRange ? (
                fit.recommended === model.size ? (
                  <b>Chart match</b>
                ) : (
                  <button onClick={() => resize(fit.recommended)}>
                    Try {fit.recommended} <ChevronRight size={12} />
                  </button>
                )
              ) : (
                <b>Beyond chart</b>
              )}
              <p>
                {fit.relevant
                  .map((k) => {
                    const d = sizeChart[model.size][k] - model.measurements[k];
                    return k + ' ' + (d > 0 ? '+' : '') + Number(d.toFixed(1));
                  })
                  .join(' · ')}{' '}
                cm
                <br />
                Size chart minus body measurements
              </p>
            </div>
          )}
        </>
      ) : (
        <p>Measuring garment…</p>
      )}
    </section>
  );
}
