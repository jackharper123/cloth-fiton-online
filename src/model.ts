export const modelStorageKey = 'cloth-fiton-online-model-v1';
export const measurementFields = [
  { key: 'height', label: 'Height', min: 140, max: 210, default: 170 },
  { key: 'chest', label: 'Chest', min: 70, max: 135, default: 88 },
  { key: 'waist', label: 'Waist', min: 55, max: 125, default: 68 },
  { key: 'hips', label: 'Hips', min: 75, max: 145, default: 96 },
  { key: 'neck', label: 'Neck', min: 28, max: 50, default: 34 },
  { key: 'sleeve', label: 'Sleeve', min: 50, max: 90, default: 72 },
  { key: 'thigh', label: 'Thigh girth', min: 35, max: 85, default: 54 },
  { key: 'arm', label: 'Arm girth', min: 20, max: 50, default: 27 },
] as const;
export type MeasurementKey = (typeof measurementFields)[number]['key'];
export type Measurements = Record<MeasurementKey, number>;
export type Garment =
  | 'sweater'
  | 'slacks'
  | 'dress'
  | 'tee'
  | 'camisole'
  | 'trousers'
  | 'shirt'
  | 'mensjeans'
  | 'skirt'
  | 'shorts';
export const tops = ['sweater', 'tee', 'shirt'] as const;
export const bottoms = ['slacks', 'trousers', 'mensjeans', 'skirt', 'shorts'] as const;
export const dresses = ['dress', 'camisole'] as const;
export type Top = (typeof tops)[number];
export type Bottom = (typeof bottoms)[number];
export type Slot = 'upper' | 'lower' | 'full';
export function slotFor(id: Garment): Slot {
  return (tops as readonly string[]).includes(id)
    ? 'upper'
    : (bottoms as readonly string[]).includes(id)
      ? 'lower'
      : 'full';
}
export function wear(model: ModelState, id: Garment): ModelState {
  const slot = slotFor(id);
  if (slot === 'full') return { ...model, garment: id, color: '#ffffff' };
  if (slot === 'lower')
    return {
      ...model,
      garment: model.upper,
      lower: id as Bottom,
      bottomColor: '#ffffff',
      color: slotFor(model.garment) === 'full' ? '#ffffff' : model.color,
    };
  return { ...model, garment: id, upper: id as Top, color: '#ffffff' };
}

