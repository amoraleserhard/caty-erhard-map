import React from 'react';

interface MapWatermarkProps {
  visible: boolean;
}

/**
 * Editorial, brand-compliant repeating watermark overlay for the 3D San Pedro map.
 * Uses Caty Erhard's palette (Azul Tinta #1F2A44, Hueso #F7F3EC, Champaña #A88B5C)
 * and Montserrat SemiBold uppercase typography.
 * Non-interactive (`pointer-events: none`) so all 3D map gestures and markers stay clickable.
 */
export const MapWatermark: React.FC<MapWatermarkProps> = ({ visible }) => {
  if (!visible) return null;

  return (
    <div className="map-watermark" aria-hidden="true" data-watermark="caty-erhard">
      {/* Layer 1: Tiled diagonal CE monogram + CATY ERHARD pattern across the entire map */}
      <svg className="map-watermark-pattern" width="100%" height="100%" preserveAspectRatio="none">
        <defs>
          <pattern
            id="ce-map-watermark-tile"
            width="640"
            height="270"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(-21)"
          >
            {/* Row A: CE monogram + CATY ERHARD */}
            <g transform="translate(24 68)">
              <circle
                cx="24"
                cy="0"
                r="22"
                fill="rgba(31, 42, 68, 0.24)"
                stroke="#A88B5C"
                strokeWidth="1.6"
              />
              <circle
                cx="24"
                cy="0"
                r="18.5"
                fill="none"
                stroke="#F7F3EC"
                strokeOpacity="0.45"
                strokeWidth="0.7"
              />
              <text
                x="24"
                y="6"
                textAnchor="middle"
                fill="#F7F3EC"
                fontFamily="Montserrat, sans-serif"
                fontSize="16"
                fontWeight="600"
                letterSpacing="-0.04em"
              >
                CE
              </text>
              <text
                x="58"
                y="6"
                fill="#F7F3EC"
                stroke="#1F2A44"
                strokeOpacity="0.65"
                strokeWidth="2.4"
                paintOrder="stroke"
                fontFamily="Montserrat, sans-serif"
                fontSize="18"
                fontWeight="600"
                letterSpacing="0.22em"
              >
                CATY ERHARD
              </text>
            </g>

            {/* Row B (staggered brick offset, fits completely inside 640px tile width) */}
            <g transform="translate(332 204)">
              <circle
                cx="24"
                cy="0"
                r="22"
                fill="rgba(31, 42, 68, 0.24)"
                stroke="#A88B5C"
                strokeWidth="1.6"
              />
              <circle
                cx="24"
                cy="0"
                r="18.5"
                fill="none"
                stroke="#F7F3EC"
                strokeOpacity="0.45"
                strokeWidth="0.7"
              />
              <text
                x="24"
                y="6"
                textAnchor="middle"
                fill="#F7F3EC"
                fontFamily="Montserrat, sans-serif"
                fontSize="16"
                fontWeight="600"
                letterSpacing="-0.04em"
              >
                CE
              </text>
              <text
                x="58"
                y="6"
                fill="#F7F3EC"
                stroke="#1F2A44"
                strokeOpacity="0.65"
                strokeWidth="2.4"
                paintOrder="stroke"
                fontFamily="Montserrat, sans-serif"
                fontSize="18"
                fontWeight="600"
                letterSpacing="0.22em"
              >
                CATY ERHARD
              </text>
            </g>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#ce-map-watermark-tile)" />
      </svg>

      {/* Layer 2: Prominent central editorial watermark seal (clearly visible, refined, never cheap) */}
      <div className="map-watermark-center">
        <div className="map-watermark-seal">
          <span className="map-watermark-rule" />
          <span className="map-watermark-monogram">CE</span>
          <span className="map-watermark-rule" />
        </div>
        <span className="map-watermark-name">CATY ERHARD</span>
        <span className="map-watermark-sub">SAN PEDRO GARZA GARCÍA · @CATYERHARD</span>
      </div>
    </div>
  );
};
