import { garments, tops, bottoms, dresses, type Garment, type ModelState } from './model';
import type { Piece } from './cloth/outfit';
type Props = { model: ModelState; pieces: Piece[]; choose: (id: Garment) => void };
export default function OutfitPicker({ model, pieces, choose }: Props) {
  const pair = pieces.length === 2;
  return (
    <section className="outfit-picker" aria-label="Your outfit">
      <div className="outfit-modes">
        <button
          aria-pressed={pair}
          onClick={() => {
            if (!pair) choose(model.upper);
          }}
        >
          Top + bottom
        </button>
        <button
          aria-pressed={!pair}
          onClick={() => {
            if (pair) choose('dress');
          }}
        >
          One piece
        </button>
      </div>
      {pieces.map(({ style, slot, file }) => (
        <label key={slot}>
          {slot === 'full' ? 'Dress' : slot === 'upper' ? 'Top' : 'Bottom'}
          <select value={file ? 'file' : style} onChange={(e) => choose(e.target.value as Garment)}>
            {file && <option value="file">{file.garment.name}</option>}
            {(slot === 'upper' ? tops : slot === 'lower' ? bottoms : dresses).map((id) => (
              <option key={id} value={id}>
                {garments.find((item) => item.id === id)?.name}
              </option>
            ))}
          </select>
        </label>
      ))}
      <p>
        {pair ? 'Change either piece and keep the other.' : 'A one-piece outfit covers both areas.'}
      </p>
    </section>
  );
}
