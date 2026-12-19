import { useEffect, useRef } from 'react';
import {
  Building2, Compass, Globe2, Layers, List, Minus, Moon, Mountain, Pause, Play, PlayCircle, Plus, RotateCcw, RotateCw, Sun, Sunset,
} from 'lucide-react';
import { Language, TimeOfDay } from '../../data/listings';
import { t } from '../../data/i18n';
import { CameraPresetKey } from '../../types/scene';
import { mapCredit } from './ZoneExplorerPanel';
import { CityLayers, streets, zones } from '../../data/sanPedroZones';
import { PRIMARY_AVENUE_NUMBERS } from '../../data/sanPedroCrossings';

export type MapPanel = 'zones' | 'streets' | 'layers' | 'properties' | null;

interface ControlDockProps {
  lang: Language;
  timeOfDay: TimeOfDay;
  activePreset?: CameraPresetKey | 'north' | null;
  showTraffic: boolean;
  layers: CityLayers;
  propertyCount: number;
  panel: MapPanel;
  onPanel: (panel: MapPanel) => void;
  showProperties: boolean;
  onToggleProperties: () => void;
  onToggleLayer: (layer: keyof CityLayers) => void;
  tourActive: boolean;
  hasGoogleTilesKey: boolean;
  useGoogleTiles: boolean;
  onChangeTimeOfDay: (mode: TimeOfDay) => void;
  onSelectPreset: (preset: CameraPresetKey | 'north') => void;
  onReset: (northUp: boolean) => void;
  onToggleTraffic: () => void;
  onToggleTour: () => void;
  onStartReveal?: () => void;
  onToggleGoogleTiles: () => void;
}

const nudges = [
  ['zoomIn', 'Acercar', 'Zoom in', Plus],
  ['zoomOut', 'Alejar', 'Zoom out', Minus],
  ['rotateLeft', 'Girar izquierda', 'Rotate left', RotateCcw],
  ['rotateRight', 'Girar derecha', 'Rotate right', RotateCw],
] as const;

