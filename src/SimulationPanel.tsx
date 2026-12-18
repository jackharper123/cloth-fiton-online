import ConstructionPanel, { saveJson } from './ConstructionPanel';
import { useRef, useState } from 'react';
import { assetUrl } from './assets';
import { Download, FileUp, Pause, Play, RotateCcw, Wind, X } from 'lucide-react';
import { fabrics } from './cloth/solver';
import type { Fabric, SimulationSettings, SimulationStats } from './cloth/solver';
import { importGarment } from './cloth/garmentImport';
import type { GarmentPlacement, ImportedGarment } from './cloth/garmentImport';
import { arrangeGarment, suggestAnchor } from './cloth/arrange';
import ArrangePanel from './ArrangePanel';
import type { ArrangeControls } from './ArrangePanel';
import { suggestSlot, type Imports } from './cloth/outfit';
import type { Slot } from './model';
type Props = ArrangeControls & {
  files: Imports;
  active: Slot;
  onEdit: (slot: Slot) => void;
  hasCuffs: boolean;
  paired?: boolean;
  settings: SimulationSettings;
  onSettings: (settings: SimulationSettings) => void;
  stats: SimulationStats | null;
  garment: ImportedGarment | null;
  onGarment: (
    garment: ImportedGarment | null,
    slot: Slot,
    simulate: boolean,
    lower?: ImportedGarment,
  ) => void;
  placement: GarmentPlacement;
  onPlacement: (placement: GarmentPlacement) => void;
  onExport: () => void;
};
export default function SimulationPanel({
  files,
  active,
  onEdit,
  placementBody,
  onArrange,
  hasCuffs,
  paired,
  settings,
  onSettings,
  stats,
  garment,
  onGarment,
  placement,
  onPlacement,
  onExport,
}: Props) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [drag, setDrag] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const change = (patch: Partial<SimulationSettings>) => onSettings({ ...settings, ...patch });
  const [target, setTarget] = useState<Slot | 'auto'>('auto');
  const [auto, setAuto] = useState(true);
  const load = async (files: File[], sampleFile: boolean | 'lower' = false) => {
    setError('');
    setBusy(true);
    try {
      const project = await importGarment(files);
      const bottom = project.matchingLower;
      delete project.matchingLower;
      const imported = bottom && target === 'lower' ? bottom : project;
      const pair = bottom && (target === 'auto' || target === 'full') ? bottom : undefined;
      if (bottom && !pair) (imported === project ? bottom : project).dispose();
      const slot = pair
        ? 'upper'
        : sampleFile === 'lower'
          ? 'lower'
          : sampleFile
            ? 'full'
            : target === 'auto'
              ? suggestSlot(imported)
              : target;
      if (auto) {
        try {
          const body = placementBody.current;
          if (!body) throw Error('Wait for the model to load, then choose Arrange & simulate.');
          const anchor =
            slot === 'lower' ? 'waist' : slot === 'upper' ? 'shoulders' : suggestAnchor(imported);
          const result = await arrangeGarment(imported, imported.placement, body, anchor);
          const second = pair
            ? await arrangeGarment(pair, pair.placement, body, 'waist')
            : undefined;
          if (body !== placementBody.current)
            throw Error('Measurements changed. Arrange again to use the new body.');
          imported.automatic = result;
          if (pair) pair.automatic = second;
        } catch (e) {
          imported.warnings.push(
            e instanceof Error
              ? e.message
              : 'Automatic placement failed. Check placement manually.',
          );
        }
      }
      onGarment(imported, slot, !!imported.automatic, pair);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The garment could not be imported.');
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };
  const tryProject = async (name: string, clothOnly = false) => {
    setBusy(true);
    try {
      const extension = name === 'catsuit' ? '.zpac' : '.zprj';
      const result = await fetch(assetUrl('clo/' + name + extension));
      if (!result.ok) throw Error();
      const bytes = await result.arrayBuffer();
      const file = clothOnly
        ? new File(
            [
              new Uint8Array(
                (await import('./cloth/clo')).extractGarmentPack(new Uint8Array(bytes)),
              ),
            ],
            name + '.zpac',
          )
        : new File([bytes], name + extension);
      await load([file], true);
    } catch {
      setError('Could not load this CLO project.');
      setBusy(false);
    }
  };
  const sample = async (flat = false, skirt = false) => {
    setBusy(true);
    try {
      const response = await fetch(
        assetUrl(
          skirt ? 'clo/flat-skirt.obj' : flat ? 'wardrobe/flat-dress.obj' : 'wardrobe/dress.obj',
        ),
      );
      if (!response.ok) {
        setError('The garment sample is unavailable.');
        return;
      }
      await load(
        [
          new File(
            [await response.text()],
            skirt ? 'flat-skirt.obj' : flat ? 'flat-dress.obj' : 'halter-dress.obj',
            { type: 'text/plain' },
          ),
        ],
        skirt ? 'lower' : true,
      );
    } catch {
      setError('Could not load the sample.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="cloth-studio-controls">
      <section className="physics-section" aria-label="Cloth simulation">
        <div className="physics-title">
          <span className={'physics-dot ' + (settings.running ? 'running' : '')} />
          <h3>Cloth simulation</h3>
          <span>XPBD</span>
        </div>
        <div className="physics-actions">
          <button
            className={settings.running ? 'pause' : 'run'}
            onClick={() => change({ running: !settings.running, editPins: false })}
          >
            {settings.running ? <Pause size={13} /> : <Play size={13} />}{' '}
            {settings.running ? 'Pause' : 'Simulate'}
          </button>
          <button
            onClick={() => change({ resetKey: settings.resetKey + 1 })}
            aria-label="Reset cloth"
            title="Reset cloth"
          >
            <RotateCcw size={13} />
          </button>
          <button
            disabled={!stats || !!stats.intersections || stats.held}
            onClick={onExport}
            aria-label="Export simulated OBJ"
            title="Export simulated OBJ"
          >
            <Download size={13} />
          </button>
        </div>
        <div
          className="physics-stats"
          data-crossings={stats?.intersections}
          data-sim-time={stats?.time.toFixed(3) || '0'}
          data-particles={stats?.particles || 0}
          data-pins={stats?.pins || 0}
          role="status"
        >
          <span>{stats?.particles.toLocaleString() || '—'} particles</span>
          <span>{stats?.time.toFixed(1) || '0.0'} s</span>
          <span title="Accepted cloth updates per second">
            {settings.running
              ? (stats?.benchmark?.simulationFps?.toFixed(1) ?? '—') + ' fps'
              : 'Paused'}
          </span>
        </div>
        {stats?.benchmark && (
          <details className="physics-advanced garment-diagnostics">
            <summary>Simulation report</summary>
            <p>
              Initial drape · {stats.benchmark.initialization}
              {stats.benchmark.parityErrorMm !== undefined
                ? ' · ' + stats.benchmark.parityErrorMm.toFixed(3) + ' mm CPU difference'
                : ''}
              <br />
              Live solver · {stats.benchmark.liveBackend}
              <br />
              {stats.benchmark.gpuFrames} GPU frames ·{' '}
              {(stats.benchmark.gpuBytes / 1048576).toFixed(1)} MB GPU buffers
            </p>
            <p>
              GPU step {stats.benchmark.gpuMs.toFixed(1)} ms · {stats.benchmark.contactPasses}{' '}
              contact passes
              <br />
              Solver median {stats.benchmark.medianMs.toFixed(1)} ms · p95{' '}
              {stats.benchmark.p95Ms.toFixed(1)} ms
              <br />
              Frame p95 {stats.benchmark.frameP95Ms.toFixed(1)} ms · {stats.benchmark.sampleCount}{' '}
              frames
            </p>
            <p>
              {stats.benchmark.patternEdges} pattern edges · {stats.benchmark.stitches} stitch
              constraints
              <br />
              {stats.benchmark.retries} retries · {stats.benchmark.heldFrames} held frames ·{' '}
              {stats.benchmark.sweptHits} swept contacts
            </p>
            <p>
              Mean stretch {(100 * stats.meanStrain).toFixed(1)}% · Lowest point{' '}
              {(100 * stats.benchmark.hemM).toFixed(1)} cm above floor
            </p>
            <button
              onClick={() =>
                saveJson('cloth-fit-report.json', {
                  version: 1,
                  garments: Object.values(files).map((f) => ({
                    name: f?.garment.name,
                    placement: f?.placement,
                    credit: f?.garment.credit,
                  })),
                  settings,
                  stats,
                })
              }
            >
              Download report
            </button>
          </details>
        )}
        {stats?.intersections !== undefined && (
          <p className="body-check">
            {stats.held
              ? 'Showing last clear pose'
              : stats.intersections
                ? 'Overlap detected'
                : paired
                  ? 'Body and garment layers clear'
                  : 'No body intersections detected'}
          </p>
        )}
        <label className="physics-label">
          Live WebGPU
          <input
            type="checkbox"
            checked={settings.gpu !== false}
            onChange={(e) => change({ gpu: e.target.checked })}
          />
        </label>
        <label className="physics-label">
          Swept contact · slower
          <input
            type="checkbox"
            checked={!!settings.continuous}
            onChange={(e) =>
              change({
                continuous: e.target.checked,
                selfCollision: e.target.checked || settings.selfCollision,
              })
            }
          />
        </label>
        <label className="physics-label">
          Mesh
          <select
            aria-label="Mesh detail"
            value={settings.fine ? 'fine' : 'live'}
            onChange={(e) =>
              change({
                fine: e.target.value === 'fine',
                selfCollision: e.target.value === 'fine',
                running: true,
                editPins: false,
              })
            }
          >
            <option value="fine">Fine · directional stretch</option>
            <option value="live">Live · original mesh</option>
          </select>
        </label>
        <label className="physics-label">
          {paired ? 'Top fabric' : 'Fabric'}
          <select
            aria-label="Simulation fabric"
            value={settings.fabric}
            onChange={(e) => change({ fabric: e.target.value as Fabric })}
          >
            {Object.entries(fabrics).map(([key, f]) => (
              <option key={key} value={key}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        {paired && (
          <label className="physics-label">
            Bottom fabric
            <select
              aria-label="Bottom fabric"
              value={settings.bottomFabric ?? 'wool'}
              onChange={(e) => change({ bottomFabric: e.target.value as Fabric })}
            >
              {Object.entries(fabrics).map(([key, f]) => (
                <option key={key} value={key}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="physics-slider">
          <span>
            <Wind size={12} />
            Wind <strong>{settings.wind.toFixed(1)} m/s</strong>
          </span>
          <input
            type="range"
            aria-label="Wind speed"
            min="0"
            max="6"
            step=".2"
            value={settings.wind}
            onChange={(e) => change({ wind: Number(e.target.value) })}
          />
        </label>
        {hasCuffs && (
          <label className="physics-slider">
            <span>
              Push up cuffs<strong>{((settings.cuffs ?? 0) * 10.5).toFixed(1)} cm</strong>
            </span>
            <input
              aria-label="Push up cuffs"
              type="range"
              min="0"
              max="1"
              step=".05"
              value={settings.cuffs ?? 0}
              onChange={(e) => change({ cuffs: Number(e.target.value) })}
            />
          </label>
        )}
        <label className="physics-slider">
          <span>
            Waist gather<strong>{Math.round((settings.gather ?? 0) * 100)}%</strong>
          </span>
          <input
            aria-label="Waist gather"
            type="range"
            min="0"
            max="1"
            step=".05"
            value={settings.gather ?? 0}
            onChange={(e) => change({ gather: Number(e.target.value) })}
          />
        </label>
        <label className="physics-slider">
          <span>
            Bend stiffness<strong>{(settings.bendingScale ?? 1).toFixed(2)}×</strong>
          </span>
          <input
            aria-label="Bend stiffness"
            type="range"
            min=".1"
            max="3"
            step=".05"
            value={settings.bendingScale ?? 1}
            onChange={(e) => change({ bendingScale: Number(e.target.value) })}
          />
        </label>
        <div className="strain-readout">
          <span>Edge strain</span>
          <strong>{((stats?.meanStrain || 0) * 100).toFixed(1)}% avg</strong>
          <span>{((stats?.maxStrain || 0) * 100).toFixed(1)}% max</span>
        </div>
        <details className="physics-advanced">
          <summary>Solver & pins</summary>
          <label className="physics-label">
            Gravity
            <select
              aria-label="Gravity"
              value={settings.gravity}
              onChange={(e) => change({ gravity: Number(e.target.value) })}
            >
              <option value={9.81}>Earth · 9.81 m/s²</option>
              <option value={1.62}>Moon · 1.62 m/s²</option>
              <option value={0}>Zero gravity</option>
            </select>
          </label>
          <label className="physics-label">
            Quality
            <select
              aria-label="Simulation quality"
              value={settings.substeps}
              onChange={(e) => change({ substeps: Number(e.target.value) })}
            >
              <option value={2}>Fast · 2 substeps</option>
              <option value={4}>Balanced · 4 substeps</option>
              <option value={6}>Fine · 6 substeps</option>
            </select>
          </label>
          <label className="physics-label">
            Attachment
            <select
              aria-label="Cloth attachment"
              value={settings.pinMode}
              onChange={(e) => change({ pinMode: e.target.value as 'top' | 'free' })}
            >
              <option value="top">Anchor upper edge</option>
              <option value="free">Release all pins</option>
            </select>
          </label>
          <label className="physics-checkbox">
            <input
              type="checkbox"
              checked={settings.selfCollision}
              onChange={(e) => change({ selfCollision: e.target.checked })}
            />
            Fold contact
          </label>
          <label className="physics-checkbox">
            <input
              type="checkbox"
              checked={settings.showPins}
              onChange={(e) => change({ showPins: e.target.checked })}
            />
            Show pinned points
          </label>
          <button
            className={'edit-pins ' + (settings.editPins ? 'active' : '')}
            onClick={() => change({ editPins: !settings.editPins, running: false, showPins: true })}
          >
            {settings.editPins ? 'Finish pin editing' : 'Edit pins on garment'}
          </button>
          <p>{stats?.pins || 0} pinned vertices</p>
          <p>
            Click a cloth triangle to pin or release its nearest vertex. Fold contact checks points
            against nonadjacent faces. Changing mesh detail resets the drape and pins.
          </p>
        </details>
      </section>
      <section id="garment-import" className="garment-import" aria-label="Import a garment">
        <h3>Bring your own garment</h3>
        <label className="import-target">
          Import as
          <select
            disabled={busy}
            value={target}
            onChange={(e) => setTarget(e.target.value as Slot | 'auto')}
          >
            <option value="auto">Detect from shape</option>
            <option value="upper">Top · keep bottom</option>
            <option value="lower">Bottom · keep top</option>
            <option value="full">One piece · replace both</option>
          </select>
        </label>
        <div
          role="button"
          tabIndex={0}
          aria-label="Choose garment files"
          className={'garment-drop ' + (drag ? 'dragging' : '')}
          onClick={() => !busy && fileInput.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInput.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            if (!busy) void load(Array.from(e.dataTransfer.files));
          }}
        >
          <FileUp size={24} />
          <strong>{busy ? 'Reading garment…' : 'Drop a CLO project or export here'}</strong>
          <span>OBJ · GLB · glTF · ZIP · ZPRJ · ZPAC</span>
          <small>No avatar needed · Optional textures or .fiton.json</small>
        </div>
        <input
          ref={fileInput}
          type="file"
          multiple
          accept=".json,.obj,.glb,.gltf,.zip,.zprj,.zpac,.mtl,.bin,.png,.jpg,.jpeg,.webp"
          className="sr-only"
          aria-label="Garment files"
          onChange={(e) => {
            if (e.target.files) void load(Array.from(e.target.files));
          }}
        />
        <label className="physics-label">
          Auto dress & simulate
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
        </label>
        <div className="import-sample">
          <button onClick={() => void sample()} disabled={busy}>
            Try halter OBJ <FileUp size={11} />
          </button>
          <a href={assetUrl('wardrobe/dress.obj')} download>
            Download OBJ
          </a>
        </div>
        <div className="import-sample">
          <button onClick={() => void sample(true)} disabled={busy}>
            Try flat dress <FileUp size={11} />
          </button>
          <a href={assetUrl('wardrobe/flat-dress.obj')} download>
            Download 2D panels
          </a>
        </div>
        <section className="clo-projects" aria-label="Free CLO projects">
          <strong>Free CLO projects</strong>
          {['japanese_school_uniform', 'competition_swimsuit'].map((name, i) => (
            <div key={name}>
              <button disabled={busy} onClick={() => void tryProject(name)}>
                {i ? 'Try swimsuit' : 'Try uniform'}
              </button>
              <button
                disabled={busy}
                aria-label={i ? 'Try swimsuit without avatar' : 'Try uniform without avatar'}
                onClick={() => void tryProject(name, true)}
              >
                Cloth only
              </button>
              <a href={assetUrl('clo/' + name + '.zprj')} download>
                ↓ ZPRJ · {i ? 17 : 20} MB
              </a>
            </div>
          ))}
          <div>
            <button disabled={busy} onClick={() => void tryProject('catsuit')}>
              Try catsuit · cloth only
            </button>
            <a href={assetUrl('clo/catsuit.zpac')} download>
              ↓ ZPAC · 5.5 MB
            </a>
          </div>
          <div>
            <button disabled={busy} onClick={() => void sample(true, true)}>
              Try flat skirt
            </button>
            <a href={assetUrl('clo/flat-skirt.obj')} download>
              ↓ 2D skirt OBJ
            </a>
          </div>
          <small>
            By{' '}
            <a href="https://github.com/tabjy/clo3d-patterns" target="_blank" rel="noreferrer">
              tabjy
            </a>{' '}
            ·{' '}
            <a
              href="https://creativecommons.org/licenses/by-sa/4.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY-SA 4.0
            </a>
            . Cloth only loads the garment pack without the project avatar. Preview uses simplified
            panels, estimated seams and a preset fabric. The skirt uses four flattened uniform
            panels.
          </small>
        </section>
        {error && (
          <p className="import-error" role="alert">
            {error}
          </p>
        )}
        {garment && (
          <>
            {files.upper && files.lower && (
              <div className="outfit-modes" role="group" aria-label="Edit imported garment">
                <button aria-pressed={active === 'upper'} onClick={() => onEdit('upper')}>
                  Edit top
                </button>
                <button aria-pressed={active === 'lower'} onClick={() => onEdit('lower')}>
                  Edit bottom
                </button>
              </div>
            )}
            <div className="imported-file">
              <span>
                <strong>
                  {active === 'full' ? 'One piece' : active === 'upper' ? 'Top' : 'Bottom'} ·{' '}
                  {garment.name}
                </strong>
                <small>
                  {garment.particles.toLocaleString()} particles · {garment.faces.toLocaleString()}{' '}
                  faces
                </small>
              </span>
              <button
                aria-label="Restore wardrobe garment"
                title="Restore wardrobe garment"
                onClick={() => onGarment(null, active, true)}
              >
                <X size={15} />
              </button>
            </div>
            <ArrangePanel
              key={garment.id}
              garment={garment}
              placement={placement}
              placementBody={placementBody}
              onArrange={onArrange}
              stats={stats}
              busy={busy}
            />
            <ConstructionPanel garment={garment} />
            {garment.warnings.map((w) => (
              <p className="import-warning" key={w}>
                {w}
              </p>
            ))}
            <details className="physics-advanced" open>
              <summary>Garment placement</summary>
              <label className="physics-label">
                Export units
                <select
                  aria-label="Garment units"
                  value={placement.unit}
                  onChange={(e) => {
                    change({ running: false });
                    onPlacement({ ...placement, unit: e.target.value as GarmentPlacement['unit'] });
                  }}
                >
                  <option value="m">Metres</option>
                  <option value="cm">Centimetres</option>
                  <option value="mm">Millimetres</option>
                </select>
              </label>
              {(
                [
                  ['scale', 'Scale', 0.2, 2, 0.01],
                  ['x', 'Left / right', -0.6, 0.6, 0.01],
                  ['y', 'Up / down', -1.5, 1.5, 0.01],
                  ['z', 'Front / back', -0.6, 0.6, 0.01],
                  ['yaw', 'Rotation', -180, 180, 1],
                ] as const
              ).map(([key, label, min, max, step]) => (
                <label className="physics-slider" key={key}>
                  <span>
                    {label}
                    <strong>
                      {placement[key].toFixed(key === 'yaw' ? 0 : 2)}
                      {key === 'yaw' ? '°' : key === 'scale' ? '×' : ' m'}
                    </strong>
                  </span>
                  <input
                    type="range"
                    aria-label={'Garment ' + label.toLowerCase()}
                    min={Math.min(min, Math.floor(placement[key]))}
                    max={Math.max(max, Math.ceil(placement[key]))}
                    step={step}
                    value={placement[key]}
                    onChange={(e) => {
                      change({ running: false });
                      onPlacement({ ...placement, [key]: Number(e.target.value) });
                    }}
                  />
                </label>
              ))}
              <p>
                Verify placement with simulation paused. Garment dimensions stay independent of body
                measurements.
              </p>
            </details>
          </>
        )}
        <details className="physics-advanced import-guide">
          <summary>How to export from CLO</summary>
          <ol>
            <li>Export only the garment patterns; exclude the avatar, trims and scene.</li>
            <li>Choose Thin, welded, triangulated geometry, preferably in metres and Y-up.</li>
            <li>Keep at most 6,000 simulation vertices. Coarser meshes run faster.</li>
            <li>
              Export MTL/textures with OBJ, or embed resources in GLB. Preserve its dressed
              position.
            </li>
          </ol>
          <p>
            Choose a fabric preset or include a .fiton.json with your mesh for grain, seams, fabric
            and panel placement.
          </p>
          <p>
            ZPRJ and ZPAC files can use saved 3D panels or simple flat patterns. Complex layouts
            need explicit 3D placement and sewing pairs.
          </p>
          <a
            href="https://support.clo3d.com/hc/en-us/articles/360051525034-glTF-2-0-GLTF-GLB-File"
            target="_blank"
            rel="noreferrer"
          >
            CLO’s export guide ↗
          </a>
        </details>
      </section>
    </div>
  );
}
