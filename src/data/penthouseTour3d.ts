import { Language } from './listings';
import { Vec3 } from '../types/scene';

export interface Tour3DPhotoRef {
  url: string;
  caption: Record<Language, string>;
}

export interface Tour3DStop {
  id: string;
  label: Record<Language, string>;
  shortLabel: Record<Language, string>;
  description: Record<Language, string>;
  cameraPosition: Vec3;
  cameraTarget: Vec3;
  hotspotPosition: Vec3;
  showHotspot: boolean;
  photo: Tour3DPhotoRef;
  extraPhotos?: Tour3DPhotoRef[];
}

export interface ListingTour3DConfig {
  listingId: string;
  modelUrl: string;
  revealStartPosition: Vec3;
  revealStartTarget: Vec3;
  stops: Tour3DStop[];
}

export const LISTING_TOURS_3D: Record<string, ListingTour3DConfig> = {
  'torre-arbol-penthouse': {
    listingId: 'torre-arbol-penthouse',
    modelUrl: 'models/torre-arbol-penthouse-3d.glb',
    revealStartPosition: [25.5, 22.0, 29.0],
    revealStartTarget: [-0.8, 0.4, 0.4],
    stops: [
      {
        id: 'panorama',
        label: {
          es: 'Vista general del concepto',
          en: 'Conceptual overview',
        },
        shortLabel: {
          es: 'General',
          en: 'Overview',
        },
        description: {
          es: 'Maqueta conceptual del penthouse con área social panorámica, terraza con pérgola y zona privada de tres recámaras.',
          en: 'Conceptual penthouse layout with a panoramic social gallery, pergola terrace, and a private three-bedroom wing.',
        },
        cameraPosition: [17.5, 13.8, 20.5],
        cameraTarget: [-0.8, 0.8, 0.4],
        hotspotPosition: [0.0, 3.2, 0.0],
        showHotspot: false,
        photo: {
          url: '/assets/listings/torre-arbol-penthouse/03.webp',
          caption: {
            es: 'Fotografía real: esquina social con vistas abiertas hacia la Sierra Madre y el Club Campestre',
            en: 'Real photo: corner social gallery overlooking the Sierra Madre and Club Campestre',
          },
        },
      },
      {
        id: 'vestibulo',
        label: {
          es: 'Vestíbulo con elevador directo',
          en: 'Direct elevator vestibule',
        },
        shortLabel: {
          es: 'Elevador',
          en: 'Elevator',
        },
        description: {
          es: 'Acceso privado directo desde los elevadores, enmarcado en muros oscuros hacia la galería principal.',
          en: 'Private direct elevator landing framed in dark paneling opening toward the main gallery.',
        },
        cameraPosition: [0.0, 1.72, -8.1],
        cameraTarget: [0.0, 1.32, -3.2],
        hotspotPosition: [0.0, 1.85, -6.5],
        showHotspot: true,
        photo: {
          url: '/assets/listings/torre-arbol-penthouse/06.webp',
          caption: {
            es: 'Fotografía real: vestíbulo privado de elevadores con vista abierta al fondo',
            en: 'Real photo: private elevator vestibule opening toward a full-height window',
          },
        },
      },
      {
        id: 'cocina',
        label: {
          es: 'Cocina y barra central',
          en: 'Kitchen & central island',
        },
        shortLabel: {
          es: 'Cocina',
          en: 'Kitchen',
        },
        description: {
          es: 'Cocina integrada al área social con isla de gran formato, gabinetes en tonos neutros y luz natural de piso a techo.',
          en: 'Open-concept kitchen integrated into the social gallery with a long island, neutral cabinetry, and floor-to-ceiling daylight.',
        },
        cameraPosition: [-4.4, 1.78, 2.55],
        cameraTarget: [-0.35, 1.15, -2.0],
        hotspotPosition: [-1.15, 1.55, -1.45],
        showHotspot: true,
        photo: {
          url: '/assets/listings/torre-arbol-penthouse/01.webp',
          caption: {
            es: 'Fotografía real: cocina con isla central y ventanales panorámicos',
            en: 'Real photo: main kitchen with central island and panoramic glazing',
          },
        },
      },
      {
        id: 'sala',
        label: {
          es: 'Sala y comedor panorámico',
          en: 'Panoramic living & dining',
        },
        shortLabel: {
          es: 'Sala',
          en: 'Living',
        },
        description: {
          es: 'Galería social en esquina rodeada de ventanales con vistas abiertas hacia la Sierra Madre, el Club Campestre y el Cerro de la Silla.',
          en: 'Corner entertaining gallery wrapped in floor-to-ceiling windows facing the Sierra Madre, Club Campestre, and Cerro de la Silla.',
        },
        cameraPosition: [-1.5, 1.82, -0.35],
        cameraTarget: [6.2, 1.28, 3.1],
        hotspotPosition: [5.1, 1.45, 2.2],
        showHotspot: true,
        photo: {
          url: '/assets/listings/torre-arbol-penthouse/03.webp',
          caption: {
            es: 'Fotografía real: ventanal panorámico en esquina desde la galería social',
            en: 'Real photo: wrap-around corner glazing from the social gallery',
          },
        },
        extraPhotos: [
          {
            url: '/assets/listings/torre-arbol-penthouse/05.webp',
            caption: {
              es: 'Fotografía real: vista en altura sobre Arboleda y la Sierra Madre',
              en: 'Real photo: high-floor outlook over Arboleda and the Sierra Madre',
            },
          },
        ],
      },
      {
        id: 'terraza',
        label: {
          es: 'Terraza pergolada',
          en: 'Pergola terrace',
        },
        shortLabel: {
          es: 'Terraza',
          en: 'Terrace',
        },
        description: {
          es: 'Terrazas privadas con pérgola y jardineras perimetrales conectadas al área social mediante puertas corredizas de piso a techo.',
          en: 'Private terraces with a slatted pergola and perimeter planters connected to the social area via floor-to-ceiling sliding doors.',
        },
        cameraPosition: [-1.3, 1.85, 7.25],
        cameraTarget: [7.6, 1.32, 5.2],
        hotspotPosition: [5.4, 1.65, 6.7],
        showHotspot: true,
        photo: {
          url: '/assets/listings/torre-arbol-penthouse/02.webp',
          caption: {
            es: 'Fotografía real: acceso abierto a la terraza pergolada con jardineras',
            en: 'Real photo: open access to the pergola terrace and perimeter planters',
          },
        },
        extraPhotos: [
          {
            url: '/assets/listings/torre-arbol-penthouse/05.webp',
            caption: {
              es: 'Fotografía real: perspectiva exterior hacia Valle del Campestre y las montañas',
              en: 'Real photo: elevated exterior perspective toward Valle del Campestre and the mountains',
            },
          },
        ],
      },
      {
        id: 'recamara',
        label: {
          es: 'Recámara con vista panorámica',
          en: 'Bedroom with skyline view',
        },
        shortLabel: {
          es: 'Recámara',
          en: 'Bedroom',
        },
        description: {
          es: 'Espacio de descanso en la zona privada con piso de madera oscura y ventanal amplio hacia la ciudad.',
          en: 'Private sleeping space with dark wood flooring and a floor-to-ceiling window overlooking the city.',
        },
        cameraPosition: [-6.15, 1.74, 3.55],
        cameraTarget: [-10.4, 1.02, 1.1],
        hotspotPosition: [-9.8, 1.45, 2.95],
        showHotspot: true,
        photo: {
          url: '/assets/listings/torre-arbol-penthouse/07.webp',
          caption: {
            es: 'Fotografía real: recámara con piso de madera oscura y ventanal amplio',
            en: 'Real photo: bedroom with dark wood flooring and floor-to-ceiling window',
          },
        },
      },
      {
        id: 'circulacion',
        label: {
          es: 'Circulación privada',
          en: 'Private suite passage',
        },
        shortLabel: {
          es: 'Pasillo',
          en: 'Passage',
        },
        description: {
          es: 'Circulación interior de la zona privada con doble puerta, piso de madera y entrada de luz natural.',
          en: 'Interior passage in the private wing with double doors, wood flooring, and natural daylight.',
        },
        cameraPosition: [-6.2, 1.72, -1.1],
        cameraTarget: [-9.4, 1.25, -2.5],
        hotspotPosition: [-6.4, 1.55, -2.1],
        showHotspot: true,
        photo: {
          url: '/assets/listings/torre-arbol-penthouse/08.webp',
          caption: {
            es: 'Fotografía real: acceso interior con doble puerta y luz natural',
            en: 'Real photo: interior suite passage with double doors and daylight window',
          },
        },
      },
      {
        id: 'bano',
        label: {
          es: 'Baño con tina panorámica',
          en: 'Bath with panoramic tub',
        },
        shortLabel: {
          es: 'Baño',
          en: 'Bath',
        },
        description: {
          es: 'Tina independiente ubicada junto al ventanal de piso a techo con vista abierta hacia el entorno de Arboleda.',
          en: 'Freestanding soaking tub set beside a floor-to-ceiling window overlooking Arboleda.',
        },
        cameraPosition: [-10.35, 1.62, -3.45],
        cameraTarget: [-11.85, 0.72, -1.95],
        hotspotPosition: [-11.95, 1.45, -3.35],
        showHotspot: true,
        photo: {
          url: '/assets/listings/torre-arbol-penthouse/09.webp',
          caption: {
            es: 'Fotografía real: tina independiente junto al ventanal con vista a la ciudad',
            en: 'Real photo: freestanding soaking tub beside the skyline window',
          },
        },
      },
    ],
  },
};

export function getTour3DForListing(listingId: string): ListingTour3DConfig | undefined {
  return LISTING_TOURS_3D[listingId];
}

// Reference-counted shared GLTF cache owner so unmounting ListingDrawer's 3D tour
// never disposes geometries/textures while TowerShowcaseHero still draws from them,
// and StrictMode double-effects don't prematurely destroy active GPU buffers.
const tour3DAssetRefs = new Map<string, number>();

export function retainTour3DAsset(url: string): void {
  tour3DAssetRefs.set(url, (tour3DAssetRefs.get(url) ?? 0) + 1);
}

export function releaseTour3DAsset(url: string, onLastRelease: () => void): void {
  const next = Math.max(0, (tour3DAssetRefs.get(url) ?? 1) - 1);
  if (next > 0) {
    tour3DAssetRefs.set(url, next);
    return;
  }
  tour3DAssetRefs.delete(url);
  queueMicrotask(() => {
    if ((tour3DAssetRefs.get(url) ?? 0) === 0) {
      onLastRelease();
    }
  });
}
