export type Language = 'es' | 'en';
export type TimeOfDay = 'day' | 'golden' | 'evening';
export type TowerId =
  | 'torre-arbol'
  | 'torre-dana'
  | 'torre-la-nube'
  | 'torre-dahlia'
  | 'punto-central';

export interface CuratedHouseListing {
  id: string;
  ebId: string;
  zone: string;
  priceMxn: number;
  priceDisplay: LocalizedText;
  title: LocalizedText;
  subtitle: LocalizedText;
  constructionM2: number;
  lotM2: number;
  bedrooms: number;
  bathrooms: number;
  halfBathrooms: number;
  parkingSpaces: number;
  advisorLabel: string;
  featuredCatyListing: boolean;
  summary: LocalizedText;
  photos: string[];
  walkthroughVideoUrl?: string;
  sourceUrl: string;
}

export interface LocalizedText {
  es: string;
  en: string;
}

export interface WalkthroughStop {
  image: string;
  caption: LocalizedText;
  durationMs: number;
}

export interface PropertyListing {
  id: string;
  ebId: string;
  towerId: TowerId;
  operation: 'sale' | 'rent';
  priceMxn: number;
  priceDisplay: LocalizedText;
  title: LocalizedText;
  subtitle: LocalizedText;
  zone: string;
  totalAreaM2: number;
  interiorAreaM2?: number;
  terraceAreaM2?: number;
  bedrooms: number;
  bathrooms: number;
  halfBathrooms: number;
  parkingSpaces: number;
  floorLabel?: LocalizedText;
  condition: LocalizedText;
  furnished: boolean;
  advisorLabel: string;
  featuredCatyListing: boolean;
  summary: LocalizedText;
  highlights: { es: string[]; en: string[] };
  amenities: { es: string[]; en: string[] };
  photos: string[];
  hasVerifiedFloorPlan: boolean;
  floorPlanUrl?: string;
  walkthroughVideoUrl?: string;
  walkthroughStops: WalkthroughStop[];
  sourceUrl: string;
}

export interface HeroTowerMeta {
  id: TowerId;
  name: string;
  complex: string;
  district: string;
  levels: number;
  architectNote: LocalizedText;
  tagline: LocalizedText;
  badge: LocalizedText;
  accentHex: string;
}

export const CATY_CONTACT = {
  phoneDisplay: '+52 81 8087 2002',
  phoneHref: 'tel:+528180872002',
  whatsappDigits: '528180872002',
  email: 'cerhard@ametria.mx',
  website: 'https://catyerhard.com/',
} as const;

export const HERO_TOWERS: Record<TowerId, HeroTowerMeta> = {
  'torre-arbol': {
    id: 'torre-arbol',
    name: 'Torre Árbol',
    complex: 'Arboleda',
    district: 'Valle del Campestre',
    levels: 36,
    architectNote: {
      es: '36 niveles frente al parque central de Arboleda con vistas a la Sierra Madre y Club Campestre.',
      en: '36 levels overlooking Arboleda central park with views toward the Sierra Madre and Club Campestre.',
    },
    tagline: {
      es: 'Penthouse emblemático de 687 m² con terrazas panorámicas',
      en: 'Flagship 687 m² Penthouse with panoramic terraces',
    },
    badge: {
      es: 'Destacada · Caty Erhard',
      en: 'Featured · Caty Erhard',
    },
    accentHex: '#d8b683',
  },
  'torre-dana': {
    id: 'torre-dana',
    name: 'Torre Dana',
    complex: 'Arboleda',
    district: 'Valle del Campestre',
    levels: 28,
    architectNote: {
      es: 'Torre residencial de 28 niveles sobre el corredor peatonal de Arboleda, con vistas abiertas hacia el parque central y la Sierra Madre.',
      en: '28-story residential tower along the Arboleda pedestrian corridor, with open views toward the central park and the Sierra Madre.',
    },
    tagline: {
      es: '2 residencias disponibles — 136 m² (Caty Erhard) y 47 m² amueblado',
      en: '2 residences available — 136 m² (Caty Erhard) & 47 m² furnished',
    },
    badge: {
      es: 'Destacada · Caty Erhard',
      en: 'Featured · Caty Erhard',
    },
    accentHex: '#d2b282',
  },
  'torre-la-nube': {
    id: 'torre-la-nube',
    name: 'Torre La Nube',
    complex: 'Arboleda',
    district: 'Valle del Campestre',
    levels: 35,
    architectNote: {
      es: 'Torre residencial de silueta curva y terrazas continuas en el corazón de Arboleda, frente al parque central.',
      en: 'Curved residential tower with continuous ribbon terraces at the heart of Arboleda, facing the central park.',
    },
    tagline: {
      es: '2 residencias disponibles — 443.51 m² en venta y 175.22 m² en renta',
      en: '2 residences available — 443.51 m² for sale & 175.22 m² for lease',
    },
    badge: {
      es: 'Venta y Renta',
      en: 'Sale & Lease',
    },
    accentHex: '#c6a77b',
  },
  'torre-dahlia': {
    id: 'torre-dahlia',
    name: 'Torre Dahlia',
    complex: 'Arboleda',
    district: 'Valle del Campestre',
    levels: 16,
    architectNote: {
      es: 'Torre residencial de baja densidad (16 pisos) dentro de Arboleda, enfocada en privacidad y amplitud.',
      en: 'Low-density 16-story residential tower inside Arboleda, designed for privacy and generous proportions.',
    },
    tagline: {
      es: 'Residencia completamente amueblada y equipada de 223 m²',
      en: 'Fully furnished and outfitted 223 m² residence',
    },
    badge: {
      es: 'Llave en mano',
      en: 'Turnkey Residence',
    },
    accentHex: '#c8a97e',
  },
  'punto-central': {
    id: 'punto-central',
    name: 'Punto Central',
    complex: 'Punto Central',
    district: 'Valle del Campestre',
    levels: 27,
    architectNote: {
      es: 'Desarrollo residencial y de usos mixtos contiguo a Arboleda, incluyendo el conjunto Torre Ventum.',
      en: 'Residential and mixed-use complex right beside Arboleda, including the Torre Ventum towers.',
    },
    tagline: {
      es: '3 residencias disponibles — 430 m² (Venta y Renta) y 218 m²',
      en: '3 residences available — 430 m² (Sale & Lease) & 218 m²',
    },
    badge: {
      es: 'Venta y Renta',
      en: 'Sale & Lease',
    },
    accentHex: '#b99c74',
  },
};