export type Pose = 'stand' | 'idle' | 'walk' | 'run' | 'turn' | 'flex';
export type ModelState = {
  measurements: Measurements;
  bodyType: 'female' | 'male';
  skin: string;
  color: string;
  garment: Garment;
  upper: Top;
  lower: Bottom;
  bottomColor: string;
  size: 'XS' | 'S' | 'M' | 'L' | 'XL';
  name: string;
};
export const defaults: ModelState = {
  measurements: Object.fromEntries(
    measurementFields.map((f) => [f.key, f.default]),
  ) as Measurements,
  bodyType: 'female',
  skin: '#bd8f76',
  color: '#ffffff',
  garment: 'sweater',
  upper: 'sweater',
  lower: 'slacks',
  bottomColor: '#ffffff',
  size: 'M',
  name: 'My model',
};
export const skinTones = ['#f0cfb5', '#d9ac8d', '#bd8f76', '#986c50', '#704a35', '#462d23'];
export const garmentColors = [
  '#ffffff',
  '#285bdf',
  '#e7dfd3',
  '#21252e',
  '#9f394a',
  '#518576',
  '#b395c8',
  '#779aba',
  '#709fb7',
  '#bc9b51',
];
export const garments: { id: Garment; name: string; detail: string }[] = [
  { id: 'shirt', name: 'Oxford shirt', detail: 'Men · Striped cotton' },
  { id: 'mensjeans', name: 'Relaxed jeans', detail: 'Men · Denim' },
  { id: 'skirt', name: 'Pencil skirt', detail: 'Women · Cotton' },
  { id: 'shorts', name: 'Denim shorts', detail: 'Women · Denim' },
  { id: 'sweater', name: 'Fisherman knit', detail: 'Long sleeve · Knit' },
  { id: 'slacks', name: 'Wool trousers', detail: 'Straight leg · Wool' },
  { id: 'dress', name: 'Halter dress', detail: 'Cotton · Halter neckline' },
  { id: 'tee', name: 'Crew T-shirt', detail: 'Jersey knit · Short sleeves' },
  { id: 'camisole', name: 'Cami dress', detail: 'Cotton · Flared skirt' },
  { id: 'trousers', name: 'Blue jeans', detail: 'Denim · Straight leg' },
];
export function restoreModel(raw: string | null): ModelState {
  const result = structuredClone(defaults);
  if (!raw) return result;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return result;
    for (const field of measurementFields) {
      const v = data.measurements?.[field.key];
      if (typeof v === 'number' && Number.isFinite(v))
        result.measurements[field.key] = Math.min(field.max, Math.max(field.min, v));
    }
    if (data.bodyType === 'male' || data.bodyType === 'female') result.bodyType = data.bodyType;
    if (skinTones.includes(data.skin)) result.skin = data.skin;
    if (garmentColors.includes(data.color)) result.color = data.color;
    if (tops.includes(data.upper)) result.upper = data.upper;
    if (bottoms.includes(data.lower)) result.lower = data.lower;
    if (garmentColors.includes(data.bottomColor)) result.bottomColor = data.bottomColor;
    if (tops.includes(data.garment)) result.upper = data.garment;
    if (bottoms.includes(data.garment)) {
      result.lower = data.garment;
      result.bottomColor = result.color;
      result.color = '#ffffff';
    }
    result.garment =
      data.garment === 'tank'
        ? 'camisole'
        : dresses.includes(data.garment)
          ? data.garment
          : result.upper;
    if (['XS', 'S', 'M', 'L', 'XL'].includes(data.size)) result.size = data.size;
    if (typeof data.name === 'string') result.name = data.name.slice(0, 40);
  } catch {
    /* An old or corrupt saved model falls back to valid defaults. */
  }
  return result;
}
export const sizeChart = {
  XS: { chest: 80, waist: 60, hips: 86 },
  S: { chest: 86, waist: 66, hips: 92 },
  M: { chest: 92, waist: 72, hips: 98 },
  L: { chest: 100, waist: 80, hips: 106 },
  XL: { chest: 110, waist: 90, hips: 116 },
};
export function fitFor(state: ModelState) {
  const chart = sizeChart[state.size];
  const relevant: ('chest' | 'waist' | 'hips')[] = [
    'skirt',
    'shorts',
    'trousers',
    'mensjeans',
    'slacks',
  ].includes(state.garment)
    ? ['waist', 'hips']
    : ['chest', 'waist', 'hips'];
  const ease = Math.min(...relevant.map((key) => chart[key] - state.measurements[key]));
  return {
    ease,
    relevant,
    inRange: relevant.every((k) => sizeChart.XL[k] >= state.measurements[k] + 2),
    label:
      ease < 0 ? 'Below body measurements' : ease > 12 ? 'Roomy on chart' : 'Within size chart',
    tone: ease < 0 ? 'tight' : ease > 12 ? 'loose' : 'good',
    recommended:
      (Object.keys(sizeChart) as ModelState['size'][]).find((size) =>
        relevant.every((k) => sizeChart[size][k] >= state.measurements[k] + 2),
      ) || 'XL',
  };
}

export const fabricFor = (garment: Garment) =>
  garment === 'slacks'
    ? 'wool'
    : garment === 'sweater' || garment === 'tee'
      ? 'knit'
      : ['trousers', 'mensjeans', 'shorts'].includes(garment)
        ? 'denim'
        : 'cotton';
