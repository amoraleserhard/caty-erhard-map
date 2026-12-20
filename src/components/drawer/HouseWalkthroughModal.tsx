import { useMemo, useState } from 'react';
import type { CuratedHouseListing, Language } from '../../data/listings';
import type { RoomMedia } from '../../data/omnyaShowcase';
import { RoomWalkthroughModal } from '../landing/RoomWalkthroughModal';

interface HouseWalkthroughModalProps {
  house: CuratedHouseListing;
  lang: Language;
  reducedMotion: boolean;
  onClose: () => void;
  onOpenLightbox: (photos: string[], index: number, title: string) => void;
}

// Numbering follows the six individual listing photographs. No addresses,
// inferred geometry or world-space anchors are needed for these photo tours.
const spaces: Record<string, [string, string, string, string][]> = {
  'casa-olinala': [
    ['Fachada', 'Facade', 'Arcos de piedra bajo los árboles', 'Stone arches beneath the trees'],
    ['Jardín', 'Garden', 'Jardín con árboles maduros', 'Garden with mature trees'],
    ['Terraza', 'Deck', 'Terraza de madera junto al jardín', 'Timber deck beside the garden'],
    ['Sala', 'Living', 'Sala con chimenea de piedra', 'Living room with a stone fireplace'],
    ['Comedor', 'Dining', 'Comedor rodeado de ventanas', 'Window-lined dining room'],
    ['Acceso', 'Entry', 'Entrada bajo el arco de piedra', 'Entrance beneath the stone arch'],
  ],
  'casa-palo-blanco': [
    ['Patio', 'Patio', 'Patio arbolado y alberca', 'Tree-shaded patio and pool'],
    ['Sala', 'Living', 'Sala abierta al patio', 'Living room open to the patio'],
    ['Comedor', 'Dining', 'Espacio integrado para comedor', 'Open-plan dining space'],
    ['Acceso', 'Entry', 'Acceso al área social', 'Entrance to the living area'],
    ['Ventanal', 'Window', 'Estancia con vista a los árboles', 'Family room overlooking the trees'],
    ['Alberca', 'Pool', 'Alberca junto al muro de piedra', 'Pool beside a stone wall'],
  ],
};

export function HouseWalkthroughModal({ house, lang, reducedMotion, onOpenLightbox, onClose }: HouseWalkthroughModalProps) {
  const [active, setActive] = useState('01');
  const rooms = useMemo<RoomMedia[]>(() => house.photos.map((url, i) => {
    const badge = String(i + 1).padStart(2, '0');
    const [es, en, title, titleEn] = spaces[house.id][i];
    const label = { es: title, en: titleEn };
    return {
      id: badge, badge, shortLabel: { es, en }, label, photoCaption: label,
      description: { es: 'Arrastra para explorar la foto.', en: 'Drag to explore the photo.' },
      photoUrl: url, provenance: 'real-photo', videoUrl: i === 0 ? house.walkthroughVideoUrl : undefined,
    };
  }), [house]);

  return <RoomWalkthroughModal listing={house} rooms={rooms} lang={lang} activeRoomId={active}
    reducedMotion={reducedMotion} returnLabel={lang === 'es' ? 'Volver' : 'Back'}
    onSelectRoom={setActive} onOpenLightbox={onOpenLightbox} onClose={onClose} />;
}
