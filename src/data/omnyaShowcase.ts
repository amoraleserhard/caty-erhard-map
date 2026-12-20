import type { Language, TimeOfDay, TowerId } from './listings';

export interface ShowcaseFloorBand {
  id: string;
  levelLabel: Record<Language, string>;
  title: Record<Language, string>;
  subtitle: Record<Language, string>;
  areaLabel: string;
  status: Record<Language, string>;
  featured?: boolean;
  /** Target action when clicked: 'cutaway' opens the roof-lift penthouse cutaway, 'room' jumps straight into a room video */
  action: { kind: 'cutaway' } | { kind: 'room'; roomId: string };
  /** SVG polygon in 0..100 image space following Torre Árbol's exact 2-face architectural perspective */
  polygon: string;
  /** Anchor (x%, y%) on the right edge of the floor band for the floating floor callout */
  anchor: [number, number];
}

export interface ShowcaseRoomStop {
  id: string;
  badge: string;
  label: Record<Language, string>;
  shortLabel: Record<Language, string>;
  description: Record<Language, string>;
  /** Exact (x%, y%) pin coordinate on public/assets/showcase/torre-arbol-cutaway-open.webp */
  pin: [number, number];
  /** Primary cinema walkthrough clip (if available) */
  videoUrl?: string;
  videoStartSec?: number;
  /** High-resolution still for poster, hover preview, and drag-to-look panoramic pan */
  photoUrl: string;
  photoCaption: Record<Language, string>;
  /** Extra verified real listing angles */
  extraPhotos?: { url: string; caption: Record<Language, string>; conceptual?: boolean }[];
  /** Honest provenance badge: 'animated-from-real' | 'real-photo' | 'prototype' */
  provenance: 'animated-from-real' | 'real-photo' | 'prototype';
}

export const OMNYA_ASSETS = {
  heroPlate: 'assets/showcase/torre-arbol-hero.webp',
  cutawayOpenPlate: 'assets/showcase/torre-arbol-cutaway-open.webp',
  roofCapPlate: 'assets/showcase/torre-arbol-roof-cap.webp',
} as const;

/**
 * Exact 2-face perspective glass bands measured directly on public/assets/showcase/torre-arbol-hero.webp (1344x756).
 * Left facade x ~ 42.2, center ridge x ~ 49.8, right facade x ~ 57.0.
 */
