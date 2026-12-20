import type { Vec3 } from '../types/scene';
import { HERO_TOWERS, LISTINGS, type LocalizedText, type PropertyListing, type TowerId } from './listings';
import { SHOWCASE_ROOMS, type RoomMedia } from './omnyaShowcase';
import plans from './apartmentPlans.json';

export type ApartmentId = keyof typeof plans;

export interface Room extends RoomMedia {
  hotspotPosition: Vec3;
  fpPosition: Vec3;
  fpTarget: Vec3;
}

export interface TowerMount {
  /** Top of the highest actual mesh, in map units. The local slab starts at -0.42 m. */
  center: [number, number];
  roof: number;
  deck: number;
  shaft: [number, number];
  base: number;
  yaw: number;
  exterior: Vec3;
}

export interface UnitShowcase {
  listing: PropertyListing;
  modelUrl: string;
  width: number;
  depth: number;
  ceiling: number;
  lights: number[][];
  polish: { x: number; z: number; width: number; depth: number; gloss: number };
  rooms: Room[];
  floor?: number;
  mount: TowerMount;
  scale: number;
  origin: Vec3;
}

// Measured after Meshopt decode and node transforms. Dana and La Nube are
// submeshes of modern-corridor-2026. Punto Central uses the tall eastern wing,
// not the centre of the three-wing bounding box. Roof = top of plant/parapet,
// deck = solid slab below it. The inset skirt bridges only this service space.
export const TOWER_MOUNTS: Record<TowerId, TowerMount> = {
  'torre-arbol': {
    center: [-16.36, 46.54], roof: 27.22, deck: 26.99, shaft: [6.49, 8.61], base: .82,
    yaw: -Math.PI / 2, exterior: [-45.5, 25, 15.2],
  },
  'torre-dana': {
    center: [-25, 10], roof: 20.4969, deck: 20.39, shaft: [5.16, 6.13], base: .1,
    yaw: -Math.PI / 2, exterior: [-48.1, 20.6, -13.6],
  },
  'torre-la-nube': {
    center: [-11, 24], roof: 26.2522, deck: 25.79, shaft: [5.34, 7.26], base: .25,
    yaw: -Math.PI / 2, exterior: [-43, 24.9, 5.6],
  },
  'torre-dahlia': {
    center: [-46.82, 41.15], roof: 11.95, deck: 11.26, shaft: [7.5, 6.74], base: .35,
    yaw: 0, exterior: [-61.8, 13.8, 28.7],
  },
  'punto-central': {
    center: [-28.95, 64.43], roof: 18.9499, deck: 18.49, shaft: [6.22, 4.02], base: 1.35,
    yaw: .155, exterior: [-12.8, 18.6, 87.9],
  },
};

const floorNumbers: Partial<Record<ApartmentId, number>> = {
  'torre-arbol-penthouse': 36, 'torre-dana-caty': 9, 'torre-dana-47': 20,
  'torre-la-nube-venta': 1, 'torre-la-nube-renta': 18, 'punto-central-218': 4,
};
const pair = (es: string, en: string): LocalizedText => ({ es, en });
const short: Record<string, LocalizedText> = {
  vestibulo: pair('Elevador', 'Elevator'), cocina: pair('Cocina', 'Kitchen'),
  sala: pair('Sala', 'Living'), terraza: pair('Terraza', 'Terrace'),
  recamara: pair('Recámara', 'Bedroom'), bano: pair('Baño', 'Bath'),
  amenidades: pair('Lounge', 'Lounge'), doble: pair('Doble', 'Twin'),
  comedor: pair('Comedor', 'Dining'), jardin: pair('Jardín', 'Garden'),
  vestidor: pair('Vestidor', 'Dressing'), bar: pair('Bar', 'Bar'),
  visitas: pair('Visitas', 'Guest'), club: pair('Club', 'Club'),
};

type RoomCopy = [es: string, en: string, esDetail: string, enDetail: string];
type RoomDescriptions = {
  [I in ApartmentId]: { [K in keyof (typeof plans)[I]['rooms']]: RoomCopy }
};

