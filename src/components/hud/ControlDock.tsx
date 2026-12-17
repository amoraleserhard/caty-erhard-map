import React from 'react';
import { ArrowUpRight, Building2, Car, Compass, Globe2, Map, MapPin, Route, Moon, Mountain, Pause, Play, Sun, Sunset } from 'lucide-react';
import type { PropertyFilter } from '../scene/AmetriaListingsLayer3D';
import { HERO_TOWERS, getListingsForTower, Language, TimeOfDay, TowerId } from '../../data/listings';
import { t } from '../../data/i18n';
import { cityCredit, CityLayers } from '../../data/sanPedroZones';
import { CameraPresetKey } from '../../types/scene';

interface ControlDockProps {
  lang: Language;
  timeOfDay: TimeOfDay;
  activePreset: CameraPresetKey | null;
  selectedTower: TowerId | null;
  hoveredTower: TowerId | null;
  showTraffic: boolean;
  layers: CityLayers;
  propertyCount: number;
  showProperties: boolean;
  onToggleProperties: () => void;
  propertyFilter: PropertyFilter;
  onPropertyFilter: (filter: PropertyFilter) => void;
  onToggleLayer: (layer: keyof CityLayers) => void;
  tourActive: boolean;
  hasGoogleTilesKey?: boolean;
  useGoogleTiles?: boolean;
  onChangeTimeOfDay: (mode: TimeOfDay) => void;
  onSelectPreset: (preset: CameraPresetKey) => void;
  onSelectTower: (towerId: TowerId) => void;
  onHoverTower: (towerId: TowerId | null) => void;
  onToggleTraffic: () => void;
  onToggleTour: () => void;
  onToggleGoogleTiles?: () => void;
}

export const ControlDock: React.FC<ControlDockProps> = ({
  lang,
  timeOfDay,
  activePreset,
  selectedTower,
  hoveredTower,
  showTraffic,
  layers,
  onToggleLayer,
  propertyCount,
  showProperties,
  onToggleProperties,
  propertyFilter,
  onPropertyFilter,
  tourActive,
  hasGoogleTilesKey = false,
  useGoogleTiles = false,
  onChangeTimeOfDay,
  onSelectPreset,
  onSelectTower,
  onHoverTower,
  onToggleTraffic,
  onToggleTour,
  onToggleGoogleTiles,
}) => {
  const copy = t(lang);
  const timeModes = [
    { id: 'day', label: copy.timeDay, Icon: Sun },
    { id: 'golden', label: copy.timeGolden, Icon: Sunset },
    { id: 'evening', label: copy.timeEvening, Icon: Moon },
  ] as const;
  const avenueState = layers.avenues === 'zone' ? 'mixed' : layers.avenues === 'all';
  const cityLayers = [
    { id: 'zones', label: '15 Zonas', Icon: Map },
    { id: 'avenues', label: layers.avenues === 'zone' ? 'Avenidas · Zona' : 'Avenidas', Icon: Route },
    { id: 'landmarks', label: 'Hitos', Icon: MapPin },
  ] as const;
  const propertyFilters = [
    { id: 'all', label: 'Todas' },
    { id: 'sale', label: 'Venta' },
    { id: 'rent', label: 'Renta' },
  ] as const;
  const cameraModes = [
    { id: 'municipio', label: 'Todo San Pedro', Icon: Globe2 },
    { id: 'overview', label: copy.camOverview, Icon: Compass },
    { id: 'arboleda', label: copy.camArboleda, Icon: Building2 },
    { id: 'skylineLow', label: copy.camSkyline, Icon: Mountain },
  ] as const;
  const tourLabel = tourActive ? copy.tourStop : copy.tourStart;

  return (
    <>
      {!tourActive && !selectedTower && (
        <>
          <div role="group" aria-label="Capas del mapa" lang="es-MX"
            className="city-layers max-lg:[&>button]:px-1! max-lg:[&_svg]:hidden!">
            {cityLayers.map(({ id, label, Icon }) => (
              <button type="button" key={id} aria-pressed={id === 'avenues' ? avenueState : layers[id]} onClick={() => onToggleLayer(id)}
                title={id === 'avenues' && layers.avenues !== 'all' ? 'Mostrar las 38 avenidas' : label}>
                <Icon size={17} aria-hidden="true" />{label}
              </button>
            ))}
            {hasGoogleTilesKey && onToggleGoogleTiles && (
              <>
                <button type="button" aria-pressed={!useGoogleTiles} title="Ciudad 3D 2026"
                  onClick={() => useGoogleTiles && onToggleGoogleTiles()}>
                  <Building2 aria-hidden="true" />Ciudad 3D
                </button>
                <button type="button" aria-pressed={useGoogleTiles}
                  onClick={() => !useGoogleTiles && onToggleGoogleTiles()}>
                  <Globe2 aria-hidden="true" />Satélite 3D
                </button>
              </>
            )}
          </div>
          <div role="group" aria-label="Propiedades del mapa" lang="es-MX"
            className="city-layers translate-y-[56px] max-lg:[&>button]:px-1!">
            <button type="button" aria-pressed={showProperties} onClick={onToggleProperties}>
              Propiedades ({propertyCount})
            </button>
            {showProperties && propertyFilters.map(({ id, label }) => (
              <button type="button" key={id} aria-pressed={propertyFilter === id} onClick={() => onPropertyFilter(id)}>
                {label}
              </button>
            ))}
          </div>
        </>
      )}
      <footer className="map-footer">
        <div className="rail">
          <div className="rail-towers" role="group" aria-label={copy.towersLabel}>
            {Object.values(HERO_TOWERS).filter(({ id }) => !showProperties || propertyFilter === 'all' ||
              getListingsForTower(id).some(unit => unit.operation === propertyFilter)).map(({ id, name }) => (
              <button
                key={id}
                type="button"
                aria-pressed={selectedTower === id}
                aria-label={name}
                title={name}
                data-hovered={hoveredTower === id}
                onClick={() => onSelectTower(id)}
                onMouseEnter={() => onHoverTower(id)}
                onMouseLeave={() => onHoverTower(null)}
                onFocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) onHoverTower(id);
                }}
                onBlur={() => onHoverTower(null)}
              >
                <span className="full-name">{name}</span>
                <span className="short-name">{name.replace(/^Torre /, '')}</span>
                <ArrowUpRight className="tower-open" aria-hidden="true" />
              </button>
            ))}
          </div>
          <div className="rail-time" role="group" aria-label={copy.timeOfDayLabel}>
            {timeModes.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-label={label}
                title={label}
                aria-pressed={timeOfDay === id}
                onClick={() => onChangeTimeOfDay(id)}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <div className="rail-views" role="group" aria-label={copy.cameraLabel}>
            {cameraModes.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-label={label}
                title={label}
                aria-pressed={activePreset === id}
                onClick={() => onSelectPreset(id)}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
            <button
              type="button"
              aria-label={copy.trafficLabel}
              title={copy.trafficLabel}
              aria-pressed={showTraffic}
              onClick={onToggleTraffic}
            >
              <Car aria-hidden="true" />
            </button>
            <button
              type="button"
              className="rail-tour"
              aria-label={tourLabel}
              title={tourLabel}
              aria-pressed={tourActive}
              onClick={onToggleTour}
            >
              {tourActive ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
              <span>{tourLabel}</span>
            </button>
          </div>
        </div>
        {!selectedTower && !tourActive && <p lang="es-MX" className="city-credit">{cityCredit}</p>}
        <p className="discretion">{copy.discretionNote}</p>
      </footer>
    </>
  );
};