export const TOWER_FLOOR_BANDS: ShowcaseFloorBand[] = [
  {
    id: 'ph-36',
    levelLabel: { es: 'Nivel 36 · Corona', en: 'Level 36 · Crown' },
    title: { es: 'Penthouse Torre Árbol', en: 'Torre Árbol Penthouse' },
    subtitle: {
      es: '3 recámaras · Terraza pergolada · Elevador directo · EB-XL0394',
      en: '3 bedrooms · Pergola terrace · Direct elevator · EB-XL0394',
    },
    areaLabel: '687 m²',
    status: { es: 'Disponible · Entrar a maqueta', en: 'Available · Enter cutaway' },
    featured: true,
    action: { kind: 'cutaway' },
    polygon: '42.2,13.6 49.7,10.5 57.0,16.5 57.0,22.0 49.7,16.9 42.2,19.7',
    anchor: [57.4, 23.5],
  },
  {
    id: 'sky-30',
    levelLabel: { es: 'Niveles 30 – 34', en: 'Levels 30 – 34' },
    title: { es: 'Departamentos Vista Sierra', en: 'Sierra Madre View Units' },
    subtitle: {
      es: 'Orientación panorámica hacia la Sierra Madre Oriental',
      en: 'Panoramic orientation toward the Sierra Madre Oriental',
    },
    areaLabel: '~410 m²',
    status: { es: 'Prototipo · Ver planta penthouse', en: 'Prototype · Preview penthouse' },
    action: { kind: 'cutaway' },
    polygon: '42.2,20.5 49.8,18.1 57.0,22.9 57.0,30.7 49.8,26.8 42.2,28.5',
    anchor: [57.4, 26.8],
  },
  {
    id: 'sky-24',
    levelLabel: { es: 'Niveles 24 – 29', en: 'Levels 24 – 29' },
    title: { es: 'Pisos Altos Arboleda', en: 'High-Floor Arboleda' },
    subtitle: {
      es: 'Terrazas cubiertas con vistas abiertas sobre San Pedro',
      en: 'Covered terraces with open views over San Pedro',
    },
    areaLabel: '~340 m²',
    status: { es: 'Prototipo · Ver recorrido', en: 'Prototype · Preview tour' },
    action: { kind: 'cutaway' },
    polygon: '42.2,29.4 49.8,27.8 57.0,31.6 57.0,40.7 49.8,37.8 42.2,38.8',
    anchor: [57.4, 36.2],
  },
  {
    id: 'mid-18',
    levelLabel: { es: 'Niveles 18 – 23', en: 'Levels 18 – 23' },
    title: { es: 'Vista Club Campestre', en: 'Club Campestre Outlook' },
    subtitle: {
      es: 'Vistas directas a los campos verdes del Club Campestre',
      en: 'Direct views toward the green fairways of Club Campestre',
    },
    areaLabel: '~310 m²',
    status: { es: 'Prototipo · Ver recorrido', en: 'Prototype · Preview tour' },
    action: { kind: 'cutaway' },
    polygon: '42.2,39.7 49.8,38.9 57.0,41.6 57.0,51.2 49.8,49.4 42.2,49.8',
    anchor: [57.4, 46.5],
  },
  {
    id: 'mid-12',
    levelLabel: { es: 'Niveles 12 – 17', en: 'Levels 12 – 17' },
    title: { es: 'Nivel Parque Arboleda', en: 'Arboleda Park Level' },
    subtitle: {
      es: 'Altura media rodeada de vegetación y arbolado maduro',
      en: 'Mid-rise elevation surrounded by mature park trees',
    },
    areaLabel: '~280 m²',
    status: { es: 'Prototipo · Ver recorrido', en: 'Prototype · Preview tour' },
    action: { kind: 'cutaway' },
    polygon: '42.2,50.7 49.8,50.5 57.0,52.1 57.0,61.8 49.8,61.0 42.2,60.8',
    anchor: [57.4, 57.0],
  },
  {
    id: 'low-06',
    levelLabel: { es: 'Niveles 06 – 11', en: 'Levels 06 – 11' },
    title: { es: 'Terrazas Jardín', en: 'Garden Terraces' },
    subtitle: {
      es: 'Conexión inmediata con las áreas verdes de Arboleda',
      en: 'Close connection to the landscaped gardens of Arboleda',
    },
    areaLabel: '~245 m²',
    status: { es: 'Prototipo · Ver recorrido', en: 'Prototype · Preview tour' },
    action: { kind: 'cutaway' },
    polygon: '42.2,61.7 49.8,62.0 57.0,62.7 57.0,72.4 49.8,72.8 42.2,72.0',
    anchor: [57.4, 67.5],
  },
  {
    id: 'podio-01',
    levelLabel: { es: 'Niveles 01 – 05 · Podio', en: 'Levels 01 – 05 · Podium' },
    title: { es: 'Amenidades & Casa Club Arboleda', en: 'Arboleda Clubhouse & Amenities' },
    subtitle: {
      es: 'Bar, salón de residentes, jardines y áreas sociales privadas',
      en: 'Resident lounge, bar, landscaped gardens, and social terraces',
    },
    areaLabel: 'Club',
    status: { es: 'Ver video del lounge →', en: 'Watch lounge film →' },
    action: { kind: 'room', roomId: 'amenidades' },
    polygon: '40.0,74.5 49.8,76.0 59.2,73.2 59.4,80.6 49.8,87.0 39.6,83.2',
    anchor: [59.8, 78.0],
  },
];

/**
 * 7 interactive spaces pinned precisely onto public/assets/showcase/torre-arbol-cutaway-open.webp (1344x756).
 */