// Furnishing, visual orientation and the rooftop stage are illustrative.
// Ancillary photos are labelled independently from the private rooms.
const descriptions: RoomDescriptions = {
  'torre-arbol-penthouse': {
    vestibulo: ['Vestíbulo con elevador directo', 'Private elevator lobby', 'Dos puertas frente a frente y luz al fondo del pasillo.', 'Facing elevator doors and daylight at the end of the hall.'],
    cocina: ['Cocina y barra central', 'Kitchen and central island', 'Cuarzo claro, madera y mármol oscuro junto al ventanal.', 'Pale quartz, warm wood and dark marble by the windows.'],
    sala: ['Sala y comedor panorámico', 'Panoramic living and dining', 'El cristal en esquina abre la sala hacia la sierra.', 'Corner glazing opens the living space to the mountains.'],
    terraza: ['Terraza pergolada', 'Pergola terrace', 'Jardineras y una pérgola enmarcan la vista de San Pedro.', 'Planters and a slatted canopy frame the San Pedro skyline.'],
    recamara: ['Recámara principal', 'Primary bedroom', 'Piso de madera oscura y luz lateral. Mobiliario propuesto.', 'Dark wood flooring and side light with suggested furnishings.'],
    bano: ['Baño con tina panorámica', 'Bath with a view', 'Tina junto al ventanal y cubierta de piedra clara.', 'A window-side tub and pale stone vanity.'],
    amenidades: ['Lounge de Arboleda', 'Arboleda lounge', 'Área común del club. Se muestra junto al departamento como referencia.', 'Shared clubhouse space shown alongside the apartment for reference.'],
  },
  'torre-dana-caty': {
    sala: ['Sala en esquina', 'Corner living room', 'Sofá modular y dos frentes de cristal junto al balcón.', 'A sectional sofa and two glazed walls by the balcony.'],
    comedor: ['Comedor y cocina abierta', 'Dining and open kitchen', 'Cubierta oscura y gabinetes de madera en un espacio integrado.', 'Dark stone and warm cabinetry in one open space.'],
    doble: ['Recámara con dos camas', 'Twin bedroom', 'Dos camas individuales y clóset de madera clara.', 'Twin beds and light wood storage.'],
    recamara: ['Recámara principal', 'Primary bedroom', 'Dos lámparas de lectura y luz natural desde el balcón.', 'A pair of reading lamps and daylight from the balcony.'],
  },
  'torre-dana-47': {
    recamara: ['Recámara y escritorio', 'Bedroom and desk', 'Una estación de trabajo junto al ventanal de la suite.', 'A small workspace beside the suite window.'],
    bano: ['Baño con regadera', 'Walk-in shower', 'Piedra clara, cristal y un lavabo suspendido.', 'Pale tile, a glass screen and a floating vanity.'],
    cocina: ['Cocina lineal', 'Galley kitchen', 'Madera natural y gabinetes superiores en gris grafito.', 'Natural wood and graphite upper cabinets.'],
    sala: ['Sala de la suite', 'Suite lounge', 'Muro acanalado y mueble bajo para la televisión.', 'A fluted wall and a low media console.'],
  },
  'torre-la-nube-venta': {
    terraza: ['Terraza del primer nivel', 'First-level terrace', 'La terraza real está a nivel del jardín. La maqueta se muestra sobre la torre.', 'The actual terrace is at garden level. The model sits on the roof.'],
    sala: ['Sala frente al parque', 'Park-facing living room', 'Cristales amplios, obras de color y piso de madera.', 'Wide windows, colorful artwork and timber floors.'],
    comedor: ['Comedor circular', 'Round dining table', 'Mesa oscura junto a las puertas de la terraza.', 'A dark round table beside the terrace doors.'],
    jardin: ['Sala de jardín', 'Garden seating', 'Jardineras y una zona de estar al aire libre en el primer nivel.', 'An outdoor sitting area among planters on the first level.'],
  },
  'torre-la-nube-renta': {
    sala: ['Sala con balcón', 'Living room and balcony', 'Piso claro y puertas corredizas. La ambientación es ilustrativa.', 'Pale floors and sliding doors with suggested furnishings.'],
    recamara: ['Recámara con vista', 'Bedroom with a view', 'Almacenamiento integrado y un ventanal hacia la sierra.', 'Built-in storage and a wide mountain-facing window.'],
    cocina: ['Cocina con isla', 'Island kitchen', 'Tres luces colgantes sobre la barra de madera clara.', 'Three pendants above the pale timber island.'],
  },
  'torre-dahlia': {
    sala: ['Sala y librero iluminado', 'Living room and lit shelving', 'Madera oscura, nichos iluminados y sofá en tonos claros.', 'Dark timber, lit niches and a light upholstered sofa.'],
    comedor: ['Comedor junto al ventanal', 'Dining by the window', 'Mesa redonda y luminarias suspendidas sobre mármol oscuro.', 'A round table and pendants over dark marble.'],
    bar: ['Bar integrado', 'Built-in bar', 'Cubierta oscura y repisas con luz indirecta.', 'A dark counter with softly lit shelves.'],
    cocina: ['Cocina y barra de cuarzo', 'Kitchen and quartz island', 'Isla clara en contraste con el piso de piedra veteada.', 'A pale island set against a veined stone floor.'],
    recamara: ['Recámara principal', 'Primary bedroom', 'Luz perimetral y cortinas de piso a techo.', 'Cove lighting and full-height drapes.'],
    bano: ['Baño principal', 'Primary bath', 'Espejo iluminado y cubierta con dos lavabos.', 'A backlit mirror and twin basins.'],
    vestidor: ['Vestidor de madera', 'Wood-lined dressing room', 'Cajones y espacios abiertos con luz integrada.', 'Drawers and open shelves with built-in lighting.'],
    visitas: ['Recámara secundaria', 'Second bedroom', 'Cabecera tapizada y dos luminarias colgantes.', 'An upholstered headboard and twin pendants.'],
  },
  'punto-central-ventum': {
    sala: ['Sala de piso completo', 'Full-floor living space', 'Piso de madera y acceso directo a la terraza.', 'Timber flooring and direct terrace access.'],
    cocina: ['Cocina con isla de cuarzo', 'Quartz island kitchen', 'Gabinetes de madera a lo largo de la cubierta blanca.', 'Timber cabinets run the length of the white countertop.'],
    recamara: ['Recámara principal', 'Primary bedroom', 'La madera continúa desde el área social hasta la suite.', 'Wood flooring continues from the living space into the suite.'],
    vestidor: ['Vestidor de la suite', 'Suite dressing room', 'Cajonería a medida y repisas de madera iluminadas.', 'Fitted drawers and illuminated timber shelving.'],
    terraza: ['Balcón de Ventum', 'Ventum balcony', 'Vista de los edificios de Punto Central y la sierra.', 'An outlook across Punto Central toward the mountains.'],
    club: ['Club de Punto Central', 'Punto Central club', 'Áreas comunes del conjunto, mostradas como referencia.', 'Shared spaces in the complex, shown here for reference.'],
  },
  'punto-central-430-venta': {
    sala: ['Sala panorámica', 'Panoramic living room', 'Propuesta de preventa con ventanales y tonos verdes.', 'A pre-sale design with wide windows and green accents.'],
    cocina: ['Cocina y barra de piedra', 'Stone island kitchen', 'Propuesta de cocina abierta con gabinetes de madera.', 'An open kitchen concept with timber cabinetry.'],
    comedor: ['Comedor y área social', 'Dining and social space', 'La galería incluye el concepto de las áreas comunes del proyecto.', 'The gallery includes designs for the shared facilities.'],
    terraza: ['Terraza panorámica', 'Panoramic terrace', 'Orientación ilustrativa y vistas del conjunto en preventa.', 'Illustrative orientation and views of the proposed development.'],
  },
  'punto-central-218': {
    sala: ['Sala con vista al patio', 'Courtyard living room', 'Sofá en escuadra y ventanales frente al patio central.', 'Sectional seating and glazing facing the central court.'],
    terraza: ['Terraza del cuarto piso', 'Fourth-floor terrace', 'La galería muestra el patio y la alberca común.', 'The gallery shows the courtyard and shared pool.'],
    recamara: ['Recámara con piso de madera', 'Wood-floored bedroom', 'Madera cálida en el piso y la cabecera.', 'Warm wood finishes on the floor and headboard.'],
    comedor: ['Comedor longitudinal', 'Dining gallery', 'Mesa para seis con luz natural al fondo.', 'A table for six with daylight beyond.'],
  },
};

