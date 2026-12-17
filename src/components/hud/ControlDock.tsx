import React from 'react';
import {
  Building2, Car, Compass, Globe2, List, Map, MapPin, MapPinned, Minus, Moon, Mountain,
  Pause, Play, Plus, RotateCcw, RotateCw, Route, Sun, Sunset,
} from 'lucide-react';
import { Language, TimeOfDay, TowerId } from '../../data/listings';
import { t } from '../../data/i18n';
import { cityCredit, CityLayers } from '../../data/sanPedroZones';
import { CameraPresetKey } from '../../types/scene';

interface ControlDockProps {
  lang: Language;
  timeOfDay: TimeOfDay;
  activePreset: CameraPresetKey | null;
  selectedTower: TowerId | null;
  showTraffic: boolean;
  layers: CityLayers;
  propertyCount: number;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  showProperties: boolean;
  onToggleProperties: () => void;
  onToggleLayer: (layer: keyof CityLayers) => void;
  tourActive: boolean;
  hasGoogleTilesKey?: boolean;
  useGoogleTiles?: boolean;
  onChangeTimeOfDay: (mode: TimeOfDay) => void;
  onSelectPreset: (preset: CameraPresetKey) => void;
  onToggleTraffic: () => void;
  onToggleTour: () => void;
  onToggleGoogleTiles?: () => void;
}

