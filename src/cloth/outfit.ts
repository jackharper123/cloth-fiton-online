import { slotFor } from '../model.ts';
import type { ModelState, Slot, Garment } from '../model.ts';
import type { GarmentPlacement, ImportedGarment } from './garmentImport.ts';
import { importSize, suggestAnchor } from './arrange.ts';

export type WornFile = { garment: ImportedGarment; placement: GarmentPlacement };
export type Imports = Partial<Record<Slot, WornFile>>;
export type Piece = { slot: Slot; style: Garment; file?: WornFile; color: string };

export function suggestSlot(garment: ImportedGarment): Slot {
  if (garment.projectSlot) return garment.projectSlot;
  const anchor = suggestAnchor(garment);
  if (anchor === 'waist') return 'lower';
  if (/shirt|blouse|hoodie|sweater|jacket/i.test(garment.name)) return 'upper';
  if (/dress|jumpsuit|gown|romper/i.test(garment.name)) return 'full';
  const h = importSize(garment, garment.placement)[1];
  if (anchor === 'bust' || h > 0.69 || (garment.nativePanels && h > 0.64)) return 'full';
  return 'upper';
}

export function changeSlot(files: Imports, slot: Slot, file?: WornFile): Imports {
  if (slot === 'full') return file ? { full: file } : {};
  const result = { ...files };
  delete result.full;
  if (file) result[slot] = file;
  else delete result[slot];
  return result;
}

export function outfitPieces(model: ModelState, files: Imports = {}): Piece[] {
  if (files.full || (!files.upper && !files.lower && slotFor(model.garment) === 'full'))
    return [{ slot: 'full', style: model.garment, file: files.full, color: model.color }];
  return [
    { slot: 'upper', style: model.upper, file: files.upper, color: model.color },
    { slot: 'lower', style: model.lower, file: files.lower, color: model.bottomColor },
  ];
}