const extras: Partial<Record<ApartmentId, Record<number, LocalizedText>>> = {
  'torre-arbol-penthouse': {
    4: pair('Recepción de la torre', 'Tower reception'), 5: pair('Vista sobre Arboleda', 'View across Arboleda'),
    8: pair('Pasillo de la zona privada', 'Bedroom corridor'), 10: pair('Billar del club', 'Club billiards room'),
    12: pair('Bar del club', 'Club bar'),
  },
  'torre-dana-47': { 6: pair('Concepto de la alberca común', 'Shared pool concept') },
  'punto-central-ventum': {
    1: pair('Fachada del conjunto', 'Building exterior'), 2: pair('Vestíbulo común', 'Shared lobby'),
    4: pair('Salón del club', 'Club lounge'), 5: pair('Sala de juntas', 'Meeting room'),
    6: pair('Alberca común', 'Shared pool'), 10: pair('Acceso al vestidor', 'Dressing room entry'),
  },
  'punto-central-430-venta': {
    2: pair('Vista exterior del proyecto', 'Exterior concept'), 3: pair('Fachada propuesta', 'Proposed facade'),
    5: pair('Salón común del proyecto', 'Proposed club lounge'), 6: pair('Gimnasio del conjunto', 'Shared fitness room'),
  },
  'punto-central-218': { 2: pair('Patio central', 'Central courtyard'), 3: pair('Alberca común', 'Shared pool') },
};