export const SHOWCASE_ROOMS: ShowcaseRoomStop[] = [
  {
    id: 'vestibulo',
    badge: '01',
    label: { es: 'Vestíbulo con elevador directo', en: 'Direct elevator vestibule' },
    shortLabel: { es: 'Elevador', en: 'Elevator' },
    description: {
      es: 'Acceso privado directo desde los elevadores, enmarcado en paneles oscuros con vista abierta hacia San Pedro.',
      en: 'Private direct elevator landing framed in dark stone paneling opening toward San Pedro.',
    },
    pin: [44.2, 34.5],
    videoUrl: 'assets/showcase/clips/01_arrival_elevator.mp4',
    photoUrl: '/assets/listings/torre-arbol-penthouse/06.webp',
    photoCaption: {
      es: 'Recorrido animado a partir de fotografía real del vestíbulo de elevadores (EB-XL0394)',
      en: 'Animated walkthrough generated from a real photo of the elevator vestibule (EB-XL0394)',
    },
    provenance: 'animated-from-real',
  },
  {
    id: 'cocina',
    badge: '02',
    label: { es: 'Cocina y barra central', en: 'Kitchen & central island' },
    shortLabel: { es: 'Cocina', en: 'Kitchen' },
    description: {
      es: 'Cocina abierta con isla de gran formato en madera cálida y cuarzo blanco, pisos de mármol oscuro y luz natural de piso a techo.',
      en: 'Open kitchen with a full-length warm oak and white quartz island, dark marble floors, and floor-to-ceiling daylight.',
    },
    pin: [46.2, 49.2],
    videoUrl: 'assets/showcase/clips/02_kitchen_to_sierra_panorama.mp4',
    videoStartSec: 0,
    photoUrl: '/assets/listings/torre-arbol-penthouse/01.webp',
    photoCaption: {
      es: 'Recorrido animado a partir de fotografías reales de la cocina y el área social (EB-XL0394)',
      en: 'Animated walkthrough generated from real photos of the kitchen and social gallery (EB-XL0394)',
    },
    provenance: 'animated-from-real',
  },
  {
    id: 'sala',
    badge: '03',
    label: { es: 'Sala y comedor panorámico', en: 'Panoramic living & dining' },
    shortLabel: { es: 'Sala', en: 'Living' },
    description: {
      es: 'Galería social en esquina rodeada de ventanales con vistas abiertas hacia la Sierra Madre, el Club Campestre y el Cerro de la Silla.',
      en: 'Corner entertaining gallery wrapped in floor-to-ceiling windows facing the Sierra Madre, Club Campestre, and Cerro de la Silla.',
    },
    pin: [55.8, 49.0],
    videoUrl: 'assets/showcase/clips/02_kitchen_to_sierra_panorama.mp4',
    videoStartSec: 3.1,
    photoUrl: '/assets/listings/torre-arbol-penthouse/03.webp',
    photoCaption: {
      es: 'Recorrido animado a partir de fotografías reales de la esquina social hacia la Sierra Madre (EB-XL0394)',
      en: 'Animated walkthrough generated from real photos of the corner gallery overlooking the Sierra Madre (EB-XL0394)',
    },
    extraPhotos: [
      {
        url: '/assets/listings/torre-arbol-penthouse/05.webp',
        caption: {
          es: 'Fotografía real: vista en altura sobre Arboleda y la Sierra Madre',
          en: 'Real photo: elevated outlook over Arboleda and the Sierra Madre',
        },
      },
    ],
    provenance: 'animated-from-real',
  },
  {
    id: 'terraza',
    badge: '04',
    label: { es: 'Terraza pergolada', en: 'Pergola terrace' },
    shortLabel: { es: 'Terraza', en: 'Terrace' },
    description: {
      es: 'Terrazas privadas con pérgola arquitectónica blanca y jardineras perimetrales conectadas al área social mediante ventanales corredizos.',
      en: 'Private terraces with a white slatted pergola and perimeter planters connected via floor-to-ceiling sliding glass doors.',
    },
    pin: [55.0, 69.5],
    videoUrl: 'assets/showcase/clips/03_pergola_terrace_glide.mp4',
    photoUrl: '/assets/listings/torre-arbol-penthouse/02.webp',
    photoCaption: {
      es: 'Recorrido animado a partir de fotografía real de la terraza pergolada (EB-XL0394)',
      en: 'Animated walkthrough generated from a real photo of the pergola terrace (EB-XL0394)',
    },
    extraPhotos: [
      {
        url: '/assets/listings/torre-arbol-penthouse/04.webp',
        caption: {
          es: 'Fotografía real: área exterior y orientación panorámica del penthouse',
          en: 'Real photo: exterior terrace and panoramic penthouse orientation',
        },
      },
    ],
    provenance: 'animated-from-real',
  },
  {
    id: 'recamara',
    badge: '05',
    label: { es: 'Recámara principal', en: 'Primary bedroom suite' },
    shortLabel: { es: 'Recámara', en: 'Suite' },
    description: {
      es: 'Propuesta conceptual de ambientación para la recámara principal con madera oscura, cabecera en travertino y vista abierta hacia la Sierra Madre.',
      en: 'Conceptual staging proposal for the primary bedroom suite with smoked walnut floors, travertine headboard wall, and Sierra Madre views.',
    },
    pin: [34.6, 68.0],
    photoUrl: 'assets/showcase/torre-arbol-suite.webp',
    photoCaption: {
      es: 'Prototipo conceptual de ambientación · Incluye fotografía real del espacio en entrega',
      en: 'Conceptual staging prototype · Includes real listing delivery photo',
    },
    extraPhotos: [
      {
        url: '/assets/listings/torre-arbol-penthouse/07.webp',
        caption: {
          es: 'Fotografía real del penthouse: recámara en entrega con piso de madera y ventanal amplio',
          en: 'Real penthouse photo: bedroom in current delivery finish with wood floor and full-height glass',
        },
      },
    ],
    provenance: 'prototype',
  },
  {
    id: 'bano',
    badge: '06',
    label: { es: 'Baño principal spa', en: 'Primary spa bath' },
    shortLabel: { es: 'Baño', en: 'Bath' },
    description: {
      es: 'Propuesta conceptual de baño principal con tina exenta frente al ventanal, doble lavabo en travertino y regadera con cristal templado.',
      en: 'Conceptual primary bath proposal with freestanding soaking tub by the window, double travertine vanity, and frameless glass shower.',
    },
    pin: [26.8, 58.2],
    photoUrl: 'assets/showcase/torre-arbol-bath.webp',
    photoCaption: {
      es: 'Prototipo conceptual de ambientación · Incluye fotografía real del baño en entrega',
      en: 'Conceptual staging prototype · Includes real listing bathroom photo',
    },
    extraPhotos: [
      {
        url: '/assets/listings/torre-arbol-penthouse/09.webp',
        caption: {
          es: 'Fotografía real del penthouse: baño principal con cubierta de mármol y luz natural',
          en: 'Real penthouse photo: primary bathroom with marble vanity and natural daylight',
        },
      },
    ],
    provenance: 'prototype',
  },
  {
    id: 'amenidades',
    badge: '07',
    label: { es: 'Amenidades · Lounge Arboleda', en: 'Arboleda Resident Lounge' },
    shortLabel: { es: 'Lounge', en: 'Lounge' },
    description: {
      es: 'Salón privado y bar para residentes en Arboleda, con pisos de encino en espiga, barra de mármol y vista directa a los jardines.',
      en: 'Private resident lounge and bar in Arboleda with chevron oak floors, marble bar counter, and direct garden views.',
    },
    pin: [64.2, 46.5],
    videoUrl: 'assets/showcase/clips/04_arboleda_clubhouse_lounge.mp4',
    photoUrl: '/assets/listings/torre-arbol-penthouse/11.webp',
    photoCaption: {
      es: 'Recorrido animado a partir de fotografías reales del salón y bar de residentes en Arboleda',
      en: 'Animated walkthrough generated from real photos of the Arboleda resident lounge and bar',
    },
    extraPhotos: [
      {
        url: '/assets/listings/torre-arbol-penthouse/12.webp',
        caption: {
          es: 'Fotografía real: áreas sociales y vistas a los jardines de Arboleda',
          en: 'Real photo: resident social spaces overlooking Arboleda gardens',
        },
      },
    ],
    provenance: 'animated-from-real',
  },
];

export type RoomMedia = Omit<ShowcaseRoomStop, 'pin'>;

export type MapBuildingMode = 'tower' | 'cutaway' | 'first-person';
export type MapBuildingShowcaseState = {
  towerId: TowerId;
  listingId: string;
} & (
  | { mode: 'tower' | 'cutaway'; roofLifted: boolean; roomId?: never }
  | { mode: 'first-person'; roomId: string; roofLifted: false }
);

/** The render loop writes through this bridge without scheduling React renders. */
export interface LiveRoomControls {
  minutes: number;
  onBearing?: (degrees: number, horizontalFov: number) => void;
  onReady?: (listingId: string) => void;
  onTransition?: (opacity: number) => void;
  readyListing?: string;
}

export const SUN_TIMES: Record<TimeOfDay, number> = { day: 690, golden: 1125, evening: 1290 };
