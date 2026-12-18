import type { ARControl, ARState } from './floorAR';
import { assetUrl } from './assets';
import './ar.css';
import './fit.css';
import { useRef, useState, useCallback, useEffect } from 'react';
import {
  ScanLine,
  Pause,
  ArrowRight,
  Check,
  ChevronDown,
  Download,
  Expand,
  Minimize,
  FileUp,
  Footprints,
  BicepsFlexed,
  Info,
  Layers,
  Move3D,
  PersonStanding,
  Play,
  RotateCcw,
  RotateCw,
  Ruler,
  Save,
  Shirt,
  Sparkles,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { FitModes, FitDetails, FitLegend } from './FitInspector';
import type { FitReport, ViewMode } from './cloth/fit';
import ModelViewer, { type Focus } from './ModelViewer';
import SimulationPanel from './SimulationPanel';
import { defaultSimulation } from './cloth/solver';
import type { SimulationSettings, SimulationStats } from './cloth/solver';
import type { PlacementBody } from './cloth/placementField';
import type { GarmentPlacement } from './cloth/garmentImport';
import MeasurementInput from './MeasurementInput';
import {
  defaults,
  fitFor,
  garmentColors,
  fabricFor,
  garments,
  measurementFields,
  modelStorageKey,
  restoreModel,
  skinTones,
} from './model';
import { wear, slotFor, type ModelState, type Pose, type Slot } from './model';
import { outfitPieces, changeSlot, type Imports } from './cloth/outfit';
import OutfitPicker from './OutfitPicker';
function demoPose(time: number): Pose {
  const phase = time % 4.4;
  return phase < 0.45
    ? 'stand'
    : phase < 1.75
      ? 'walk'
      : phase < 2.7
        ? 'run'
        : phase < 3.6
          ? 'flex'
          : 'stand';
}
export default function Editor() {
  const params = new URLSearchParams(window.location.search);
  const [demo, setDemo] = useState(() => params.get('demo') === 'indigo');
  const [expanded, setExpanded] = useState(demo);
  useEffect(() => {
    if (!expanded) return;
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') setExpanded(false);
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [expanded]);
  const replay = useRef<HTMLDialogElement>(null);
  const [watching, setWatching] = useState(false);
  const [porcelain, setPorcelain] = useState(true);
  const [model, setModel] = useState<ModelState>(() => {
    let saved = structuredClone(defaults);
    try {
      saved = restoreModel(localStorage.getItem(modelStorageKey));
    } catch {
      /* Storage may be disabled. The preview works without it. */
    }
    return demo || params.get('look') === 'indigo'
      ? { ...wear(wear(saved, 'sweater'), 'slacks'), size: 'M' }
      : saved;
  });
  const [tab, setTab] = useState<'measurements' | 'appearance'>('measurements');
  const [focus, setFocus] = useState<Focus>('full');
  const [pose, setPose] = useState<Pose>(slotFor(model.garment) === 'upper' ? 'stand' : 'idle');
  const [view, setView] = useState<ViewMode>('fabric');
  const [report, setReport] = useState<FitReport | null>(null);
  const [collection, setCollection] = useState<'all' | 'men' | 'women'>('all');
  const thumbnails = useRef<Record<string, HTMLCanvasElement | null>>({});
  const wardrobe = useRef<HTMLDivElement>(null);
  const changeMode = (mode: ViewMode) => {
    setView(mode);
    if (mode !== 'fabric') wardrobe.current?.scrollTo({ top: 0 });
  };
  const openReport = () => {
    setExpanded(false);
    setMobilePanel('wardrobe');
    requestAnimationFrame(() => wardrobe.current?.scrollTo({ top: 0, behavior: 'smooth' }));
  };
  const [wireframe, setWireframe] = useState(false);
  const [autoRotate, setAutoRotate] = useState(false);
  const [resetView, setResetView] = useState(0);
  const arRef = useRef<ARControl | null>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const [arState, setARState] = useState<ARState>('off');
  const [arError, setARError] = useState('');
  const arActive = arState !== 'off' && arState !== 'starting';
  const placed = arState === 'placed';
  const [ready, setReady] = useState(false);
  const [toast, setToast] = useState('');
  const [mobilePanel, setMobilePanel] = useState<'body' | 'wardrobe' | null>(null);
  const [info, setInfo] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [unit, setUnit] = useState<'cm' | 'in'>('cm');
  const [simulation, setSimulation] = useState<SimulationSettings>(() => {
    const mobile = matchMedia('(pointer:coarse)').matches;
    return {
      ...defaultSimulation,
      fine: false,
      selfCollision: !mobile,
      substeps: 2,
      fabric: fabricFor(model.garment),
      bottomFabric: fabricFor(model.lower),
    };
  });
  const [stats, setStats] = useState<SimulationStats | null>(null);
  const [files, setFiles] = useState<Imports>({});
  const [editing, setEditing] = useState<Slot>('full');
  const [dye, setDye] = useState<'upper' | 'lower'>('upper');
  const active = files[editing] ? editing : files.upper ? 'upper' : files.lower ? 'lower' : 'full';
  const imported = files[active]?.garment ?? null;
  const placementBody = useRef<PlacementBody | null>(null);
  const placement = files[active]?.placement ?? { unit: 'm', scale: 1, x: 0, y: 0, z: 0, yaw: 0 };
  const setPlacement = (next: GarmentPlacement) =>
    setFiles((old) =>
      old[active] ? { ...old, [active]: { ...old[active], placement: next } } : old,
    );
  const upperFile = files.upper?.garment,
    lowerFile = files.lower?.garment,
    fullFile = files.full?.garment;
  useEffect(() => () => upperFile?.dispose(), [upperFile]);
  useEffect(() => () => lowerFile?.dispose(), [lowerFile]);
  useEffect(() => () => fullFile?.dispose(), [fullFile]);
  const pieces = outfitPieces(model, files);
  const paired = pieces.length === 2;
  const isIndigo = paired && !imported && model.upper === 'sweater' && model.lower === 'slacks';
  const selected = (id: ModelState['garment']) => pieces.some((p) => !p.file && p.style === id);
  const dyeLower = paired && dye === 'lower';
  const dyeColor = dyeLower ? model.bottomColor : model.color;
  const [exportKey, setExportKey] = useState(0);
  const onStats = useCallback((next: SimulationStats) => setStats(next), []);
  const showToast = (text: string) => {
    setToast(text);
    setTimeout(() => setToast(''), 3500);
  };
  const update = (patch: Partial<ModelState>) => setModel((prev) => ({ ...prev, ...patch }));
  const chooseStyle = (garment: ModelState['garment'], both = false) => {
    const slot = slotFor(garment);
    const next = both ? wear(wear(model, 'sweater'), 'slacks') : wear(model, garment);
    const keep = both ? {} : changeSlot(files, slot);
    setFiles(keep);
    setDye(slot === 'lower' ? 'lower' : 'upper');
    setFocus('full');
    setPose('idle');

    setStats(null);
    setDemo(false);
    setModel(next);
    setSimulation((s) => ({
      ...s,
      editPins: false,
      running: true,
      pinMode: 'top',
      fabric: keep.upper ? s.fabric : fabricFor(next.garment),
      bottomFabric: keep.lower ? s.bottomFabric : fabricFor(next.lower),
      cuffs: 0,
      gather: 0,
      wind: 0,
      bendingScale: 1,
    }));
  };
  const indigo = (play: boolean) => {
    chooseStyle('sweater', true);
    setPose('stand');

    setDemo(play);
    setPorcelain(true);
    setView('fabric');
    setWireframe(false);
    setAutoRotate(false);
    setMobilePanel(null);
    setResetView((k) => k + 1);
    setSimulation((s) => ({ ...s, bottomFabric: 'wool', gravity: 9.81, showPins: false }));
  };
  const study = (name: Exclude<Focus, 'full'>) => {
    const garment = name === 'skirt' ? 'camisole' : name === 'waist' ? 'dress' : 'shirt';
    chooseStyle(garment);
    setFocus(name);
    setView('fabric');
    setWireframe(false);
    setAutoRotate(false);
    setMobilePanel(null);
    setPose(name === 'elbow' ? 'flex' : name === 'skirt' ? 'walk' : 'idle');
    update({
      color: name === 'elbow' ? '#779aba' : name === 'waist' ? '#709fb7' : '#bc9b51',
      size: name === 'waist' ? 'L' : 'M',
    });
    setSimulation((s) => ({
      ...s,
      fine: true,
      selfCollision: true,
      substeps: 4,
      showPins: false,
      cuffs: name === 'elbow' ? 0.8 : 0,
      gather: name === 'waist' ? 1 : 0,
      wind: name === 'skirt' ? 1.65 : 0,
      gravity: 9.81,
      fabric: name === 'skirt' ? 'silk' : 'cotton',
    }));
  };
  const save = () => {
    try {
      localStorage.setItem(modelStorageKey, JSON.stringify(model));
      showToast(
        imported
          ? 'Model and wardrobe choices saved. Imported files stay in this session.'
          : 'Your model is saved in this browser.',
      );
    } catch {
      showToast('Browser storage is unavailable. Download your model to keep a copy.');
    }
  };
  const fit = fitFor(model);
  const hasGarment = pieces.length > 0;
  const activePose = demo && isIndigo ? demoPose(stats?.time ?? 0) : pose;
  const mode = hasGarment ? view : 'fabric';
  const onReady = useCallback(() => setReady(true), []);
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ version: 1, ...model }, null, 2)], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cloth-fiton-online-model.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Your model measurements have been downloaded.');
  };
  return (
    <div
      ref={overlay}
      className={'editor-page' + (arActive ? ' in-ar' : '') + (placed ? ' ar-placed' : '')}
    >
      {arActive && (
        <>
          <div className="ar-top">
            <strong>1∶1 · {model.measurements.height} cm</strong>
            {placed && (
              <button
                onClick={() => {
                  setMobilePanel(null);
                  arRef.current?.move();
                }}
              >
                Move
              </button>
            )}
            <button onClick={() => arRef.current?.exit()}>Exit AR</button>
          </div>
          {!placed ? (
            <div className="ar-place" role="status">
              <strong>{arState === 'ready' ? 'Floor detected' : 'Find a clear floor'}</strong>
              <p>
                Point your phone down and move it slowly. Aim at an open space about 2 metres away.
              </p>
              <button disabled={arState !== 'ready'} onClick={() => arRef.current?.place()}>
                Place model
              </button>
            </div>
          ) : (
            <div className="ar-tools">
              <button onClick={() => arRef.current?.turn(-Math.PI / 8)} aria-label="Rotate left">
                <RotateCcw size={17} />
              </button>
              <button onClick={() => arRef.current?.turn(Math.PI / 8)} aria-label="Rotate right">
                <RotateCw size={17} />
              </button>
              <button
                onClick={() =>
                  setSimulation((s) => ({ ...s, running: !s.running, editPins: false }))
                }
              >
                {simulation.running ? <Pause size={15} /> : <Play size={15} />}
                {simulation.running ? 'Pause' : 'Simulate'}
              </button>
              <button onClick={() => setMobilePanel('body')}>Body</button>
              <button onClick={() => setMobilePanel('wardrobe')}>Garments</button>
            </div>
          )}
        </>
      )}
      {placed && simulation.editPins && (
        <div className="ar-pin-hint">Tap fabric to change a pin. Press Simulate to resume.</div>
      )}
      {arError && (
        <div
          className="ar-help"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ar-title"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setARError('');
          }}
        >
          <div>
            <ScanLine size={24} />
            <h2 id="ar-title">View at life size</h2>
            <p>{arError}</p>
            <p>
              Use HTTPS or forward port 5174 through Chrome DevTools over USB and open{' '}
              <b>localhost:5174</b> on the phone.
            </p>
            <button autoFocus className="button button-primary" onClick={() => setARError('')}>
              Back to fitting room
            </button>
          </div>
        </div>
      )}
      <header className="workspace-bar">
        <div>
          <img className="editor-logo" src={assetUrl('fiton.svg')} alt="" width="32" height="32" />
          <div>
            <span className="eyebrow">Cloth Fiton Online</span>
            <h1>Garment editor</h1>
          </div>
        </div>
        <div>
          <button
            className="icon-button info-toggle"
            title="About this demo"
            aria-label="About this demo"
            onClick={() => setInfo(true)}
          >
            <Info size={18} />
          </button>
          <button className="button button-outline export-button" onClick={download}>
            <Download size={15} />
            Export model
          </button>
          <button
            className="button button-outline import-garment-button"
            onClick={() => {
              setMobilePanel('wardrobe');
              requestAnimationFrame(() =>
                document
                  .getElementById('garment-import')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }),
              );
            }}
            aria-label="Import garment"
          >
            <FileUp size={15} />
            <span>Import garment</span>
          </button>
          <button className="button button-primary save-button" onClick={save}>
            <Save size={15} />
            Save model
          </button>
        </div>
      </header>
      <div className="mobile-workspace-tabs">
        <button
          className={mobilePanel === 'body' ? 'active' : ''}
          onClick={() => setMobilePanel(mobilePanel === 'body' ? null : 'body')}
        >
          <Ruler size={16} />
          Your body
        </button>
        <button
          className={mobilePanel === null ? 'active' : ''}
          onClick={() => setMobilePanel(null)}
        >
          <Move3D size={16} />
          3D view
        </button>
        <button
          className={mobilePanel === 'wardrobe' ? 'active' : ''}
          onClick={() => setMobilePanel(mobilePanel === 'wardrobe' ? null : 'wardrobe')}
        >
          <Shirt size={16} />
          Wardrobe
        </button>
      </div>
      <div className="fitting-workspace">
        <aside
          className={
            'body-panel workspace-panel ' + (mobilePanel === 'body' ? 'mobile-visible' : '')
          }
        >
          <div className="panel-heading">
            <div className="panel-icon">
              <UserRound size={17} />
            </div>
            <div>
              <h2>Make it you.</h2>
              <p>A body built from your measurements.</p>
            </div>
            <button
              className="mobile-close icon-button"
              aria-label="Close body panel"
              onClick={() => setMobilePanel(null)}
            >
              <X size={18} />
            </button>
          </div>
          <div className="panel-tabs">
            <button
              className={tab === 'measurements' ? 'active' : ''}
              onClick={() => setTab('measurements')}
            >
              Measurements
            </button>
            <button
              className={tab === 'appearance' ? 'active' : ''}
              onClick={() => setTab('appearance')}
            >
              Appearance
            </button>
          </div>
          <div className="panel-scroll">
            {tab === 'measurements' ? (
              <>
                <div className="control-label">
                  <label htmlFor="body-type">Body type</label>
                  <span className="muted">01</span>
                </div>
                <div className="segmented-control" id="body-type">
                  {(['female', 'male'] as const).map((g) => (
                    <button
                      key={g}
                      className={model.bodyType === g ? 'selected' : ''}
                      onClick={() => update({ bodyType: g })}
                    >
                      {g === 'female' ? 'Female' : 'Male'}
                    </button>
                  ))}
                </div>
                <div className="control-label measurement-header">
                  <span>Body measurements</span>
                  <div className="unit-switch">
                    <button className={unit === 'cm' ? 'active' : ''} onClick={() => setUnit('cm')}>
                      cm
                    </button>
                    <button className={unit === 'in' ? 'active' : ''} onClick={() => setUnit('in')}>
                      in
                    </button>
                  </div>
                </div>
                <p className="control-hint">Use a soft tape. Keep it snug, not tight.</p>
                <div className="measurement-controls">
                  {measurementFields.map((field) => {
                    const value = model.measurements[field.key];
                    const display = unit === 'cm' ? value : Math.round((value / 2.54) * 10) / 10;
                    return (
                      <div className="measurement-control" key={field.key}>
                        <div>
                          <label htmlFor={'range-' + field.key}>{field.label}</label>
                          <div className="number-unit">
                            <MeasurementInput
                              key={field.key + unit}
                              label={field.label + ' value'}
                              min={unit === 'cm' ? field.min : Math.ceil(field.min / 2.54)}
                              max={unit === 'cm' ? field.max : Math.floor(field.max / 2.54)}
                              step={unit === 'cm' ? 1 : 0.1}
                              value={display}
                              onCommit={(n) =>
                                update({
                                  measurements: {
                                    ...model.measurements,
                                    [field.key]: Math.round(n * (unit === 'in' ? 2.54 : 1)),
                                  },
                                })
                              }
                            />
                            <span>{unit}</span>
                          </div>
                        </div>
                        <input
                          id={'range-' + field.key}
                          type="range"
                          min={field.min}
                          max={field.max}
                          value={value}
                          onChange={(e) =>
                            update({
                              measurements: {
                                ...model.measurements,
                                [field.key]: Number(e.target.value),
                              },
                            })
                          }
                          style={
                            {
                              '--progress': `${((value - field.min) / (field.max - field.min)) * 100}%`,
                            } as React.CSSProperties
                          }
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="privacy-tip">
                  <ShieldIcon />
                  <p>Your measurements stay in this browser.</p>
                </div>
              </>
            ) : (
              <>
                <label className="model-name">
                  Model name
                  <input
                    value={model.name}
                    maxLength={40}
                    onChange={(e) => update({ name: e.target.value })}
                  />
                </label>
                <div className="control-label">
                  <span>Skin tone</span>
                </div>
                <div className="skin-swatches">
                  {skinTones.map((color) => (
                    <button
                      key={color}
                      aria-label={'Skin tone ' + color}
                      aria-pressed={model.skin === color}
                      style={{ background: color }}
                      className={model.skin === color ? 'selected' : ''}
                      onClick={() => {
                        setPorcelain(false);
                        update({ skin: color });
                      }}
                    >
                      {model.skin === color && <Check size={17} />}
                    </button>
                  ))}
                </div>
                <div className="appearance-preview">
                  <UserRound size={35} />
                  <h3>Your model, your way.</h3>
                  <p>
                    Rotate your model to see your look from every angle. All changes are reflected
                    in real time.
                  </p>
                </div>
                <button className="button button-outline wide" onClick={download}>
                  <Download size={16} />
                  Download measurements
                </button>
              </>
            )}
          </div>
          <div className="panel-bottom">
            <button className="reset-button" onClick={() => setConfirmReset(true)}>
              <RotateCcw size={14} />
              Reset measurements
            </button>
            <span>8-point body model</span>
          </div>
        </aside>
        <section
          className={
            'viewer-panel' +
            (paired ? ' outfit-view' : '') +
            (expanded && !arActive ? ' expanded-view' : '')
          }
          aria-label="3D fitting room"
        >
          <button
            className="ar-enter"
            disabled={!ready || arState !== 'off'}
            aria-label="View in AR"
            onClick={() => {
              if (overlay.current && arRef.current) void arRef.current.start(overlay.current);
            }}
          >
            <ScanLine size={16} />
            {arState === 'starting' ? 'Starting…' : 'View in AR'}
          </button>
          <div className="viewer-heading">
            <div>
              <span className="live-pill">
                <i />
                {ready ? 'LIVE 3D VIEW' : 'LOADING 3D'}
              </span>
              <span className="model-caption">
                {paired
                  ? demo
                    ? 'Motion demo · Indigo set'
                    : isIndigo
                      ? 'Indigo set · ' + model.size
                      : imported
                        ? 'Two-piece outfit'
                        : 'Outfit · ' + model.size
                  : model.name || 'My model'}{' '}
                · {model.measurements.height} cm
              </span>
            </div>
            <button
              className="icon-button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? 'Exit expanded view' : 'Expand fitting room'}
              title={expanded ? 'Exit expanded view (Esc)' : 'Expand fitting room'}
            >
              {expanded ? <Minimize size={17} /> : <Expand size={17} />}
            </button>
          </div>
          {hasGarment ? (
            <FitModes mode={mode} change={changeMode} />
          ) : (
            <div className="no-fit">Choose a garment to inspect fit</div>
          )}
          <ModelViewer
            suspended={watching}
            arRef={arRef}
            onAR={(state, message) => {
              setARState(state);
              if (message) setARError(message);
              if (state === 'off' || state === 'scanning') setMobilePanel(null);
              if (state === 'scanning') {
                setAutoRotate(false);
                setPose((p) => (p === 'turn' ? 'idle' : p));
                setSimulation((s) => ({ ...s, editPins: false }));
              }
            }}
            focus={focus}
            thumbnails={thumbnails.current}
            model={model}
            pose={activePose}
            neutral={porcelain}
            mode={mode}
            onFit={setReport}
            wireframe={wireframe}
            autoRotate={autoRotate}
            resetView={resetView}
            onReady={onReady}
            simulation={simulation}
            imports={files}
            paired={paired}
            placementBody={placementBody}
            exportKey={exportKey}
            onStats={onStats}
            onSimulationError={(message) => {
              showToast(message);
              setSimulation((s) => ({ ...s, running: false }));
            }}
          />
          {hasGarment && stats?.held && (
            <div className="overlap-warning" role="status">
              Holding last clear pose · Check size and placement
            </div>
          )}
          {hasGarment && !!stats?.intersections && (
            <div className="overlap-warning" role="status">
              {simulation.running
                ? 'Garment only · Overlap detected. Change size or placement.'
                : 'Garment only · Adjust placement or simulate'}
            </div>
          )}
          <div className="viewer-side-controls">
            {(['full', 'elbow', 'waist', 'skirt'] as const).map((key, i) => (
              <button
                className={'icon-button focus-control ' + (focus === key ? 'active' : '')}
                aria-pressed={focus === key}
                aria-label={'Focus on ' + (paired && key === 'skirt' ? 'legs' : key)}
                key={key}
                onClick={() => setFocus(key)}
              >
                {['Full', 'Arm', 'Waist', paired ? 'Legs' : 'Skirt'][i]}
              </button>
            ))}
            <button
              className={'icon-button ' + (autoRotate ? 'active' : '')}
              onClick={() => setAutoRotate(!autoRotate)}
              aria-label="Auto rotate"
              aria-pressed={autoRotate}
              title="Auto rotate"
            >
              <RotateCw size={18} />
            </button>
            <button
              className={'icon-button ' + (wireframe ? 'active' : '')}
              onClick={() => setWireframe(!wireframe)}
              aria-label="Wireframe view"
              aria-pressed={wireframe}
              title="Wireframe view"
            >
              <Layers size={18} />
            </button>
            <button
              className="icon-button"
              onClick={() => {
                setFocus('full');
                setResetView((v) => v + 1);
              }}
              aria-label="Reset view"
              title="Reset view"
            >
              <RotateCcw size={17} />
            </button>
          </div>
          {mode !== 'fabric' && (
            <FitLegend
              mode={mode}
              editing={simulation.editPins}
              running={simulation.running}
              toggle={() => setSimulation((s) => ({ ...s, running: !s.running }))}
              report={report}
              open={openReport}
            />
          )}
          <div className="viewer-footer">
            {!paired && (
              <p>
                <Move3D size={14} />
                Drag to rotate <i /> Scroll to zoom
              </p>
            )}
            <div className="animation-controls" role="group" aria-label="Model pose">
              {(
                [
                  ['stand', PersonStanding, 'Stand'],
                  ['idle', PersonStanding, 'Idle'],
                  ['walk', Footprints, 'Walk'],
                  ['run', ActivityIcon, 'Run'],
                  ['flex', BicepsFlexed, 'Flex'],
                  ['turn', RotateCw, 'Turn'],
                ] as const
              )
                .filter(
                  ([p]) =>
                    (p !== 'stand' || paired || !!imported) &&
                    (p !== 'turn' || (!arActive && !paired)),
                )
                .map(([p, Icon, label]) => (
                  <button
                    key={p}
                    onClick={() => {
                      setDemo(false);
                      setPose(p);
                      if (!simulation.running && hasGarment)
                        setSimulation((s) => ({ ...s, running: true, editPins: false }));
                    }}
                    className={activePose === p ? 'selected' : ''}
                    aria-pressed={activePose === p}
                  >
                    <Icon size={16} />
                    <span>{label}</span>
                    {activePose === p && p !== 'idle' && p !== 'stand' && (
                      <Play className="playing-indicator" size={8} fill="currentColor" />
                    )}
                  </button>
                ))}
            </div>
            <span className="powered-caption">
              CLOTH FITON <span>ONLINE</span>
            </span>
          </div>
        </section>
        <aside
          className={
            'wardrobe-panel workspace-panel ' + (mobilePanel === 'wardrobe' ? 'mobile-visible' : '')
          }
        >
          <div className="panel-heading">
            <div className="panel-icon">
              <Shirt size={17} />
            </div>
            <div>
              <h2>Garment studio.</h2>
              <p>Import, drape and inspect.</p>
            </div>
            <button
              className="mobile-close icon-button"
              aria-label="Close wardrobe"
              onClick={() => setMobilePanel(null)}
            >
              <X size={18} />
            </button>
          </div>
          <div className="panel-scroll" ref={wardrobe}>
            {mode !== 'fabric' &&
              (stats?.intersections ? (
                <p className="import-warning">
                  Fit report unavailable while body surfaces intersect.
                </p>
              ) : (
                <FitDetails
                  mode={mode}
                  report={report}
                  model={model}
                  imported={!!imported}
                  running={simulation.running}
                  simulated={!!stats?.time}
                  resize={(size) => update({ size })}
                />
              ))}
            <OutfitPicker model={model} pieces={pieces} choose={chooseStyle} />

            <div className="outfit-status">
              <label>
                <input
                  type="checkbox"
                  checked={porcelain}
                  onChange={(e) => setPorcelain(e.target.checked)}
                />
                White form
              </label>
              <span className={stats?.held || stats?.intersections ? 'warning' : ''}>
                {stats?.held
                  ? 'Pose held'
                  : stats?.intersections
                    ? 'Overlap'
                    : stats?.time
                      ? paired
                        ? 'Layers clear'
                        : 'Body clear'
                      : 'Settling…'}
              </span>
            </div>

            <section className="outfit-study" aria-label="Indigo set">
              <div>
                <strong>Indigo set</strong>
                <span>{isIndigo ? 'Selected' : 'Full outfit'}</span>
              </div>
              <p>Fisherman knit + wool trousers</p>
              {!arActive && (
                <button
                  className="replay-link"
                  onClick={() => {
                    replay.current?.showModal();
                    setWatching(true);
                  }}
                >
                  <Play size={11} fill="currentColor" /> Watch recording <span>6s · 30 fps</span>
                </button>
              )}
              <dialog
                className="outfit-replay"
                aria-label="Indigo set recording"
                ref={replay}
                onClose={() => setWatching(false)}
              >
                <header>
                  <div>
                    <strong>Indigo set</strong>
                    <p>Simulation recording · 170 cm · Size M</p>
                  </div>
                  <button aria-label="Close recording" onClick={() => replay.current?.close()}>
                    <X size={20} />
                  </button>
                </header>
                {watching && (
                  <video
                    aria-label="Simulated sweater and trousers during walking, running and arm flexion"
                    src={assetUrl('indigo-motion.mp4')}
                    controls
                    autoPlay
                    playsInline
                    loop
                    muted
                  />
                )}
                <a href={assetUrl('indigo-motion.mp4')} download>
                  <Download size={14} /> Download MP4
                </a>
              </dialog>
              <div className="outfit-actions">
                <button aria-pressed={isIndigo && !demo} onClick={() => indigo(false)}>
                  <Shirt size={13} />
                  Try outfit
                </button>
                <button
                  aria-pressed={isIndigo && demo}
                  onClick={() => {
                    if (isIndigo && demo) {
                      setDemo(false);
                      setPose('stand');
                    } else indigo(true);
                  }}
                >
                  <Play size={12} />
                  {demo && isIndigo ? 'End demo' : 'Play demo'}
                </button>
              </div>
            </section>
            <section className="drape-studies" aria-label="Drape studies">
              <div>
                <strong>Drape studies</strong>
                <span>{simulation.fine ? 'Fine' : 'Live'}</span>
              </div>
              <p>Load a look and inspect its folds.</p>
              <div className="study-row">
                {(['waist', 'elbow', 'skirt'] as const).map((name, i) => (
                  <button key={name} onClick={() => study(name)}>
                    {['Gather', 'Sleeves', 'Flow'][i]}
                  </button>
                ))}
              </div>
            </section>
            <div className="wardrobe-shortcuts">
              <button
                onClick={() =>
                  document.querySelector('.clo-projects')?.scrollIntoView({ block: 'center' })
                }
              >
                Free CLO files <ArrowRight size={12} />
              </button>
              <button
                onClick={() =>
                  document.querySelector('.physics-section')?.scrollIntoView({ block: 'start' })
                }
              >
                Physics
              </button>
              <button
                onClick={() =>
                  document.querySelector('.wardrobe-controls')?.scrollIntoView({ block: 'start' })
                }
              >
                Size &amp; color
              </button>
            </div>
            <div className="collection-tabs" role="group" aria-label="Wardrobe filter">
              {(['all', 'men', 'women'] as const).map((key, i) => (
                <button
                  key={key}
                  aria-pressed={collection === key}
                  onClick={() => setCollection(key)}
                >
                  {['All styles', 'Men', 'Women'][i]}
                </button>
              ))}
            </div>
            <div className="garment-grid">
              {[...garments.slice(4), ...garments.slice(0, 4)].map((g) => (
                <button
                  className={'garment-card ' + (selected(g.id) ? 'selected' : '')}
                  hidden={
                    collection !== 'all' &&
                    (collection === 'men'
                      ? !['sweater', 'slacks', 'shirt', 'mensjeans', 'tee'].includes(g.id)
                      : ['shirt', 'mensjeans'].includes(g.id))
                  }
                  key={g.id}
                  onClick={() => {
                    chooseStyle(g.id);
                  }}
                  aria-pressed={selected(g.id)}
                >
                  <div className="garment-thumb">
                    <canvas
                      width={192}
                      height={224}
                      aria-hidden="true"
                      ref={(el) => {
                        thumbnails.current[g.id] = el;
                      }}
                      className="garment-illustration"
                    />
                    {selected(g.id) && (
                      <span className="garment-check">
                        <Check size={10} />
                      </span>
                    )}
                  </div>
                  <span>{g.name}</span>
                  <small>
                    {g.id === 'sweater'
                      ? 'KNIT'
                      : g.id === 'slacks'
                        ? 'WOOL'
                        : g.id === 'tee'
                          ? 'JERSEY'
                          : fabricFor(g.id) === 'denim'
                            ? 'DENIM'
                            : 'COTTON'}
                  </small>
                </button>
              ))}
            </div>
            <SimulationPanel
              placementBody={placementBody}
              onArrange={(next, simulate) => {
                setPose('stand');
                setFocus('full');
                setStats(null);
                setView('fabric');
                setAutoRotate(false);
                setResetView((k) => k + 1);
                setPlacement(next);
                setSimulation((s) => ({
                  ...s,
                  running: simulate,
                  editPins: false,
                  showPins: false,
                  pinMode: 'top',
                  resetKey: s.resetKey + 1,
                }));
                if (simulate) setMobilePanel(null);
              }}
              paired={paired}
              hasCuffs={!files.upper && !files.full && ['shirt', 'sweater'].includes(model.garment)}
              settings={simulation}
              onSettings={(settings) => {
                setSimulation(settings);
                if (placed && settings.editPins) setMobilePanel(null);
              }}
              stats={hasGarment ? stats : null}
              garment={imported}
              files={files}
              active={active}
              onEdit={setEditing}
              onGarment={(g, slot, simulate, lower) => {
                const nextFiles = changeSlot(
                  files,
                  slot,
                  g ? { garment: g, placement: g.automatic?.placement ?? g.placement } : undefined,
                );
                if (lower)
                  nextFiles.lower = {
                    garment: lower,
                    placement: lower.automatic?.placement ?? lower.placement,
                  };
                const next =
                  slot === 'full'
                    ? model
                    : slotFor(model.garment) === 'full'
                      ? wear(model, model.upper)
                      : model;
                setFiles(nextFiles);
                setEditing(slot);
                setFocus('full');
                setPose('stand');
                setDemo(false);
                setStats(null);
                setView('fabric');
                setDye(slot === 'lower' ? 'lower' : 'upper');
                setModel({
                  ...next,
                  ...(slot === 'lower' ? { bottomColor: '#ffffff' } : { color: '#ffffff' }),
                  ...(lower ? { bottomColor: '#ffffff' } : {}),
                });
                setSimulation((s) => ({
                  ...s,
                  running: simulate,
                  showPins: false,
                  editPins: false,
                  pinMode: 'top',
                  fabric:
                    nextFiles.full || nextFiles.upper
                      ? slot === 'lower'
                        ? s.fabric
                        : g?.nativePanels
                          ? (g.fabricHint ?? 'knit')
                          : 'cotton'
                      : fabricFor(next.garment),
                  bottomFabric: lower
                    ? (lower.fabricHint ?? 'cotton')
                    : nextFiles.lower
                      ? slot === 'lower'
                        ? 'cotton'
                        : s.bottomFabric
                      : fabricFor(next.lower),
                  wind: 0,
                  gather: 0,
                  cuffs: 0,
                  resetKey: s.resetKey + 1,
                }));
              }}
              placement={placement}
              onPlacement={setPlacement}
              onExport={() => setExportKey((k) => k + 1)}
            />
            <div className="wardrobe-controls">
              <div className="control-label">
                <span>
                  {paired ? (
                    <select
                      className="dye-slot"
                      aria-label="Recolor garment"
                      value={dye}
                      onChange={(e) => setDye(e.target.value as 'lower' | 'upper')}
                    >
                      <option value="upper">Top color</option>
                      <option value="lower">Bottom color</option>
                    </select>
                  ) : model.color === '#ffffff' ? (
                    'Original texture'
                  ) : (
                    'Solid color'
                  )}
                </span>
                <span className="muted">
                  {garmentColors.indexOf(dyeColor) + 1} / {garmentColors.length}
                </span>
              </div>
              <div className="color-swatches">
                {garmentColors.map((c, i) => (
                  <button
                    key={c}
                    aria-label={
                      [
                        'Original texture',
                        'Cobalt blue',
                        'Ivory',
                        'Charcoal',
                        'Rose',
                        'Sage',
                        'Lavender',
                        'Sky blue',
                        'Glacier',
                        'Ochre',
                      ][i]
                    }
                    aria-pressed={dyeColor === c}
                    onClick={() => update(dyeLower ? { bottomColor: c } : { color: c })}
                    style={{ background: c }}
                    className={model.color === c ? 'selected' : ''}
                  >
                    {model.color === c && <Check size={12} />}
                  </button>
                ))}
              </div>
              <div className="control-label">
                <span>Size</span>
                <span className="size-guide">
                  {imported ? 'Exported dimensions' : 'Reference chart'}
                </span>
              </div>
              <div className="size-buttons">
                {(['XS', 'S', 'M', 'L', 'XL'] as const).map((s) => (
                  <button
                    key={s}
                    disabled={!!imported}
                    aria-pressed={!imported && model.size === s}
                    className={!imported && model.size === s ? 'selected' : ''}
                    onClick={() => update({ size: s })}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <div className={'fit-summary ' + (imported || !hasGarment ? '' : fit.tone)}>
                <span className="status-dot" />
                <div>
                  <strong>{imported ? 'Imported dimensions' : fit.label}</strong>
                  <p>
                    {imported
                      ? 'Select Body fit, Tension or Stretch in the viewer.'
                      : fit.inRange
                        ? 'Suggested size ' + fit.recommended + ' · reference chart'
                        : 'No listed size has 2 cm of room everywhere.'}
                  </p>
                </div>
                <Sparkles size={15} />
              </div>
              {hasGarment && (
                <button
                  className="inspect-link"
                  onClick={() => {
                    changeMode('fit');
                    setMobilePanel(null);
                  }}
                >
                  Inspect body fit & tension <ArrowRight size={13} />
                </button>
              )}
              <p className="simulation-note">
                <Info size={12} />
                Contact uses the moving body surface with 5 mm clearance.
              </p>
            </div>
            <div className="wardrobe-callout">
              <span className="eyebrow">Made for every angle</span>
              <p>
                Good clothes start
                <br />
                with a <em>great fit.</em>
              </p>
              <span>Explore. Try on. Make it yours.</span>
            </div>
          </div>
          <div className="panel-bottom">
            <span className="status-dot" />
            <span>10 styles · 3 CLO samples</span>
            <ChevronDown size={12} />
          </div>
        </aside>
      </div>
      <div className="workspace-status">
        <span>
          <span className="status-dot" />
          All processing happens in your browser
        </span>
        <span>3D FIT PREVIEW</span>
        <button onClick={() => setInfo(true)}>
          About the demo <ArrowRight size={12} />
        </button>
      </div>
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
          <button onClick={() => setToast('')} aria-label="Dismiss notification">
            <X size={14} />
          </button>
        </div>
      )}
      {info && (
        <div className="modal-backdrop" onClick={() => setInfo(false)}>
          <section
            className="modal panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="demo-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close icon-button"
              aria-label="Close demo information"
              onClick={() => setInfo(false)}
            >
              <X />
            </button>
            <span className="panel-icon">
              <Sparkles />
            </span>
            <h2 id="demo-title">
              A fitting room
              <br />
              <em>you can explore.</em>
            </h2>
            <p>
              Cloth Fiton Online uses a local Three.js renderer and XPBD cloth solver. Your body is
              generated from eight measurements, and your saved model stays in this browser.
            </p>
            <p>
              The solver computes gravity, edge stretch, bending, wind and body contact. It is a
              browser preview with approximate collision handling, not CLO’s fabric engine. Import a
              Thin, welded OBJ or GLB export to simulate your own garment locally.
            </p>
            <button className="button button-primary wide" onClick={() => setInfo(false)}>
              Let’s try it on <ArrowRight size={17} />
            </button>
          </section>
        </div>
      )}
      {confirmReset && (
        <div className="modal-backdrop" onClick={() => setConfirmReset(false)}>
          <section
            className="modal panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="reset-title">Start fresh?</h2>
            <p>
              This resets your model and removes the saved model from this browser. You can export a
              copy first.
            </p>
            <div className="modal-actions">
              <button className="button button-outline" onClick={() => setConfirmReset(false)}>
                Keep my model
              </button>
              <button
                className="button button-primary"
                onClick={() => {
                  try {
                    localStorage.removeItem(modelStorageKey);
                  } catch {
                    /* Storage unavailable. */
                  }
                  setFiles({});
                  setDemo(false);
                  setPose('stand');
                  setDye('upper');
                  setStats(null);
                  setSimulation((s) => ({
                    ...s,
                    running: true,
                    fabric: 'knit',
                    bottomFabric: 'wool',
                    editPins: false,
                    showPins: false,
                    cuffs: 0,
                    gather: 0,
                    wind: 0,
                    pinMode: 'top',
                  }));
                  setModel(structuredClone(defaults));
                  setConfirmReset(false);
                  showToast('Your model has been reset.');
                }}
              >
                <Trash2 size={15} />
                Reset model
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
function ShieldIcon() {
  return (
    <svg
      width="17"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <path d="m12 3 8 3v7c0 5-8 8-8 8s-8-3-8-8V6z" />
      <path d="m8 12 3 3 5-6" />
    </svg>
  );
}
function ActivityIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    >
      <circle cx="15" cy="4" r="2" />
      <path d="m13 8-5 5 6 3-3 5M13 8l3 5h5M8 13H3" />
    </svg>
  );
}