function unitFor(listing: PropertyListing): UnitShowcase {
  const id = listing.id as ApartmentId;
  const plan = plans[id];
  const { width, depth, ceiling, lights, polish } = plan;
  const mount = TOWER_MOUNTS[listing.towerId];
  const [w, d] = mount.shaft;
  const rotated = mount.yaw === -Math.PI / 2;
  const scale = Math.min(.47, (rotated ? d : w) / (width + .25), (rotated ? w : d) / (depth + .25));
  const [x, z] = mount.center;
  const origin: Vec3 = [x, mount.roof + .42 * scale, z];
  const rooms = Object.entries(plan.rooms).map(([key, coords], i): Room => {
    const [es, en, esDetail, enDetail] = (descriptions[id] as Record<string, RoomCopy>)[key];
    const label = pair(es, en);
    const animation = id === 'torre-arbol-penthouse' ? SHOWCASE_ROOMS.find(r => r.id === key) : null;
    const [main, ...extraPhotos] = coords.photos.map((n: number) => ({
      url: `/assets/listings/${id}/${String(n).padStart(2, '0')}.webp`,
      caption: extras[id]?.[n] ?? label,
      conceptual: id === 'punto-central-430-venta' || (id === 'torre-dana-47' && n === 6),
    }));
    return {
      id: key, badge: String(i + 1).padStart(2, '0'), label, shortLabel: short[key],
      description: pair(esDetail, enDetail), photoUrl: main.url, photoCaption: main.caption, extraPhotos,
      provenance: main.conceptual ? 'prototype' : animation?.videoUrl ? 'animated-from-real' : 'real-photo',
      videoUrl: animation?.videoUrl, videoStartSec: animation?.videoStartSec,
      hotspotPosition: coords.hotspotPosition as Vec3, fpPosition: coords.fpPosition as Vec3,
      fpTarget: coords.fpTarget as Vec3,
    };
  });
  return { listing, modelUrl: `models/${id}-3d.glb`, width, depth, ceiling, lights, polish, rooms,
    floor: floorNumbers[id], mount, origin, scale };
}

export const APARTMENTS: Record<string, UnitShowcase> = Object.fromEntries(
  LISTINGS.filter(item => Object.hasOwn(plans, item.id)).map(item => [item.id, unitFor(item)])
);

export function unitLabel(listing: PropertyListing, lang: 'es' | 'en') {
  if (listing.id === 'punto-central-ventum') return 'Ventum · 430 m²';
  const op = listing.operation === 'rent' ? pair('Renta', 'Rent') : pair('Venta', 'Sale');
  return `${op[lang]} · ${listing.totalAreaM2} m²`;
}

export function floorLabel(unit: UnitShowcase, lang: 'es' | 'en') {
  return unit.floor ? `${lang === 'es' ? 'Nivel' : 'Level'} ${unit.floor}` :
    unit.listing.floorLabel?.[lang] ?? `${unit.listing.totalAreaM2} m²`;
}

export function unitBand(unit: UnitShowcase) {
  const { listing, mount, floor } = unit;
  // Only assign an exact level to a published floor. For unspecified full-floor
  // listings use an illustrative crown band without claiming a unit number.
  const h = (mount.deck - mount.base) / HERO_TOWERS[listing.towerId].levels;
  const y = floor ? mount.base + (floor - .5) * h : mount.deck - h * (listing.operation === 'rent' ? 3.5 : .5);
  return { id: listing.id, y, height: h };
}
