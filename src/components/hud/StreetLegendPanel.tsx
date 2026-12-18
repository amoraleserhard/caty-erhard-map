import { useMemo, useState } from 'react';
import { ChevronRight, Route, Search, X } from 'lucide-react';
import type { Language } from '../../data/listings';
import {
  Avenue,
  MAIN_AVENUE_NUMBERS,
  streets,
} from '../../data/sanPedroZones';
import { mapCredit } from './ZoneExplorerPanel';

interface StreetLegendPanelProps {
  lang: Language;
  open: boolean;
  onToggle: () => void;
  selectedStreetNumber?: number;
  onSelectStreet: (avenue: Avenue | null) => void;
}

function normalizeSearch(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const ORDERED_STREETS = [...streets].sort((a, b) => a.number - b.number);

export function StreetLegendPanel({
  lang,
  open,
  onToggle,
  selectedStreetNumber,
  onSelectStreet,
}: StreetLegendPanelProps) {
  const es = lang === 'es';
  const [query, setQuery] = useState('');
  const [onlyMain, setOnlyMain] = useState(false);

  const filteredStreets = useMemo(() => {
    const q = normalizeSearch(query);
    return ORDERED_STREETS.filter((street) => {
      if (onlyMain && !MAIN_AVENUE_NUMBERS.has(street.number)) return false;
      if (!q) return true;
      return (
        String(street.number) === q ||
        String(street.number).startsWith(q) ||
        normalizeSearch(street.name).includes(q)
      );
    });
  }, [query, onlyMain]);

  const toggleTitle = es
    ? `Calles (${ORDERED_STREETS.length})`
    : `Streets (${ORDERED_STREETS.length})`;

  const selectedStreet = useMemo(
    () => ORDERED_STREETS.find((s) => s.number === selectedStreetNumber) ?? null,
    [selectedStreetNumber]
  );

  return (
    <aside
      className="street-legend-panel"
      aria-label={es ? 'Leyenda de 38 calles de San Pedro' : 'Legend of 38 San Pedro streets'}
      data-open={open}
    >
      <button
        type="button"
        className="street-legend-toggle"
        id="street-legend-toggle"
        aria-expanded={open}
        aria-controls="street-legend-content"
        onClick={onToggle}
        title={toggleTitle}
        aria-label={toggleTitle}
      >
        <Route size={19} aria-hidden="true" />
        <span className="street-toggle-full">{toggleTitle}</span>
        <span className="street-toggle-short">
          {es ? 'Calles' : 'Streets'}
        </span>
        {open ? <X size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
      </button>

      <div id="street-legend-content" className="street-legend-content" hidden={!open}>
        <header className="street-legend-header">
          <div className="street-legend-heading">
            <h2>{es ? `Leyenda de calles (${ORDERED_STREETS.length})` : `Street legend (${ORDERED_STREETS.length})`}</h2>
            <p>
              {es
                ? 'Las 15 avenidas principales siempre aparecen en el mapa. Acércate o selecciona cualquier calle para ubicarla.'
                : 'The 15 main avenues stay visible on the map. Zoom in or select any street to locate it.'}
            </p>
          </div>

          <div className="street-legend-filters" role="group" aria-label={es ? 'Filtrar calles' : 'Filter streets'}>
            <button
              type="button"
              aria-pressed={!onlyMain}
              onClick={() => setOnlyMain(false)}
            >
              {es ? `Todas (${ORDERED_STREETS.length})` : `All (${ORDERED_STREETS.length})`}
            </button>
            <button
              type="button"
              aria-pressed={onlyMain}
              onClick={() => setOnlyMain(true)}
            >
              {es ? `Principales (${MAIN_AVENUE_NUMBERS.size})` : `Main (${MAIN_AVENUE_NUMBERS.size})`}
            </button>
          </div>

          <label className="street-legend-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={es ? 'Buscar por número o nombre…' : 'Search by number or name…'}
              aria-label={es ? 'Buscar calle por número o nombre' : 'Search street by number or name'}
            />
            {query && (
              <button
                type="button"
                className="street-search-clear"
                onClick={() => setQuery('')}
                aria-label={es ? 'Limpiar búsqueda' : 'Clear search'}
              >
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </label>

          {selectedStreet && (
            <div className="street-legend-active">
              <span>
                <strong>#{selectedStreet.number}</strong> {selectedStreet.name}
              </span>
              <button
                type="button"
                onClick={() => onSelectStreet(null)}
                aria-label={es ? 'Quitar selección de calle' : 'Clear selected street'}
              >
                {es ? 'Quitar' : 'Clear'}
              </button>
            </div>
          )}
        </header>

        <ol className="street-legend-list" data-testid="street-legend-list">
          {filteredStreets.map((street) => {
            const isMain = MAIN_AVENUE_NUMBERS.has(street.number);
            const isSelected = selectedStreetNumber === street.number;
            return (
              <li key={street.number} data-street-number={street.number} data-main={isMain}>
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelectStreet(isSelected ? null : street)}
                >
                  <b className={isMain ? 'is-main' : undefined}>{street.number}</b>
                  <span className="street-legend-name">
                    <span>{street.name}</span>
                    {isMain && (
                      <small className="street-main-tag">
                        {es ? 'Principal' : 'Main'}
                      </small>
                    )}
                  </span>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </li>
            );
          })}
          {filteredStreets.length === 0 && (
            <li className="street-legend-empty">
              {es ? 'No encontramos una calle con ese nombre o número.' : 'No street matches that name or number.'}
            </li>
          )}
        </ol>

        <footer>{mapCredit(lang)}</footer>
      </div>
    </aside>
  );
}
