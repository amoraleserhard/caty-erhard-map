import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, Building2, ChevronLeft, ChevronRight, MessageCircle, Play, X } from 'lucide-react';
import { CATY_CONTACT, CuratedHouseListing, SAN_PEDRO_HOUSES } from '../../data/listings';
import { zones } from '../../data/sanPedroZones';
import type { AmetriaListing } from '../scene/AmetriaListingsLayer3D';

interface Props {
  property: AmetriaListing;
  visitorName: string;
  onClose: () => void;
  onVideo: (house: CuratedHouseListing) => void;
}

const roundButton = 'grid size-10 place-items-center rounded-full bg-[#F7F3EC] text-[#1F2A44] shadow-md hover:bg-[#E6D9C6]';

export function AmetriaPropertyModal({ property, visitorName, onClose, onVideo }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const { photos, title, colonia, priceDisplay, ebId, zoneId, isCaty } = property;
  const house = SAN_PEDRO_HOUSES.find(item => item.id === property.houseId);
  const zone = zones.find(item => item.zone === zoneId);
  const message = `Hola, Caty. ${visitorName ? `Soy ${visitorName}. ` : ''}Me interesa ${title} en ${colonia} (${priceDisplay}). ¿Sigue disponible?`;
  const stats = [
    ['Recámaras', property.bedrooms],
    ['Baños', property.bathrooms],
    ['Construcción', property.constructionM2, ' m²'],
    ['Terreno', property.landM2, ' m²'],
  ] as const;

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  function move(delta: number) {
    setIndex(current => (current + delta + photos.length) % photos.length);
  }

  return (
    <dialog ref={dialog} lang="es-MX" aria-labelledby="property-title" onCancel={onClose}
      className="m-auto max-h-[92dvh] w-[min(94vw,510px)] overflow-y-auto overscroll-contain rounded-2xl bg-[#F7F3EC] text-[#2E2A27] shadow-xl backdrop:bg-[#1F2A44]/55 md:mr-[4vw]">
      <div className="relative bg-[#1F2A44] text-[#F7F3EC]">
        <button type="button" aria-label="Cerrar ficha" onClick={onClose} className={`absolute top-3 right-3 z-10 ${roundButton}`}><X /></button>
        {photos.length ? (
          <>
            <img src={import.meta.env.BASE_URL + photos[index].replace(/^\/+/, '')}
              alt={`${title} · Foto ${index + 1}`} className="h-[min(30dvh,285px)] w-full object-cover" />
            {photos.length > 1 && (
              <div className="absolute inset-x-3 bottom-3 flex items-center justify-between">
                <button type="button" aria-label="Foto anterior" onClick={() => move(-1)} className={roundButton}><ChevronLeft /></button>
                <span aria-live="polite" className="rounded-full bg-[#1F2A44] px-3 py-1 text-sm">{index + 1} / {photos.length}</span>
                <button type="button" aria-label="Foto siguiente" onClick={() => move(1)} className={roundButton}><ChevronRight /></button>
              </div>
            )}
          </>
        ) : (
          <div className="flex items-center gap-4 border-b border-[#A88B5C] p-6">
            <Building2 size={48} strokeWidth={1} aria-hidden="true" />
            <span className="font-semibold tracking-wide">{property.propertyType}</span>
          </div>
        )}
      </div>
      <div className="space-y-4 p-5 sm:p-6">
        <div className="text-sm text-[#1F2A44]">
          <p className="mb-2 font-semibold">{isCaty ? 'Caty Erhard · AMETRÍA' : 'Caty Erhard · Catálogo AMETRÍA'}</p>
          <p>{property.operation === 'rent' ? 'Renta' : 'Venta'} · Zona {zoneId} · {zone?.shortName}</p>
        </div>
        <div>
          <h2 id="property-title" className="text-2xl leading-tight font-semibold text-[#1F2A44]">{title}</h2>
          <p className="mt-1 text-sm">{colonia}{ebId && ` · ${ebId}`}</p>
          <p className="mt-3 text-xl font-semibold text-[#1F2A44]">{priceDisplay}</p>
        </div>
        {stats.some(([, value]) => value != null) && (
          <dl className="flex flex-wrap gap-4 border-y border-[#E6D9C6] py-3">
            {stats.map(([label, value, suffix]) => value != null && (
              <div key={label}><dt className="text-xs">{label}</dt><dd className="font-semibold">{value.toLocaleString('es-MX')}{suffix}</dd></div>
            ))}
          </dl>
        )}
        <p className="text-[15px] leading-relaxed">{property.summary}</p>
        <a className="flex items-center justify-center gap-2 rounded-lg bg-[#1F2A44] px-3 py-3 text-center font-semibold text-[#F7F3EC] hover:bg-[#2E2A27]"
          href={`https://wa.me/${CATY_CONTACT.whatsappDigits}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">
          <MessageCircle size={19} /> Preguntar a Caty por WhatsApp
        </a>
        <div className="flex flex-wrap justify-center gap-4 text-sm font-semibold text-[#1F2A44]">
          <a href={property.sourceUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 hover:underline">
            Ver ficha en AMETRÍA <ArrowUpRight size={16} />
          </a>
          {house?.walkthroughVideoUrl && (
            <button type="button" className="flex items-center gap-1 hover:underline" onClick={() => onVideo(house)}>
              <Play size={16} /> Ver recorrido en video
            </button>
          )}
        </div>
        <p className="text-center text-xs leading-relaxed">Ubicación de referencia por discreción · Inventario sujeto a disponibilidad</p>
      </div>
    </dialog>
  );
}