export const LISTINGS: PropertyListing[] = [
  {
    id: 'torre-arbol-penthouse',
    ebId: 'EB-XL0394',
    towerId: 'torre-arbol',
    operation: 'sale',
    priceMxn: 69750000,
    priceDisplay: {
      es: '$69,750,000 MXN',
      en: '$69,750,000 MXN',
    },
    title: {
      es: 'Penthouse en Torre Árbol · Arboleda',
      en: 'Torre Árbol Penthouse · Arboleda',
    },
    subtitle: {
      es: 'Acceso directo del elevador · 152 m² de terrazas privadas',
      en: 'Direct elevator access · 152 m² of private terraces',
    },
    zone: 'Valle del Campestre, San Pedro Garza García, N.L.',
    totalAreaM2: 687.18,
    interiorAreaM2: 535.2,
    terraceAreaM2: 151.98,
    bedrooms: 3,
    bathrooms: 3,
    halfBathrooms: 1,
    parkingSpaces: 5,
    floorLabel: {
      es: 'Penthouse',
      en: 'Penthouse',
    },
    condition: {
      es: 'A estrenar',
      en: 'Brand new',
    },
    furnished: false,
    advisorLabel: 'Caty Erhard · Ametría Inmobiliaria',
    featuredCatyListing: true,
    summary: {
      es: 'Penthouse de 687.18 m² totales (535.20 m² interiores y 151.98 m² de terrazas) en Torre Árbol, Arboleda. Áreas sociales monumentales con vistas al Cerro de la Silla, Club Campestre Monterrey y la Sierra Madre. Elevador directo a la residencia, 3 recámaras con baño y vestidor, y cochera privada en sótano para 5 autos.',
      en: '687.18 m² total penthouse (535.20 m² interior plus 151.98 m² terraces) atop Torre Árbol in Arboleda. Expansive entertaining spaces overlooking Cerro de la Silla, Club Campestre Monterrey, and the Sierra Madre. Direct elevator entry, 3 en-suite bedrooms with walk-in closets, and 5 underground parking spaces.',
    },
    highlights: {
      es: [
        '535.20 m² interiores + 151.98 m² de terrazas panorámicas',
        'Elevador con acceso directo y gran privacidad',
        '5 cajones de estacionamiento en sótano',
        'Vistas abiertas al Club Campestre y la Sierra Madre',
      ],
      en: [
        '535.20 m² interior + 151.98 m² panoramic terraces',
        'Direct elevator entry for generous privacy',
        '5 dedicated underground parking spaces',
        'Open views toward Club Campestre and the Sierra Madre',
      ],
    },
    amenities: {
      es: [
        'Casa Club Arboleda',
        'Parque central privado',
        'Alberca y áreas lounge',
        'Gimnasio y bienestar',
        'Seguridad 24/7',
        'Estacionamiento techado',
      ],
      en: [
        'Arboleda Clubhouse',
        'Private central park',
        'Pool & lounge decks',
        'Fitness & wellness',
        '24/7 controlled security',
        'Covered underground parking',
      ],
    },
    photos: [
      '/assets/listings/torre-arbol-penthouse/03.webp',
      '/assets/listings/torre-arbol-penthouse/01.webp',
      '/assets/listings/torre-arbol-penthouse/02.webp',
      '/assets/listings/torre-arbol-penthouse/04.webp',
      '/assets/listings/torre-arbol-penthouse/05.webp',
      '/assets/listings/torre-arbol-penthouse/06.webp',
      '/assets/listings/torre-arbol-penthouse/07.webp',
      '/assets/listings/torre-arbol-penthouse/08.webp',
      '/assets/listings/torre-arbol-penthouse/09.webp',
      '/assets/listings/torre-arbol-penthouse/10.webp',
      '/assets/listings/torre-arbol-penthouse/11.webp',
      '/assets/listings/torre-arbol-penthouse/12.webp',
    ],
    hasVerifiedFloorPlan: false,
    walkthroughVideoUrl: 'https://github.com/amoraleserhard/caty-erhard-map/releases/download/walkthroughs-v1/torre-arbol-penthouse.mp4',
    walkthroughStops: [
      {
        image: '/assets/listings/torre-arbol-penthouse/03.webp',
        caption: { es: 'Vista panorámica hacia la Sierra Madre y Cerro de la Silla', en: 'Panoramic Sierra Madre & Cerro de la Silla outlook' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-arbol-penthouse/01.webp',
        caption: { es: 'Cocina y galería social con ventanales piso a techo', en: 'Main kitchen & social gallery with floor-to-ceiling glazing' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-arbol-penthouse/02.webp',
        caption: { es: 'Terraza pergolada con acceso abierto', en: 'Pergola terrace with open skyline views' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-arbol-penthouse/07.webp',
        caption: { es: 'Espacios interiores de gran formato', en: 'Generous interior volumes' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-arbol-penthouse/10.webp',
        caption: { es: 'Entorno y áreas comunes de Arboleda', en: 'Arboleda grounds and residential amenities' },
        durationMs: 5500,
      },
    ],
    sourceUrl: 'https://www.ametria.mx/property/penthouse-en-venta-arboleda-torre-arbol',
  },
  {
    id: 'torre-dahlia',
    ebId: 'EB-XP7535',
    towerId: 'torre-dahlia',
    operation: 'sale',
    priceMxn: 35950000,
    priceDisplay: {
      es: '$35,950,000 MXN',
      en: '$35,950,000 MXN',
    },
    title: {
      es: 'Residencia Amueblada en Torre Dahlia',
      en: 'Furnished Residence at Torre Dahlia',
    },
    subtitle: {
      es: 'Arboleda · Mobiliario de lujo, cocina integrable y cortinas eléctricas',
      en: 'Arboleda · Designer furnishings, convertible kitchen & motorized shades',
    },
    zone: 'Valle del Campestre, San Pedro Garza García, N.L.',
    totalAreaM2: 222.82,
    interiorAreaM2: 211.93,
    terraceAreaM2: 10.89,
    bedrooms: 3,
    bathrooms: 3,
    halfBathrooms: 1,
    parkingSpaces: 2,
    condition: {
      es: 'Amueblado de lujo',
      en: 'Turnkey furnished',
    },
    furnished: true,
    advisorLabel: 'Ametría Inmobiliaria',
    featuredCatyListing: false,
    summary: {
      es: 'Departamento en Torre Dahlia, Arboleda, completamente amueblado y equipado con tapices, carpintería empotrada, espejos, plafones e iluminación arquitectónica. Recibidor con medio baño, sala-comedor-bar con salida al balcón, cocina equipada integrable o cerrada, y 3 recámaras con walk-in closet, baño completo y cortinas eléctricas.',
      en: 'Turnkey luxury apartment in Torre Dahlia, Arboleda, delivered completely furnished with custom millwork, wallcoverings, architectural lighting, and curated furniture. Foyer with powder room, open living-dining-bar leading to the balcony, convertible equipped kitchen, and 3 en-suite bedrooms with walk-in closets and motorized shades.',
    },
    highlights: {
      es: [
        '211.93 m² interiores + 10.89 m² de terraza y balcón principal',
        'Cocina equipada que se cierra o se integra al área social',
        '3 recámaras con walk-in closet, baño propio y cortinas eléctricas',
        'Acceso directo a Casa Club Arboleda, cine, jacuzzi y alberca',
      ],
      en: [
        '211.93 m² interior + 10.89 m² private balcony and terrace',
        'Equipped kitchen with sliding doors to open or close from living space',
        '3 bedrooms each with walk-in closet, full bath, and motorized shades',
        'Full access to Arboleda Clubhouse, private cinema, jacuzzi, and pool',
      ],
    },
    amenities: {
      es: [
        'Casa Club Arboleda',
        'Alberca y jacuzzi',
        'Cine privado',
        'Gimnasio y ludoteca',
        'Salón con bar para invitados',
        'Seguridad 24 horas',
      ],
      en: [
        'Arboleda Clubhouse',
        'Pool & jacuzzi',
        'Private cinema',
        'Gym & playroom',
        'Resident bar & lounge',
        '24-hour security',
      ],
    },
    photos: [
      '/assets/listings/torre-dahlia/01.webp',
      '/assets/listings/torre-dahlia/02.webp',
      '/assets/listings/torre-dahlia/03.webp',
      '/assets/listings/torre-dahlia/04.webp',
      '/assets/listings/torre-dahlia/05.webp',
      '/assets/listings/torre-dahlia/06.webp',
      '/assets/listings/torre-dahlia/07.webp',
      '/assets/listings/torre-dahlia/08.webp',
      '/assets/listings/torre-dahlia/09.webp',
      '/assets/listings/torre-dahlia/10.webp',
      '/assets/listings/torre-dahlia/11.webp',
      '/assets/listings/torre-dahlia/12.webp',
    ],
    hasVerifiedFloorPlan: false,
    walkthroughVideoUrl: 'https://github.com/amoraleserhard/caty-erhard-map/releases/download/walkthroughs-v1/torre-dahlia-residence.mp4',
    walkthroughStops: [
      {
        image: '/assets/listings/torre-dahlia/01.webp',
        caption: { es: 'Estancia social y mobiliario de diseñador', en: 'Main living salon with bespoke furnishings' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-dahlia/03.webp',
        caption: { es: 'Comedor, bar y salida al balcón', en: 'Dining room, bar, and balcony threshold' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-dahlia/06.webp',
        caption: { es: 'Cocina equipada con carpintería a medida', en: 'Fully equipped kitchen with custom millwork' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-dahlia/09.webp',
        caption: { es: 'Recámara principal con balcón y vestidor', en: 'Primary suite with balcony and walk-in closet' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-dahlia/11.webp',
        caption: { es: 'Amenidades y jardines de Arboleda', en: 'Arboleda gardens and clubhouse amenities' },
        durationMs: 5500,
      },
    ],
    sourceUrl: 'https://www.ametria.mx/property/departamento-torre-dahlia-valle-del-campestre',
  },
  {
    id: 'punto-central-ventum',
    ebId: 'EB-WR7774',
    towerId: 'punto-central',
    operation: 'rent',
    priceMxn: 240000,
    priceDisplay: {
      es: '$240,000 MXN / mes',
      en: '$240,000 MXN / mo',
    },
    title: {
      es: 'Residencia Piso Completo · Torre Ventum',
      en: 'Full-Floor Residence · Torre Ventum',
    },
    subtitle: {
      es: 'Punto Central · Un departamento por piso con vista a la Sierra Madre',
      en: 'Punto Central · One residence per floor facing the Sierra Madre',
    },
    zone: 'Punto Central / Valle del Campestre, San Pedro Garza García, N.L.',
    totalAreaM2: 430,
    bedrooms: 3,
    bathrooms: 4,
    halfBathrooms: 1,
    parkingSpaces: 3,
    floorLabel: {
      es: 'Piso completo',
      en: 'Full floor',
    },
    condition: {
      es: 'A estrenar · Incluye mantenimiento',
      en: 'Brand new · Maintenance included',
    },
    furnished: false,
    advisorLabel: 'Ametría Inmobiliaria',
    featuredCatyListing: false,
    summary: {
      es: 'Residencia de 430 m² en Torre Ventum, parte del master plan de Punto Central justo a un costado de Arboleda. Un solo departamento por piso con elevador directo, amplia terraza con vistas a la Sierra Madre, cocina contemporánea equipada, 3 recámaras con baño vestidor, cuarto de servicio doble, 3 estacionamientos y bodega.',
      en: '430 m² full-floor residence in Torre Ventum, part of the Punto Central master plan right beside Arboleda. Direct private elevator arrival, spacious terrace facing the Sierra Madre, contemporary equipped kitchen, 3 suites with dressing rooms, dual staff quarters, 3 parking spaces, and storage.',
    },
    highlights: {
      es: [
        '430 m² en un solo nivel — únicamente una residencia por piso',
        'Terraza amplia con vistas abiertas hacia la Sierra Madre',
        'Amenidades destacadas: simulador de golf, alberca semi-techada y co-work',
        'Renta incluye cuota de mantenimiento',
      ],
      en: [
        '430 m² single-level layout — strictly one residence per floor',
        'Spacious terrace oriented toward the Sierra Madre',
        'Signature amenities: golf simulator, semi-covered pool, wellness & coworking',
        'Monthly lease includes HOA maintenance',
      ],
    },
    amenities: {
      es: [
        'Alberca semi-techada',
        'Simulador de golf',
        'Salón de yoga y gimnasio',
        'Sala de co-work y salones',
        'Asadores y roof garden',
        'Seguridad 24/7',
      ],
      en: [
        'Semi-covered pool',
        'Golf simulator',
        'Yoga studio & gym',
        'Coworking & event lounges',
        'Grills & roof garden',
        '24/7 security',
      ],
    },
    photos: [
      '/assets/listings/punto-central-ventum/01.webp',
      '/assets/listings/punto-central-ventum/02.webp',
      '/assets/listings/punto-central-ventum/03.webp',
      '/assets/listings/punto-central-ventum/04.webp',
      '/assets/listings/punto-central-ventum/05.webp',
      '/assets/listings/punto-central-ventum/06.webp',
      '/assets/listings/punto-central-ventum/07.webp',
      '/assets/listings/punto-central-ventum/08.webp',
      '/assets/listings/punto-central-ventum/09.webp',
      '/assets/listings/punto-central-ventum/10.webp',
      '/assets/listings/punto-central-ventum/11.webp',
      '/assets/listings/punto-central-ventum/12.webp',
    ],
    hasVerifiedFloorPlan: false,
    walkthroughVideoUrl: 'https://github.com/amoraleserhard/caty-erhard-map/releases/download/walkthroughs-v1/punto-central-ventum.mp4',
    walkthroughStops: [
      {
        image: '/assets/listings/punto-central-ventum/01.webp',
        caption: { es: 'Acceso privado y vestíbulo de Torre Ventum', en: 'Private foyer and Torre Ventum entrance' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/punto-central-ventum/04.webp',
        caption: { es: 'Estancia social y terraza hacia la Sierra Madre', en: 'Living salon opening to the Sierra Madre terrace' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/punto-central-ventum/07.webp',
        caption: { es: 'Cocina contemporánea completamente equipada', en: 'Contemporary fully outfitted kitchen' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/punto-central-ventum/10.webp',
        caption: { es: 'Amenidades de primer nivel en Ventum', en: 'Ventum private resident amenities' },
        durationMs: 5500,
      },
    ],
    sourceUrl: 'https://www.ametria.mx/property/renta-departamento-lujoso-zona-punto-central',
  },
  {
    id: 'punto-central-218',
    ebId: 'EB-WV6196',
    towerId: 'punto-central',
    operation: 'sale',
    priceMxn: 22300000,
    priceDisplay: {
      es: '$22,300,000 MXN',
      en: '$22,300,000 MXN',
    },
    title: {
      es: 'Departamento en Venta · Punto Central',
      en: 'Residence for Sale · Punto Central',
    },
    subtitle: {
      es: 'Piso 4 · 218 m² con terraza de 32 m² hacia jardines centrales',
      en: '4th Floor · 218 m² with 32 m² terrace facing central gardens',
    },
    zone: 'Punto Central, San Pedro Garza García, N.L.',
    totalAreaM2: 218,
    terraceAreaM2: 32.43,
    bedrooms: 2,
    bathrooms: 2,
    halfBathrooms: 1,
    parkingSpaces: 2,
    floorLabel: {
      es: 'Piso 4',
      en: '4th Floor',
    },
    condition: {
      es: 'Excelente',
      en: 'Excellent',
    },
    furnished: false,
    advisorLabel: 'Ametría Inmobiliaria',
    featuredCatyListing: false,
    summary: {
      es: 'Departamento de 218 m² en el 4° piso de Punto Central con 2 recámaras (principal con baño vestidor y secundaria con baño completo), amplia sala-comedor orientada al área verde central, balcón y terraza de 32.43 m², cuarto de servicio y lavandería.',
      en: '218 m² 4th-floor residence at Punto Central featuring 2 en-suite bedrooms (primary with walk-in dressing room), spacious living-dining overlooking the central green courtyard, 32.43 m² balcony/terrace, staff quarters, and laundry room.',
    },
    highlights: {
      es: [
        '218 m² construidos con 32.43 m² de terraza y balcón',
        'Vistas serenas al área verde central de Punto Central',
        '2 recámaras completas, cuarto de servicio, bodega y 2 cajones',
        'Acceso controlado 24/7 con alberca, jacuzzi y gimnasio',
      ],
      en: [
        '218 m² total area with 32.43 m² balcony and terrace',
        'Serene outlook over Punto Central green courtyard',
        '2 full suites, staff room, storage unit, and 2 parking spaces',
        'Controlled 24/7 access with pool, jacuzzi, and fitness center',
      ],
    },
    amenities: {
      es: [
        'Alberca y jacuzzi',
        'Gimnasio',
        'Salón de eventos',
        'Áreas verdes y terrazas',
        'Bodega privada',
        'Seguridad 24 horas',
      ],
      en: [
        'Pool & jacuzzi',
        'Fitness studio',
        'Event salon',
        'Landscaped terraces',
        'Private storage',
        '24-hour security',
      ],
    },
    photos: [
      '/assets/listings/punto-central-218/01.webp',
      '/assets/listings/punto-central-218/02.webp',
      '/assets/listings/punto-central-218/03.webp',
      '/assets/listings/punto-central-218/04.webp',
      '/assets/listings/punto-central-218/05.webp',
      '/assets/listings/punto-central-218/06.webp',
    ],
    hasVerifiedFloorPlan: false,
    walkthroughVideoUrl: 'https://github.com/amoraleserhard/caty-erhard-map/releases/download/walkthroughs-v1/punto-central-218.mp4',
    walkthroughStops: [
      {
        image: '/assets/listings/punto-central-218/01.webp',
        caption: { es: 'Sala y comedor con luz natural', en: 'Sunlit living and dining space' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/punto-central-218/03.webp',
        caption: { es: 'Terraza hacia los jardines centrales', en: 'Terrace overlooking central gardens' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/punto-central-218/05.webp',
        caption: { es: 'Recámara y acabados residenciales', en: 'Bedroom suite and refined finishes' },
        durationMs: 5500,
      },
    ],
    sourceUrl: 'https://www.ametria.mx/property/departamento-en-venta-punto-central-punto-central-departamento',
  },
  {
    id: 'torre-dana-caty',
    ebId: 'EB-WG9477',
    towerId: 'torre-dana',
    operation: 'sale',
    priceMxn: 18720000,
    priceDisplay: {
      es: '$18,720,000 MXN',
      en: '$18,720,000 MXN',
    },
    title: {
      es: 'Departamento en Torre Dana · Arboleda',
      en: 'Torre Dana Residence · Arboleda',
    },
    subtitle: {
      es: 'Piso 9 · 3 recámaras · Opción a compra amueblado · Permiso de corta estancia',
      en: '9th Floor · 3 bedrooms · Furnished purchase option · Short-stay permitted',
    },
    zone: 'Valle del Campestre, San Pedro Garza García, N.L.',
    totalAreaM2: 136,
    bedrooms: 3,
    bathrooms: 2,
    halfBathrooms: 0,
    parkingSpaces: 2,
    floorLabel: {
      es: 'Piso 9',
      en: '9th Floor',
    },
    condition: {
      es: 'Excelente',
      en: 'Excellent',
    },
    furnished: true,
    advisorLabel: 'Caty Erhard · Ametría Inmobiliaria',
    featuredCatyListing: true,
    summary: {
      es: 'Residencia de 136 m² en el piso 9 de Torre Dana, Arboleda, gestionada directamente por Caty Erhard. Cocina integral equipada con isla de granito, área social con balcón, 3 recámaras (principal con baño y vestidor) y 2 cajones de estacionamiento. Cuenta con permiso para renta de corta estancia y opción de entrega amueblada.',
      en: '136 m² 9th-floor residence in Torre Dana at Arboleda, directly represented by Caty Erhard. Equipped kitchen with granite island, social living area with balcony, 3 bedrooms (primary en-suite with walk-in closet), and 2 parking spaces. Permitted for short-stay leasing, with an optional furnished turnkey handover.',
    },
    highlights: {
      es: [
        '136 m² en piso 9 con vistas abiertas hacia Arboleda',
        'Cocina equipada con isla de granito y balcón privado',
        'Permiso para renta de corta estancia con alto potencial patrimonial',
        'Opción a adquirirse completamente amueblado',
      ],
      en: [
        '136 m² on the 9th floor overlooking Arboleda',
        'Equipped kitchen with granite island and private balcony',
        'Short-stay rental permit for strong rental flexibility',
        'Optional furnished delivery available',
      ],
    },
    amenities: {
      es: [
        'Alberca y asoleadero',
        'Gimnasio y cowork',
        'Salón de eventos y ludoteca',
        'Área de asadores y juegos',
        'Seguridad 24/7',
        'Acceso directo a restaurantes de Arboleda',
      ],
      en: [
        'Pool & sun deck',
        'Fitness studio & coworking lounge',
        'Event salon & playroom',
        'Grill terrace & game room',
        '24/7 controlled security',
        'Steps from Arboleda dining & retail',
      ],
    },
    photos: [
      '/assets/listings/torre-dana-caty/01.webp',
      '/assets/listings/torre-dana-caty/02.webp',
      '/assets/listings/torre-dana-caty/03.webp',
      '/assets/listings/torre-dana-caty/04.webp',
      '/assets/listings/torre-dana-caty/05.webp',
      '/assets/listings/torre-dana-caty/06.webp',
    ],
    hasVerifiedFloorPlan: false,
    walkthroughVideoUrl: 'https://github.com/amoraleserhard/caty-erhard-map/releases/download/walkthroughs-v1/torre-dana-caty.mp4',
    walkthroughStops: [
      {
        image: '/assets/listings/torre-dana-caty/01.webp',
        caption: { es: 'Área social con salida al balcón y vista a Arboleda', en: 'Social living room opening onto the Arboleda balcony' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-dana-caty/03.webp',
        caption: { es: 'Cocina integral equipada con barra de granito', en: 'Equipped kitchen with granite island' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-dana-caty/05.webp',
        caption: { es: 'Recámara principal con luz natural', en: 'Sunlit primary bedroom suite' },
        durationMs: 5500,
      },
    ],
    sourceUrl: 'https://www.ametria.mx/property/departamento-venta-valle-del-campestre-valle-del-campestre-departamento',
  },
  {
    id: 'torre-dana-47',
    ebId: 'EB-WV9464',
    towerId: 'torre-dana',
    operation: 'sale',
    priceMxn: 8500000,
    priceDisplay: {
      es: '$8,500,000 MXN',
      en: '$8,500,000 MXN',
    },
    title: {
      es: 'Suite Amueblada en Torre Dana · Piso 20',
      en: 'Furnished Suite at Torre Dana · 20th Floor',
    },
    subtitle: {
      es: '47 m² llave en mano · Vista al Cerro de la Silla · 1 recámara',
      en: '47 m² turnkey · Cerro de la Silla view · 1 bedroom',
    },
    zone: 'Valle del Campestre, San Pedro Garza García, N.L.',
    totalAreaM2: 47,
    bedrooms: 1,
    bathrooms: 1,
    halfBathrooms: 0,
    parkingSpaces: 1,
    floorLabel: {
      es: 'Piso 20',
      en: '20th Floor',
    },
    condition: {
      es: 'Excelente',
      en: 'Excellent',
    },
    furnished: true,
    advisorLabel: 'Ametría Inmobiliaria',
    featuredCatyListing: false,
    summary: {
      es: 'Departamento de 47 m² en el piso 20 de Torre Dana, totalmente amueblado y equipado con vista abierta al Cerro de la Silla. Distribución práctica con 1 recámara, 1 baño completo, cocina equipada, sala-comedor y 1 cajón de estacionamiento.',
      en: '47 m² 20th-floor suite at Torre Dana, fully furnished and outfitted with open views toward Cerro de la Silla. Efficient layout with 1 bedroom, 1 full bathroom, equipped kitchen, living-dining area, and 1 parking space.',
    },
    highlights: {
      es: [
        '47 m² en piso 20 con vista al Cerro de la Silla',
        'Totalmente amueblado y equipado, listo para habitar o rentar',
        '1 recámara, cocina equipada y 1 cajón de estacionamiento',
        'Acceso a todas las amenidades y paseo comercial de Arboleda',
      ],
      en: [
        '47 m² on the 20th floor with Cerro de la Silla views',
        'Fully furnished and move-in or lease ready',
        '1 bedroom, equipped kitchen, and 1 parking space',
        'Full access to Torre Dana amenities and Arboleda promenade',
      ],
    },
    amenities: {
      es: [
        'Alberca',
        'Gimnasio',
        'Coworking y salón social',
        'Área de asadores',
        'Seguridad 24/7',
      ],
      en: [
        'Swimming pool',
        'Fitness studio',
        'Coworking & social lounge',
        'Grill terrace',
        '24/7 security',
      ],
    },
    photos: [
      '/assets/listings/torre-dana-47/01.webp',
      '/assets/listings/torre-dana-47/02.webp',
      '/assets/listings/torre-dana-47/03.webp',
      '/assets/listings/torre-dana-47/04.webp',
      '/assets/listings/torre-dana-47/05.webp',
      '/assets/listings/torre-dana-47/06.webp',
    ],
    hasVerifiedFloorPlan: false,
    walkthroughVideoUrl: 'https://github.com/amoraleserhard/caty-erhard-map/releases/download/walkthroughs-v1/torre-dana-47.mp4',
    walkthroughStops: [
      {
        image: '/assets/listings/torre-dana-47/01.webp',
        caption: { es: 'Espacio principal amueblado en piso 20', en: 'Furnished 20th-floor living space' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-dana-47/03.webp',
        caption: { es: 'Cocina y acabados contemporáneos', en: 'Kitchen and contemporary finishes' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-dana-47/05.webp',
        caption: { es: 'Recámara con vista panorámica', en: 'Bedroom with panoramic outlook' },
        durationMs: 5500,
      },
    ],
    sourceUrl: 'https://www.ametria.mx/property/torre-dana-2a32c30a-c469-49f8-8a00-773cd0b9808b',
  },
  {
    id: 'torre-la-nube-venta',
    ebId: 'EB-VW4322',
    towerId: 'torre-la-nube',
    operation: 'sale',
    priceMxn: 44895000,
    priceDisplay: {
      es: '$44,895,000 MXN',
      en: '$44,895,000 MXN',
    },
    title: {
      es: 'Residencia con Terraza en Torre La Nube',
      en: 'Terrace Residence at Torre La Nube',
    },
    subtitle: {
      es: '443.51 m² totales · 151.38 m² de terraza privada frente al parque',
      en: '443.51 m² total · 151.38 m² private park-facing terrace',
    },
    zone: 'Valle del Campestre, San Pedro Garza García, N.L.',
    totalAreaM2: 443.51,
    interiorAreaM2: 292.13,
    terraceAreaM2: 151.38,
    bedrooms: 3,
    bathrooms: 4,
    halfBathrooms: 1,
    parkingSpaces: 3,
    floorLabel: {
      es: 'Nivel 1 · Garden Terrace',
      en: 'Level 1 · Garden Terrace',
    },
    condition: {
      es: 'Excelente',
      en: 'Excellent',
    },
    furnished: false,
    advisorLabel: 'Ametría Inmobiliaria',
    featuredCatyListing: false,
    summary: {
      es: 'Residencia de 443.51 m² en Torre La Nube, Arboleda (292.13 m² interiores y 151.38 m² de terraza privada con acceso directo al entorno arbolado). Cuenta con 3 amplias recámaras, 4 baños completos, medio baño de visitas y 3 cajones de estacionamiento.',
      en: '443.51 m² residence at Torre La Nube in Arboleda (292.13 m² interior plus 151.38 m² private terrace overlooking the landscaped park). Features 3 generous bedrooms, 4 full bathrooms, powder room, and 3 parking spaces.',
    },
    highlights: {
      es: [
        '292.13 m² interiores + 151.38 m² de terraza privada',
        '3 recámaras amplias con 4 baños completos y medio baño',
        '3 cajones de estacionamiento y acceso inmediato al parque',
        'Arquitectura curva con terrazas continuas en Arboleda',
      ],
      en: [
        '292.13 m² interior + 151.38 m² private outdoor terrace',
        '3 spacious bedrooms with 4 full bathrooms plus powder room',
        '3 parking spaces with immediate park connection',
        'Curved architecture with sweeping terraces inside Arboleda',
      ],
    },
    amenities: {
      es: [
        'Parque central de Arboleda',
        'Casa Club y alberca',
        'Gimnasio y bienestar',
        'Salón de eventos',
        'Seguridad 24/7',
      ],
      en: [
        'Arboleda Central Park',
        'Clubhouse & pool',
        'Fitness & wellness',
        'Private event salon',
        '24/7 security',
      ],
    },
    photos: [
      '/assets/listings/torre-la-nube-venta/01.webp',
      '/assets/listings/torre-la-nube-venta/02.webp',
      '/assets/listings/torre-la-nube-venta/03.webp',
      '/assets/listings/torre-la-nube-venta/04.webp',
      '/assets/listings/torre-la-nube-venta/05.webp',
      '/assets/listings/torre-la-nube-venta/06.webp',
    ],
    hasVerifiedFloorPlan: false,
    walkthroughVideoUrl: 'https://github.com/amoraleserhard/caty-erhard-map/releases/download/walkthroughs-v1/torre-la-nube-venta.mp4',
    walkthroughStops: [
      {
        image: '/assets/listings/torre-la-nube-venta/01.webp',
        caption: { es: 'Terraza privada de 151 m² rodeada de vegetación', en: '151 m² private terrace framed by mature trees' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-la-nube-venta/03.webp',
        caption: { es: 'Área social con ventanales hacia Arboleda', en: 'Living gallery opening onto Arboleda' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-la-nube-venta/05.webp',
        caption: { es: 'Interiores amplios y acabados contemporáneos', en: 'Generous interiors and contemporary finishes' },
        durationMs: 5500,
      },
    ],
    sourceUrl: 'https://www.ametria.mx/property/departamento-en-venta-la-nube-valle-del-campestre-departamento',
  },
  {
    id: 'torre-la-nube-renta',
    ebId: 'EB-XG5121',
    towerId: 'torre-la-nube',
    operation: 'rent',
    priceMxn: 110000,
    priceDisplay: {
      es: '$110,000 MXN / mes',
      en: '$110,000 MXN / mo',
    },
    title: {
      es: 'Residencia en Renta · Torre La Nube Piso 18',
      en: 'Torre La Nube 18th-Floor Lease',
    },
    subtitle: {
      es: '175.22 m² totales · Piso 18 · Mantenimiento incluido',
      en: '175.22 m² total · 18th Floor · Maintenance included',
    },
    zone: 'Valle del Campestre, San Pedro Garza García, N.L.',
    totalAreaM2: 175.22,
    interiorAreaM2: 165.73,
    terraceAreaM2: 9.49,
    bedrooms: 3,
    bathrooms: 2,
    halfBathrooms: 1,
    parkingSpaces: 2,
    floorLabel: {
      es: 'Piso 18',
      en: '18th Floor',
    },
    condition: {
      es: 'Excelente',
      en: 'Excellent',
    },
    furnished: false,
    advisorLabel: 'Ametría Inmobiliaria',
    featuredCatyListing: false,
    summary: {
      es: 'Departamento en renta en el piso 18 de Torre La Nube, Arboleda. Suma 175.22 m² totales (165.73 m² interiores y 9.49 m² de terraza privada), 3 recámaras, 2 baños completos, medio baño de visitas y 2 cajones de estacionamiento con mantenimiento incluido.',
      en: '18th-floor residence for lease at Torre La Nube in Arboleda. Offers 175.22 m² total (165.73 m² interior plus 9.49 m² private terrace), 3 bedrooms, 2 full bathrooms, powder room, and 2 parking spaces with building maintenance included.',
    },
    highlights: {
      es: [
        '165.73 m² interiores + 9.49 m² de terraza en piso 18',
        '3 recámaras, 2 baños completos y medio baño de visitas',
        'Cuota de mantenimiento incluida en la renta mensual',
        '2 cajones de estacionamiento y acceso a Casa Club Arboleda',
      ],
      en: [
        '165.73 m² interior + 9.49 m² terrace on the 18th floor',
        '3 bedrooms, 2 full bathrooms, and guest powder room',
        'HOA maintenance included in monthly lease',
        '2 parking spaces with full Arboleda Clubhouse access',
      ],
    },
    amenities: {
      es: [
        'Casa Club Arboleda',
        'Alberca y áreas verdes',
        'Gimnasio',
        'Seguridad 24/7',
      ],
      en: [
        'Arboleda Clubhouse',
        'Pool & landscaped park',
        'Fitness studio',
        '24/7 security',
      ],
    },
    photos: [
      '/assets/listings/torre-la-nube-renta/01.webp',
      '/assets/listings/torre-la-nube-renta/02.webp',
      '/assets/listings/torre-la-nube-renta/03.webp',
      '/assets/listings/torre-la-nube-renta/04.webp',
      '/assets/listings/torre-la-nube-renta/05.webp',
      '/assets/listings/torre-la-nube-renta/06.webp',
    ],
    hasVerifiedFloorPlan: false,
    walkthroughVideoUrl: 'https://github.com/amoraleserhard/caty-erhard-map/releases/download/walkthroughs-v1/torre-la-nube-renta.mp4',
    walkthroughStops: [
      {
        image: '/assets/listings/torre-la-nube-renta/01.webp',
        caption: { es: 'Área social en piso 18 con terraza privada', en: '18th-floor living space with private terrace' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-la-nube-renta/03.webp',
        caption: { es: 'Cocina y comedor integrados', en: 'Integrated kitchen and dining space' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/torre-la-nube-renta/05.webp',
        caption: { es: 'Recámaras y acabados contemporáneos', en: 'Bedrooms and contemporary finishes' },
        durationMs: 5500,
      },
    ],
    sourceUrl: 'https://www.ametria.mx/property/departamento-en-renta-torre-la-nube',
  },
  {
    id: 'punto-central-430-venta',
    ebId: 'EB-NK1028',
    towerId: 'punto-central',
    operation: 'sale',
    priceMxn: 39611733,
    priceDisplay: {
      es: '$39,611,733 MXN',
      en: '$39,611,733 MXN',
    },
    title: {
      es: 'Residencia de Piso Completo · Punto Central',
      en: 'Full-Floor Residence · Punto Central',
    },
    subtitle: {
      es: '430 m² en venta · Un departamento por piso · Terrazas panorámicas',
      en: '430 m² for sale · One residence per floor · Panoramic terraces',
    },
    zone: 'Punto Central, San Pedro Garza García, N.L.',
    totalAreaM2: 430,
    bedrooms: 3,
    bathrooms: 3,
    halfBathrooms: 1,
    parkingSpaces: 3,
    floorLabel: {
      es: 'Piso Completo',
      en: 'Full Floor',
    },
    condition: {
      es: 'A estrenar · Preventa',
      en: 'Brand new · Pre-sale',
    },
    furnished: false,
    advisorLabel: 'Ametría Inmobiliaria',
    featuredCatyListing: false,
    summary: {
      es: 'Residencia de 430 m² en el conjunto de tres torres residenciales de Punto Central, con un solo departamento por piso, amplias terrazas y vistas panorámicas a la Sierra Madre. Se entrega terminada y equipada, con 3 recámaras, 3 baños completos, medio baño, cuarto de servicio y 3 estacionamientos.',
      en: '430 m² residence within the three-tower residential enclave at Punto Central, offering a single residence per floor, generous terraces, and Sierra Madre outlooks. Delivered finished and equipped with 3 bedrooms, 3 full baths, powder room, staff quarters, and 3 parking spaces.',
    },
    highlights: {
      es: [
        '430 m² de piso completo con privacidad absoluta',
        '3 recámaras con baño, medio baño de visitas y cuarto de servicio',
        'Simulador de golf, alberca, salón de té y terraza grill',
        'A pasos de la zona gastronómica y comercial de Arboleda',
      ],
      en: [
        '430 m² full-floor layout for quiet privacy',
        '3 en-suite bedrooms, powder room, and staff quarters',
        'Golf simulator, pool, tea lounge, and grill terrace',
        'Steps from the dining and retail promenade at Arboleda',
      ],
    },
    amenities: {
      es: [
        'Simulador de golf',
        'Alberca y gimnasio',
        'Salón de té y multiusos',
        'Terraza grill y área de mascotas',
        'Seguridad 24/7',
      ],
      en: [
        'Golf simulator',
        'Pool & fitness center',
        'Tea salon & multipurpose room',
        'Grill terrace & pet area',
        '24/7 security',
      ],
    },
    photos: [
      '/assets/listings/punto-central-430-venta/01.webp',
      '/assets/listings/punto-central-430-venta/02.webp',
      '/assets/listings/punto-central-430-venta/03.webp',
      '/assets/listings/punto-central-430-venta/04.webp',
      '/assets/listings/punto-central-430-venta/05.webp',
      '/assets/listings/punto-central-430-venta/06.webp',
    ],
    hasVerifiedFloorPlan: false,
    walkthroughVideoUrl: 'https://github.com/amoraleserhard/caty-erhard-map/releases/download/walkthroughs-v1/punto-central-430-venta.mp4',
    walkthroughStops: [
      {
        image: '/assets/listings/punto-central-430-venta/01.webp',
        caption: { es: 'Residencia de piso completo en Punto Central', en: 'Full-floor residence at Punto Central' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/punto-central-430-venta/03.webp',
        caption: { es: 'Terrazas y vistas hacia la Sierra Madre', en: 'Terraces and views toward the Sierra Madre' },
        durationMs: 5500,
      },
      {
        image: '/assets/listings/punto-central-430-venta/05.webp',
        caption: { es: 'Amenidades y espacios sociales del conjunto', en: 'Complex amenities and social spaces' },
        durationMs: 5500,
      },
    ],
    sourceUrl: 'https://www.ametria.mx/property/departamentos-de-lujo-en-san-pedro-punto-central',
  },
];

/**
 * Additional single-family residences directly represented by Caty Erhard in San Pedro Garza García.
 * Shown discreetly in the portfolio without pinning private street addresses on the 3D map.
 */
export const SAN_PEDRO_HOUSES: CuratedHouseListing[] = [
  {
    id: 'casa-palo-blanco',
    ebId: 'EB-XM5383',
    zone: 'Palo Blanco · San Pedro Garza García',
    priceMxn: 45100000,
    priceDisplay: {
      es: '$45,100,000 MXN',
      en: '$45,100,000 MXN',
    },
    title: {
      es: 'Residencia Llave en Mano en Palo Blanco',
      en: 'Turnkey Residence in Palo Blanco',
    },
    subtitle: {
      es: '770 m² construcción · 550 m² terreno · Alberca y jardín · 4 recámaras',
      en: '770 m² built · 550 m² lot · Pool & garden · 4 bedrooms',
    },
    constructionM2: 770,
    lotM2: 550,
    bedrooms: 4,
    bathrooms: 5,
    halfBathrooms: 1,
    parkingSpaces: 3,
    advisorLabel: 'Caty Erhard · Ametría Inmobiliaria',
    featuredCatyListing: true,
    summary: {
      es: 'Casa de dos plantas con entrada de doble altura, techos libres de 3.20 m, doble sala y comedor con cava, alberca, jardín, oficina, cuarto de juegos, gimnasio y 4 recámaras con baño y vestidor. Carpintería de encino y equipamiento integral.',
      en: 'Two-story turnkey home featuring a double-height foyer, 3.20 m clear ceilings, dual living-dining with wine cellar, pool, landscaped garden, private study, game room, gym, and 4 en-suite bedrooms with walk-in closets.',
    },
    photos: [
      '/assets/listings/casa-palo-blanco/01.webp',
      '/assets/listings/casa-palo-blanco/02.webp',
      '/assets/listings/casa-palo-blanco/03.webp',
      '/assets/listings/casa-palo-blanco/04.webp',
      '/assets/listings/casa-palo-blanco/05.webp',
      '/assets/listings/casa-palo-blanco/06.webp',
    ],
    walkthroughVideoUrl: 'https://github.com/amoraleserhard/caty-erhard-map/releases/download/walkthroughs-v1/casa-palo-blanco.mp4',
    sourceUrl: 'https://www.ametria.mx/property/casa-en-venta-palo-blanco-a1361da4-126e-43a2-a62a-026191497f27',
  },
  {
    id: 'casa-olinala',
    ebId: 'EB-XP0221',
    zone: 'Olinalá · San Pedro Garza García',
    priceMxn: 32000000,
    priceDisplay: {
      es: '$32,000,000 MXN',
      en: '$32,000,000 MXN',
    },
    title: {
      es: 'Residencia Rodeada de Naturaleza en Olinalá',
      en: 'Mountain-Side Residence in Olinalá',
    },
    subtitle: {
      es: '900 m² construcción · 1,444 m² terreno · 80 m de frente · 4 recámaras',
      en: '900 m² built · 1,444 m² lot · 80 m frontage · 4 bedrooms',
    },
    constructionM2: 900,
    lotM2: 1444,
    bedrooms: 4,
    bathrooms: 6,
    halfBathrooms: 2,
    parkingSpaces: 8,
    advisorLabel: 'Caty Erhard · Ametría Inmobiliaria',
    featuredCatyListing: true,
    summary: {
      es: 'Residencia en fraccionamiento privado con vigilancia 24/7 y 80 metros de frente rodeados de vegetación. Pisos de mármol, sala a doble altura con bar, biblioteca, cuarto de juegos independiente, paneles solares y cochera para 8 autos.',
      en: 'Private gated residence surrounded by mature mountain foliage with 80 m of frontage. Marble flooring, double-height living room with bar, library, independent game pavilion, solar panels, and parking for 8 vehicles.',
    },
    photos: [
      '/assets/listings/casa-olinala/01.webp',
      '/assets/listings/casa-olinala/02.webp',
      '/assets/listings/casa-olinala/03.webp',
      '/assets/listings/casa-olinala/04.webp',
      '/assets/listings/casa-olinala/05.webp',
      '/assets/listings/casa-olinala/06.webp',
    ],
    walkthroughVideoUrl: 'https://github.com/amoraleserhard/caty-erhard-map/releases/download/walkthroughs-v1/casa-olinala.mp4',
    sourceUrl: 'https://www.ametria.mx/property/casa-en-venta-olinala-1a9c1b7d-748b-4103-acf9-c0d3c886cae4',
  },
];

export function getListingsForTower(towerId: TowerId): PropertyListing[] {
  return LISTINGS.filter((l) => l.towerId === towerId);
}
