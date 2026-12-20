import { APARTMENTS } from './buildingShowcases';
import { Language } from './listings';
import { Vec3 } from '../types/scene';

export interface Tour3DPhotoRef {
  url: string;
  conceptual?: boolean;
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

export const LISTING_TOURS_3D: Record<string, ListingTour3DConfig> = Object.fromEntries(
  Object.values(APARTMENTS).map(({ listing, modelUrl, width, depth, rooms }) => {
    const span = Math.max(width, depth);
    const overview: Tour3DStop = {
      id: 'panorama',
      label: { es: 'Vista general de la maqueta', en: 'Model overview' },
      shortLabel: { es: 'General', en: 'Overview' },
      description: {
        es: 'Explora la distribución propuesta y compárala con las imágenes de la ficha.',
        en: 'Explore the suggested layout and compare it with the listing images.',
      },
      cameraPosition: [span * .57, span * 1.08, span * .94],
      cameraTarget: [0, .8, 0], hotspotPosition: [0, 1.6, 0], showHotspot: false,
      photo: { url: rooms[0].photoUrl, caption: rooms[0].photoCaption, conceptual: rooms[0].provenance === 'prototype' },
    };
    const stops: Tour3DStop[] = rooms.map(room => ({
      ...room, showHotspot: true, cameraPosition: room.fpPosition, cameraTarget: room.fpTarget,
      photo: { url: room.photoUrl, caption: room.photoCaption, conceptual: room.provenance === 'prototype' },
    }));
    return [listing.id, {
      listingId: listing.id, modelUrl, revealStartPosition: [span, span * 1.5, span * 1.4],
      revealStartTarget: overview.cameraTarget, stops: [overview, ...stops],
    } satisfies ListingTour3DConfig];
  })
);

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
