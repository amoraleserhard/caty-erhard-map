import type { Vec3 } from '../types/scene';

/**
 * The 15 main avenues displayed by default on the city-wide 3D overview
 * (per Caty Erhard's follow-up specification, matching source/caty-deck/streets.json).
 * The remaining 23 streets stay in the 38-street legend and appear on zoom or selection.
 */
export const PRIMARY_AVENUE_NUMBERS = new Set<number>([
  1,  // Av. Lázaro Cárdenas
  3,  // Av. Real San Agustín
  4,  // Av. José Vasconcelos
  9,  // Av. Alfonso Reyes
  10, // Av. Ricardo Margáin
  11, // Av. Roberto Garza Sada
  13, // Av. Gómez Morín
  15, // Bosques del Valle
  17, // Calzada San Pedro / Av. Mauricio Fernández Garza
  18, // Calzada del Valle
  19, // Av. Humberto Lobo
  20, // Lomas del Valle
  21, // Av. Santa Bárbara
  27, // Av. Morones Prieto
  35, // José Calderón
]);

export type CrossingKind = 'roundabout' | 'crossing';

export interface SanPedroCrossing {
  id: string;
  kind: CrossingKind;
  /** Short name displayed in offset callouts and tooltips (es-MX). */
  name: string;
  /** Secondary cross-street subtitle (es-MX). */
  streetsLabel: string;
  /** English subtitle for language toggle. */
  streetsLabelEn: string;
  /** Concise note about why this roundabout or crossing is a key reference. */
  noteEs: string;
  noteEn: string;
  /** Primary zone id (1-15) to associate with camera focus. */
  zone: number;
  /** Street numbers from san-pedro-map-data.json intersecting here. */
  streetNumbers: number[];
  /** Verified OpenStreetMap world coordinates [x, groundY, z] (5 m per unit). */
  worldPos: Vec3;
  /** Real road-ring radius in world units (5 m per unit); 0 for standard crossings. */
  radius: number;
  /** Offset direction [dx, dz] in world units for callout leader anchor so it never covers the landmark. */
  calloutOffset: [number, number];
  /** Whether to show an always-clear offset callout on overview (kept minimal to avoid clutter). */
  featured?: boolean;
}

/**
 * Verified roundabouts (glorietas) and iconic crossings (cruces clave) of San Pedro Garza García.
 * Coordinates and roundabout radii are derived directly from the OpenStreetMap road graph
 * (`scripts/gta_data/roads_and_landscape_sp.json`) and `data/san-pedro-map-data.json`.
 */
