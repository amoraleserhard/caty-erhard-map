import type { TimeOfDay } from '../../data/listings';

interface MapWatermarkProps {
  timeOfDay: TimeOfDay;
}

/**
 * Single centered editorial watermark for the 3D San Pedro map.
 * Non-interactive and layered above the 3D canvas but below interactive map
 * markers and HUD panels so the map stays effortless to read and navigate.
 */
export function MapWatermark({ timeOfDay }: MapWatermarkProps) {
  return (
    <div
      className="map-watermark"
      data-time={timeOfDay}
      data-testid="map-watermark"
      aria-hidden="true"
    >
      <div className="map-watermark-lockup">
        <span className="map-watermark-name">Caty Erhard</span>
        <span className="map-watermark-rule" />
      </div>
    </div>
  );
}