export function ControlDock({
  lang, timeOfDay, activePreset, showTraffic, layers, onToggleLayer, propertyCount, panel, onPanel,
  showProperties, onToggleProperties, tourActive, hasGoogleTilesKey, useGoogleTiles,
  onChangeTimeOfDay, onSelectPreset, onReset, onToggleTraffic, onToggleTour, onStartReveal, onToggleGoogleTiles,
}: ControlDockProps) {
  const copy = t(lang);
  const es = lang === 'es';
  const timeModes = [
    ['day', copy.timeDay, Sun],
    ['golden', copy.timeGolden, Sunset],
    ['evening', copy.timeEvening, Moon],
  ] as const;
  const viewPresets = [
    ['municipio', copy.camAllLabel, copy.camOverview, Globe2],
    ['sierraMadre', copy.camSierraMadreLabel, copy.camSierraMadreTitle, Mountain],
    ['monterrey', copy.camMonterreyLabel, copy.camMonterreyTitle, Building2],
  ] as const;
  const layerLabel = es ? 'Capas' : 'Layers';
  const layerOpen = panel === 'layers';
  const sidebarOpen = panel === 'properties';
  const layerMenu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!layerOpen) return;
    const dismiss = (event: Event) => {
      if (!layerMenu.current?.contains(event.target as Node)) onPanel(null);
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss);
    };
  }, [layerOpen, onPanel]);

  const switches = [
    [`${es ? 'Zonas' : 'Zones'} (${zones.length})`,
      es ? 'Mostrar divisiones de San Pedro' : 'Show zone boundaries in San Pedro',
      layers.zones, () => onToggleLayer('zones')],
    [es ? 'Glorietas y cruces clave' : 'Key roundabouts & crossings',
      es ? 'Rotonda de las Calzadas y cruces de referencia' : 'Rotonda de las Calzadas and key intersections',
      layers.crossings, () => onToggleLayer('crossings')],
    [es ? `Todas las calles (${streets.length})` : `All streets (${streets.length})`,
      es
        ? `Por defecto se ven las ${PRIMARY_AVENUE_NUMBERS.size} avenidas principales; el resto aparece al acercar o aquí`
        : `Default shows ${PRIMARY_AVENUE_NUMBERS.size} major avenues; others appear on zoom or here`,
      layers.avenues === 'all', () => onToggleLayer('avenues')],
    [es ? 'Colegios y lugares' : 'Schools and places',
      es ? 'Colegios, parques, plazas y hospitales' : 'Schools, parks, shopping centers and hospitals',
      layers.landmarks, () => onToggleLayer('landmarks')],
    [es ? 'Propiedades en el mapa' : 'Properties on the map',
      es ? 'Mostrar marcadores de casas y depas' : 'Show markers for houses and apartments',
      showProperties, onToggleProperties],
    [es ? 'Tráfico y movimiento' : 'City activity',
      es ? 'Autos, peatones y vida en la ciudad' : 'Cars, pedestrians and city life',
      showTraffic, onToggleTraffic],
  ] as const;
  const tourLabel = tourActive ? copy.tourStop : copy.tourStart;
  const centerLabel = es ? 'Centrar' : 'Center';

  return (
    <>
      {!tourActive && (
        <div className="map-tools">
          <div ref={layerMenu}>
            <button type="button" id="layer-toggle" aria-expanded={layerOpen}
              aria-controls={layerOpen ? 'layer-menu' : undefined} onClick={() => onPanel(layerOpen ? null : 'layers')}>
              <Layers aria-hidden="true" />{layerLabel}
            </button>
            {layerOpen && (
              <section id="layer-menu" aria-label={layerLabel}>
                {switches.map(([label, hint, checked, toggle], index) => (
                  <button type="button" role="switch" key={label} aria-checked={checked} aria-label={label}
                    aria-describedby={`layer-hint-${index}`} onClick={toggle}>
                    <span>{label}<small id={`layer-hint-${index}`}>{hint}</small></span>
                    <span className="layer-switch" aria-hidden="true" />
                  </button>
                ))}
                {hasGoogleTilesKey && (
                  <fieldset>
                    <legend>{es ? 'Estilo del mapa' : 'Map style'}</legend>
                    <div className="map-segment">
                      <button type="button" aria-pressed={!useGoogleTiles} onClick={() => useGoogleTiles && onToggleGoogleTiles()}>
                        {es ? 'Mapa 3D' : '3D map'}
                      </button>
                      <button type="button" aria-pressed={useGoogleTiles} onClick={() => !useGoogleTiles && onToggleGoogleTiles()}>
                        {copy.googleTilesLabel}
                      </button>
                    </div>
                  </fieldset>
                )}
              </section>
            )}
          </div>
          <button type="button" id="property-toggle" aria-expanded={sidebarOpen}
            aria-controls={sidebarOpen ? 'property-sidebar' : undefined}
            onClick={() => onPanel(sidebarOpen ? null : 'properties')}>
            <List aria-hidden="true" />{es ? 'Propiedades' : 'Properties'} ({propertyCount})
          </button>
        </div>
      )}

      <footer className="map-footer">
        {!sidebarOpen && (
          <div className="camera-right-rail">
            {!tourActive && (
              <div className="mountain-compass" role="group" aria-label={copy.compassAria}>
                <button
                  type="button"
                  className="compass-dir compass-n"
                  aria-label={copy.camLomaLargaTitle}
                  title={copy.camLomaLargaTitle}
                  aria-pressed={activePreset === 'lomaLarga' || activePreset === 'north'}
                  data-preset="lomaLarga"
                  onClick={() => onSelectPreset('lomaLarga')}
                >
                  <strong>{copy.compassNorthShort}</strong>
                  <small>{copy.compassNorthName}</small>
                </button>
                <button
                  type="button"
                  className="compass-dir compass-s"
                  aria-label={copy.camSierraMadreTitle}
                  title={copy.camSierraMadreTitle}
                  aria-pressed={activePreset === 'sierraMadre'}
                  onClick={() => onSelectPreset('sierraMadre')}
                >
                  <strong>{copy.compassSouthShort}</strong>
                  <small>{copy.compassSouthName}</small>
                </button>
                <button
                  type="button"
                  className="compass-dir compass-e"
                  aria-label={copy.camMonterreyTitle}
                  title={copy.camMonterreyTitle}
                  aria-pressed={activePreset === 'monterrey'}
                  onClick={() => onSelectPreset('monterrey')}
                >
                  <strong>{copy.compassEastShort}</strong>
                  <small>{copy.compassEastName}</small>
                </button>
                <button
                  type="button"
                  className="compass-dir compass-w"
                  aria-label={copy.camHuastecaTitle}
                  title={copy.camHuastecaTitle}
                  aria-pressed={activePreset === 'huasteca'}
                  data-preset="huasteca"
                  onClick={() => onSelectPreset('huasteca')}
                >
                  <strong>{copy.compassWestShort}</strong>
                  <small>{copy.compassWestName}</small>
                </button>
              </div>
            )}
            <div className="camera-nudges" role="group" aria-label={es ? 'Mover el mapa' : 'Move map'}>
              {nudges.map(([action, spanish, english, Icon]) => {
                const label = es ? spanish : english;
                return (
                  <button key={action} type="button" aria-label={label} title={label}
                    onClick={() => window.dispatchEvent(new CustomEvent('sanpedro:camera-nudge', { detail: { action } }))}>
                    <Icon aria-hidden="true" />
                  </button>
                );
              })}
              <button type="button" onClick={() => onReset(true)} title={es ? 'Centrar con el norte arriba (Loma Larga)' : 'Center with north up (Loma Larga)'}>
                <Compass aria-hidden="true" />{centerLabel}
              </button>
            </div>
          </div>
        )}
        {!tourActive && (
          <div className="map-view-presets" role="group" aria-label={copy.camViewsAria}>
            {viewPresets.map(([id, label, title, Icon]) => (
              <button
                key={id}
                type="button"
                aria-label={title}
                title={title}
                aria-pressed={activePreset === id}
                data-preset={id}
                onClick={() => onSelectPreset(id)}
              >
                <Icon aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="map-controls">
          <div className="map-segment" role="group" aria-label={copy.timeOfDayLabel}>
            {timeModes.map(([id, label, Icon]) => (
              <button key={id} type="button" aria-pressed={timeOfDay === id} onClick={() => onChangeTimeOfDay(id)}>
                <Icon aria-hidden="true" />{label}
              </button>
            ))}
          </div>
          <button type="button" aria-label={tourLabel} title={tourLabel} aria-pressed={tourActive} onClick={onToggleTour}>
            {tourActive ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
            {tourActive ? tourLabel : es ? 'Recorrido' : 'Tour'}
          </button>
          {onStartReveal && !tourActive && (
            <button type="button" onClick={onStartReveal} title={es ? 'Presentación paso a paso por zona (como tu deck)' : 'Step-by-step zone reveal'}>
              <PlayCircle aria-hidden="true" />{es ? 'Revelar zona' : 'Zone reveal'}
            </button>
          )}
        </div>
        {!tourActive && (
          <p className="camera-hint">
            <span>{copy.clickHint}</span>
            <span>{copy.touchHint}</span>
          </p>
        )}
        <p className="city-credit">{mapCredit(lang)}</p>
        <p className="discretion">{copy.discretionNote}</p>
      </footer>
    </>
  );
}