export const sanPedroCrossings: SanPedroCrossing[] = [
  // --- 6 Verified Roundabouts (Glorietas) ---
  {
    id: 'rotonda-calzadas',
    kind: 'roundabout',
    name: 'Rotonda de las Calzadas',
    streetsLabel: 'Calz. del Valle × Calz. San Pedro',
    streetsLabelEn: 'Calz. del Valle × Calz. San Pedro',
    noteEs: 'La glorieta más emblemática de San Pedro, punto central de Del Valle y Fuentes del Valle.',
    noteEn: 'San Pedro’s signature roundabout at the heart of Del Valle and Fuentes del Valle.',
    zone: 7,
    streetNumbers: [18, 17],
    worldPos: [-327.3, -3.1, -179.5],
    radius: 12.6,
    calloutOffset: [22, -20],
    featured: true,
  },
  {
    id: 'glorieta-alfonso-reyes-margain',
    kind: 'roundabout',
    name: 'Glorieta Alfonso Reyes × Margáin',
    streetsLabel: 'Av. Alfonso Reyes × Av. Ricardo Margáin',
    streetsLabelEn: 'Av. Alfonso Reyes × Av. Ricardo Margáin',
    noteEs: 'Glorieta clave entre Arboleda, Campestre y Vereda Alta.',
    noteEn: 'Key roundabout connecting Arboleda, Campestre, and Vereda Alta.',
    zone: 3,
    streetNumbers: [9, 10],
    worldPos: [27.2, 2.9, 155.6],
    radius: 4.5,
    calloutOffset: [16, 14],
  },
  {
    id: 'glorieta-real-san-agustin',
    kind: 'roundabout',
    name: 'Glorieta Real San Agustín',
    streetsLabel: 'Av. Real San Agustín × Av. Alfonso Reyes',
    streetsLabelEn: 'Av. Real San Agustín × Av. Alfonso Reyes',
    noteEs: 'Conecta Av. Real San Agustín, Av. Alfonso Reyes y Av. Eugenio Garza Lagüera.',
    noteEn: 'Connects Real San Agustín, Alfonso Reyes, and Eugenio Garza Lagüera.',
    zone: 2,
    streetNumbers: [3, 9, 2],
    worldPos: [324.5, 2.5, 246.3],
    radius: 5.2,
    calloutOffset: [16, 14],
  },
  {
    id: 'glorieta-batallon-diego-rivera',
    kind: 'roundabout',
    name: 'Glorieta Batallón × Diego Rivera',
    streetsLabel: 'Av. Batallón de San Patricio × Av. Diego Rivera',
    streetsLabelEn: 'Av. Batallón de San Patricio × Av. Diego Rivera',
    noteEs: 'Acceso central de Valle Oriente junto a Fashion Drive y Hospital Zambrano.',
    noteEn: 'Central Valle Oriente roundabout beside Fashion Drive and Hospital Zambrano.',
    zone: 1,
    streetNumbers: [34, 32],
    worldPos: [386.1, -0.9, 17.9],
    radius: 5.5,
    calloutOffset: [-18, -14],
  },
  {
    id: 'glorieta-batallon-maria-izquierdo',
    kind: 'roundabout',
    name: 'Glorieta Batallón × María Izquierdo',
    streetsLabel: 'Av. Batallón de San Patricio × María Izquierdo',
    streetsLabelEn: 'Av. Batallón de San Patricio × María Izquierdo',
    noteEs: 'Glorieta hacia Hospital Zambrano Hellion y Parque Rufino Tamayo.',
    noteEn: 'Roundabout leading to Hospital Zambrano Hellion and Parque Rufino Tamayo.',
    zone: 1,
    streetNumbers: [34],
    worldPos: [422.2, 0.0, 39.6],
    radius: 5.9,
    calloutOffset: [18, 14],
  },
  {
    id: 'glorieta-udem-valle-poniente',
    kind: 'roundabout',
    name: 'Glorieta UDEM · Valle Poniente',
    streetsLabel: 'Av. Alfonso Reyes × José Calderón',
    streetsLabelEn: 'Av. Alfonso Reyes × José Calderón',
    noteEs: 'Acceso principal a la UDEM y al corredor residencial de Valle Poniente.',
    noteEn: 'Main gateway roundabout for UDEM and Valle Poniente.',
    zone: 15,
    streetNumbers: [9, 35],
    worldPos: [-1400.6, 12.1, -222.7],
    radius: 8.5,
    calloutOffset: [-20, -16],
  },

  // --- 6 Iconic Major Avenue Crossings (Cruces Clave) ---
  {
    id: 'cruce-gomez-morin-vasconcelos',
    kind: 'crossing',
    name: 'Gómez Morín × Vasconcelos',
    streetsLabel: 'El Palacio de Hierro · Paseo San Pedro',
    streetsLabelEn: 'El Palacio de Hierro · Paseo San Pedro',
    noteEs: 'Cruce neurálgico entre Santa Engracia, Arboleda y Del Valle.',
    noteEn: 'Central landmark crossing linking Santa Engracia, Arboleda, and Del Valle.',
    zone: 6,
    streetNumbers: [13, 4],
    worldPos: [-86.1, -1.2, -79.3],
    radius: 0,
    calloutOffset: [-18, 16],
  },
  {
    id: 'cruce-gomez-morin-calzada-del-valle',
    kind: 'crossing',
    name: 'Gómez Morín × Calz. del Valle',
    streetsLabel: 'Inicio Oriente de Calzada del Valle',
    streetsLabelEn: 'Eastern gateway to Calzada del Valle',
    noteEs: 'Entrada oriente al corredor arbolado de Calzada del Valle y Centrito.',
    noteEn: 'Eastern entrance to the tree-lined Calzada del Valle corridor.',
    zone: 6,
    streetNumbers: [13, 18],
    worldPos: [-78.5, -1.9, -103.6],
    radius: 0,
    calloutOffset: [16, -16],
  },
  {
    id: 'cruce-margain-vasconcelos',
    kind: 'crossing',
    name: 'Margáin × Vasconcelos',
    streetsLabel: 'Av. Ricardo Margáin × Av. José Vasconcelos',
    streetsLabelEn: 'Av. Ricardo Margáin × Av. José Vasconcelos',
    noteEs: 'Cruce corporativo y residencial entre Santa Engracia, Campestre y Arboleda.',
    noteEn: 'Key junction linking Santa Engracia, Campestre, and Arboleda.',
    zone: 3,
    streetNumbers: [10, 4],
    worldPos: [25.0, -1.5, -90.8],
    radius: 0,
    calloutOffset: [16, -16],
  },
  {
    id: 'cruce-calzada-del-valle-humberto-lobo',
    kind: 'crossing',
    name: 'Calz. del Valle × Humberto Lobo',
    streetsLabel: 'Corredor Del Valle · Puente Atirantado',
    streetsLabelEn: 'Del Valle corridor · Puente Atirantado',
    noteEs: 'Cruce poniente de Calzada del Valle hacia Puente Atirantado y Casco Urbano.',
    noteEn: 'Western crossing of Calzada del Valle toward Puente Atirantado.',
    zone: 7,
    streetNumbers: [18, 19],
    worldPos: [-579.5, -2.0, -265.8],
    radius: 0,
    calloutOffset: [-18, -16],
  },
  {
    id: 'cruce-gomez-morin-alfonso-reyes',
    kind: 'crossing',
    name: 'Gómez Morín × Alfonso Reyes',
    streetsLabel: 'Acceso a Chipinque y Carrizalejo',
    streetsLabelEn: 'Gateway to Chipinque and Carrizalejo',
    noteEs: 'Cruce sur hacia Chipinque, Valle de San Ángel y Vereda Alta.',
    noteEn: 'Southern crossing toward Chipinque, Valle de San Ángel, and Vereda Alta.',
    zone: 5,
    streetNumbers: [13, 9],
    worldPos: [-160.7, 7.5, 203.7],
    radius: 0,
    calloutOffset: [-18, 16],
  },
  {
    id: 'cruce-lazaro-cardenas-vasconcelos',
    kind: 'crossing',
    name: 'Lázaro Cárdenas × Vasconcelos',
    streetsLabel: 'Acceso Túnel de la Loma Larga',
    streetsLabelEn: 'Loma Larga Tunnel access',
    noteEs: 'Puerta oriente de San Pedro desde el Túnel de la Loma Larga hacia Valle Oriente.',
    noteEn: 'Eastern San Pedro gateway from the Loma Larga Tunnel into Valle Oriente.',
    zone: 1,
    streetNumbers: [1, 4],
    worldPos: [314.5, 0.7, -113.7],
    radius: 0,
    calloutOffset: [16, -16],
  },
];

export const sanPedroRoundabouts = sanPedroCrossings.filter(c => c.kind === 'roundabout');