export const ControlDock: React.FC<ControlDockProps> = ({
  lang, timeOfDay, activePreset, selectedTower, showTraffic, layers, onToggleLayer,
  propertyCount, sidebarOpen, onToggleSidebar, showProperties, onToggleProperties,
  tourActive, hasGoogleTilesKey = false, useGoogleTiles = false,
  onChangeTimeOfDay, onSelectPreset, onToggleTraffic, onToggleTour, onToggleGoogleTiles,
}) => {
  const copy = t(lang);
  const es = lang === 'es';
  const timeModes = [
    { id: 'day', label: copy.timeDay, Icon: Sun },
    { id: 'golden', label: copy.timeGolden, Icon: Sunset },
    { id: 'evening', label: copy.timeEvening, Icon: Moon },
  ] as const;
  const avenueState = layers.avenues === 'zone' ? 'mixed' : layers.avenues === 'all';
  const cityLayers = [
    { id: 'zones', label: es ? '15 Zonas' : '15 zones', Icon: Map },
    { id: 'avenues', label: es ? 'Avenidas' : 'Avenues', Icon: Route },
    { id: 'landmarks', label: es ? 'Hitos' : 'Landmarks', Icon: MapPin },
  ] as const;
  const cameraModes = [
    { id: 'municipio', label: es ? 'Todo San Pedro' : 'All San Pedro', Icon: Globe2 },
    { id: 'overview', label: copy.camOverview, Icon: Compass },
    { id: 'skylineLow', label: copy.camSkyline, Icon: Mountain },
  ] as const;
  const nudges = [
    { action: 'zoomIn', label: es ? 'Acercar' : 'Zoom in', Icon: Plus },
    { action: 'zoomOut', label: es ? 'Alejar' : 'Zoom out', Icon: Minus },
    { action: 'rotateLeft', label: es ? 'Girar a la izquierda' : 'Rotate left', Icon: RotateCcw },
    { action: 'rotateRight', label: es ? 'Girar a la derecha' : 'Rotate right', Icon: RotateCw },
    { action: 'resetNorth', label: es ? 'Norte · Reiniciar vista' : 'Reset view to north', Icon: null },
  ] as const;
  const tourLabel = tourActive ? copy.tourStop : copy.tourStart;
  const trafficLabel = es ? 'Tráfico' : copy.trafficLabel;
  const pinsLabel = es ? 'Marcadores de propiedades' : 'Property pins';

  return (
    <>
      {!tourActive && !selectedTower && (
        <div role="group" aria-label={es ? 'Capas del mapa' : 'Map layers'} className="city-layers map-tools">
          {cityLayers.map(({ id, label, Icon }) => (
            <button type="button" key={id} aria-pressed={id === 'avenues' ? avenueState : layers[id]}
              aria-label={label} onClick={() => onToggleLayer(id)}
              title={id === 'avenues' && layers.avenues !== 'all' ? (es ? 'Mostrar las 38 avenidas' : 'Show all 38 avenues') : label}>
              <Icon aria-hidden="true" /><span>{label}</span>
            </button>
          ))}
          {hasGoogleTilesKey && onToggleGoogleTiles && (
            <>
              <button type="button" aria-pressed={!useGoogleTiles} aria-label={es ? 'Ciudad 3D' : '3D city'} title={es ? 'Ciudad 3D' : '3D city'}
                onClick={() => useGoogleTiles && onToggleGoogleTiles()}>
                <Building2 aria-hidden="true" /><span>{es ? 'Ciudad 3D' : '3D city'}</span>
              </button>
              <button type="button" aria-pressed={useGoogleTiles} aria-label={es ? 'Satélite 3D' : '3D satellite'} title={es ? 'Satélite 3D' : '3D satellite'}
                onClick={() => !useGoogleTiles && onToggleGoogleTiles()}>
                <Globe2 aria-hidden="true" /><span>{es ? 'Satélite 3D' : '3D satellite'}</span>
              </button>
            </>
          )}
          <button type="button" aria-label={pinsLabel} title={pinsLabel} aria-pressed={showProperties} onClick={onToggleProperties}>
            <MapPinned aria-hidden="true" /><span>{es ? 'Pines' : 'Pins'}</span>
          </button>
          <button type="button" id="property-toggle" aria-expanded={sidebarOpen} aria-controls={sidebarOpen ? 'property-sidebar' : undefined} onClick={onToggleSidebar}>
            <List aria-hidden="true" />{es ? 'Propiedades' : 'Properties'} ({propertyCount})
          </button>
        </div>
      )}
      <footer className="map-footer">
        <div className="rail map-controls">
          <div className="rail-time" role="group" aria-label={copy.timeOfDayLabel}>
            {timeModes.map(({ id, label, Icon }) => (
              <button key={id} type="button" aria-label={label} title={label}
                aria-pressed={timeOfDay === id} onClick={() => onChangeTimeOfDay(id)}>
                <Icon aria-hidden="true" /><span>{label}</span>
              </button>
            ))}
          </div>
          <div className="rail-views" role="group" aria-label={copy.cameraLabel}>
            {cameraModes.map(({ id, label, Icon }) => (
              <button key={id} type="button" aria-label={label} title={label}
                aria-pressed={activePreset === id} onClick={() => onSelectPreset(id)}>
                <Icon aria-hidden="true" /><span>{label}</span>
              </button>
            ))}
          </div>
          <div className="camera-nudges" role="group" aria-label={es ? 'Mover cámara' : 'Move camera'}>
            {nudges.map(({ action, label, Icon }) => (
              <button key={action} type="button" aria-label={label} title={label}
                onClick={() => window.dispatchEvent(new CustomEvent('sanpedro:camera-nudge', { detail: { action } }))}>
                {Icon ? <Icon aria-hidden="true" /> : 'N'}
              </button>
            ))}
          </div>
          <div className="rail-city">
            <button type="button" aria-label={trafficLabel} title={trafficLabel} aria-pressed={showTraffic} onClick={onToggleTraffic}>
              <Car aria-hidden="true" /><span>{trafficLabel}</span>
            </button>
            <button type="button" className="rail-tour" aria-label={tourLabel} title={tourLabel}
              aria-pressed={tourActive} onClick={onToggleTour}>
              {tourActive ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}<span>{tourLabel}</span>
            </button>
          </div>
        </div>
        {!selectedTower && !tourActive && (
          <>
            <p className="camera-hint">{es
              ? 'Arrastra para mover · Clic derecho para girar · WASD / flechas + E/Q para volar · Rueda para acercar'
              : 'Drag to pan · Right-drag to rotate · WASD / arrows + E/Q to fly · Scroll to zoom'}</p>
            <p lang="es-MX" className="city-credit">{cityCredit}</p>
          </>
        )}
        <p className="discretion">{copy.discretionNote}</p>
      </footer>
    </>
  );
};
