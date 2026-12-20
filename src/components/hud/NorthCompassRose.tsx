import React from 'react';
import { Language } from '../../data/listings';
import { t } from '../../data/i18n';

interface NorthCompassRoseProps {
  lang: Language;
  onAlignNorth: () => void;
}

/**
 * Always-visible rotating compass rose showing true North (toward Cerro de la Loma Larga)
 * relative to the current 3D camera heading. Driven directly via `--map-north-rot` CSS var
 * from CameraRig for smooth 60fps updates with zero React re-renders.
 */
export const NorthCompassRose: React.FC<NorthCompassRoseProps> = ({ lang, onAlignNorth }) => {
  const copy = t(lang);
  const title =
    lang === 'es'
      ? 'Norte (Cerro de la Loma Larga) · Clic para orientar el norte arriba'
      : 'North (Cerro de la Loma Larga) · Click to orient north up';

  return (
    <button
      type="button"
      className="north-compass-rose"
      aria-label={title}
      title={title}
      onClick={onAlignNorth}
    >
      <span className="north-rose-dial" aria-hidden="true">
        <span className="north-rose-ring" />
        <span className="north-rose-needle">
          <span className="north-rose-tip-n" />
          <span className="north-rose-tip-s" />
        </span>
        <span className="north-rose-cardinal north-rose-n">
          <span>{copy.compassNorthShort}</span>
        </span>
        <span className="north-rose-cardinal north-rose-s">
          <span>{copy.compassSouthShort}</span>
        </span>
        <span className="north-rose-cardinal north-rose-e">
          <span>{copy.compassEastShort}</span>
        </span>
        <span className="north-rose-cardinal north-rose-w">
          <span>{copy.compassWestShort}</span>
        </span>
      </span>
      <span className="north-rose-caption">
        <strong>{copy.compassNorthShort}</strong> · {copy.compassNorthName}
      </span>
    </button>
  );
};
