import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, ScanLine } from 'lucide-react';
import { arrangeGarment, importSize, suggestAnchor } from './cloth/arrange';
import type { Anchor, Arrangement } from './cloth/arrange';
import type { PlacementBody } from './cloth/placementField';
import type { GarmentPlacement, ImportedGarment } from './cloth/garmentImport';
import type { SimulationStats } from './cloth/solver';

export type ArrangeControls = {
  placementBody: { current: PlacementBody | null };
  onArrange: (placement: GarmentPlacement, simulate: boolean) => void;
};
type Props = ArrangeControls & {
  garment: ImportedGarment;
  placement: GarmentPlacement;
  stats: SimulationStats | null;
  busy: boolean;
};

export default function ArrangePanel({
  garment,
  placement,
  placementBody,
  onArrange,
  stats,
  busy,
}: Props) {
  const [anchor, setAnchor] = useState<Anchor>(() => suggestAnchor(garment));
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Arrangement | null>(garment.automatic ?? null);
  const panel = useRef<HTMLElement>(null);
  const serial = useRef(0);
  useEffect(() => {
    panel.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  useEffect(() => {
    setWorking(false);
    setError('');
    return () => {
      serial.current++;
    };
  }, [placement, anchor]);
  const size = useMemo(() => importSize(garment, placement), [garment, placement]);
  async function run() {
    const body = placementBody.current;
    if (!body) {
      setError('Wait for the body model to load and try again.');
      return;
    }
    const ticket = ++serial.current;
    setWorking(true);
    setError('');
    setResult(null);
    try {
      const next = await arrangeGarment(garment, placement, body, anchor);
      if (ticket !== serial.current) return;
      if (body !== placementBody.current) {
        setError('The avatar changed. Arrange again with the new measurements.');
        return;
      }
      setResult(next);
      onArrange(next.placement, true);
    } catch (e) {
      if (ticket === serial.current)
        setError(e instanceof Error ? e.message : 'Could not arrange this garment.');
    } finally {
      if (ticket === serial.current) setWorking(false);
    }
  }
  const disabled = busy || working;
  const status = stats?.held
    ? 'Pose held'
    : stats?.intersections
      ? 'Overlap detected'
      : stats?.intersections === 0
        ? 'Body clear'
        : 'Checking…';
  return (
    <section className="arrange-panel" ref={panel} aria-label="Automatic garment placement">
      <header>
        <strong>Auto placement</strong>
        <small>
          {garment.flatAnchor ? 'Flat patterns' : garment.nativePanels ? 'Saved panels' : 'Mesh'}
        </small>
      </header>
      <p>
        {size.map((x) => +(x * 100).toFixed(1)).join(' × ')} cm
        <br />
        Width × height × depth
      </p>
      <label>
        Align to
        <select
          disabled={disabled}
          value={anchor}
          onChange={(e) => {
            setAnchor(e.target.value as Anchor);
            setResult(null);
          }}
        >
          <option value="shoulders">Shoulders · Dress or top</option>
          <option value="bust">Bust · Strapless dress</option>
          <option value="waist">Waist · Skirt or trousers</option>
        </select>
      </label>
      <p>Check the units and facing first. Placement keeps the current size and resets pins.</p>
      <button disabled={disabled} onClick={() => void run()}>
        <ScanLine size={15} />
        {working ? 'Checking positions…' : 'Arrange & simulate'}
      </button>
      <button
        disabled={disabled}
        onClick={() => {
          setResult(null);
          setError('');
          onArrange({ ...garment.placement }, false);
        }}
      >
        <RotateCcw size={12} />
        Restore import position
      </button>
      {error && <p role="alert">{error}</p>}
      <div role="status">
        {result && result.placement === placement && (
          <p>
            {result.backend}
            {result.fallback ? ' fallback' : ''} · {result.candidates} positions checked
          </p>
        )}
        <span className={stats?.intersections || stats?.held ? 'contact-warning' : ''}>
          {status}
        </span>
      </div>
    </section>
  );
}
