import { useLayoutEffect, useRef } from 'react';
import { ArrowRight, MapPin, Star, X } from 'lucide-react';
import { HERO_TOWERS, LISTINGS, type Language, type PropertyListing } from '../../data/listings';
import { listings } from '../../data/ametriaSanPedroListings.json';
import type { AmetriaListing, PropertyFilter } from '../scene/AmetriaListingsLayer3D';

export type MapProperty = PropertyListing | AmetriaListing;
export type CatalogFilter = PropertyFilter | 'caty';
export const catalog: MapProperty[] = [...LISTINGS, ...listings];

function isCaty(item: MapProperty) {
  return 'towerId' in item ? item.featuredCatyListing : item.isCaty;
}

export function matchesFilter(item: MapProperty, filter: CatalogFilter) {
  return filter === 'caty' ? isCaty(item) : filter === 'all' || item.operation === filter;
}

// The map layer handles operation filters itself. Its projected HTML pins expose
// property IDs and tower names, but it has no advisor or tower filter prop.
export function PropertyPinFilter({ filter }: { filter: CatalogFilter }) {
  if (filter === 'all') return null;
  const hiddenPins = Object.values(HERO_TOWERS)
    .filter(tower => !LISTINGS.some(unit => unit.towerId === tower.id && matchesFilter(unit, filter)))
    .map(tower => `.map-scene button.group[aria-label^="${CSS.escape(tower.name)},"]`);
  if (filter === 'caty') {
    for (const item of listings) {
      if (!item.isCaty) hiddenPins.push(`.map-scene [data-property-id="${CSS.escape(item.id)}"]`);
    }
  }
  return hiddenPins.length ? <style>{`${hiddenPins.join(',')} { display: none; }`}</style> : null;
}

interface Props {
  lang: Language;
  filter: CatalogFilter;
  activeId?: string;
  onFilter: (filter: CatalogFilter) => void;
  onPreview: (item: MapProperty) => void;
  onDetails: (item: MapProperty) => void;
  onClose: () => void;
}

function ArchitecturalPreview({ zone, colonia }: { zone: string; colonia: string }) {
  return (
    <span className="property-sketch" aria-hidden="true">
      <svg viewBox="0 0 310 112" preserveAspectRatio="xMaxYMid slice" fill="none" stroke="currentColor">
        <path d="M96 112V66l68-25 33 14v57M164 41v71M197 55l74-36 46 21M271 19v93M148 112V85l84-26 78 27M232 59v53" />
        <path opacity=".55" d="M107 62v50m13-55v55m13-59v59m14-64v36M164 52l33 13 74-34 39 17M164 63l33 12 74-32 39 17M148 95l84-25 78 27M148 105l84-24 78 27M184 112V76M211 112V66M248 112V65M284 112V77" />
      </svg>
      <span>{zone}</span>
      <strong>{colonia}</strong>
    </span>
  );
}

function catalogPrice(price: string, lang: Language) {
  if (lang === 'es') return price;
  return price.replace(' / mes', ' / month')
    .replace('Consultar · Venta / Renta', 'Ask about sale or rent')
    .replace('Consultar renta (mtto. incluido)', 'Ask for rent incl. maintenance')
    .replace('Consultar renta', 'Rent on request')
    .replace('Consultar preventa', 'Pre-sale price on request')
    .replace('Consultar precio', 'Price on request');
}

export function PropertySidebar({ lang, filter, activeId, onFilter, onPreview, onDetails, onClose }: Props) {
  const es = lang === 'es';
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const toggle = document.getElementById('property-toggle');
    panel.current?.querySelector('button')?.focus({ preventScroll: true });
    return () => toggle?.focus({ preventScroll: true });
  }, []);
  // On a phone, the list gets shorter after selection to reveal the map.
  useLayoutEffect(() => {
    panel.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);
  const sale = es ? 'Venta' : 'Sale';
  const rent = es ? 'Renta' : 'Rent';
  const filters = [
    ['all', `${es ? 'Todas' : 'All'} (${catalog.length})`],
    ['sale', sale],
    ['rent', rent],
    ['caty', 'Caty'],
  ] as const;
  const items = catalog.filter(item => matchesFilter(item, filter));
  return (
    <aside ref={panel} className="property-sidebar" id="property-sidebar" aria-labelledby="property-heading">
      <header>
        <h2 id="property-heading" aria-live="polite">
          {es ? 'Propiedades' : 'Properties'} <span>({items.length})</span>
        </h2>
        <button type="button" onClick={onClose} aria-label={es ? 'Cerrar propiedades' : 'Close properties'}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="property-filters" role="group" aria-label={es ? 'Filtrar propiedades' : 'Filter properties'}>
        {filters.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => onFilter(id)}>
            {label}
          </button>
        ))}
      </div>
      <ul className="property-results" key={filter}>
        {items.map(item => {
          const tower = 'towerId' in item;
          const title = tower ? item.title[lang] : item.title;
          const price = tower ? item.priceDisplay[lang] : catalogPrice(item.priceDisplay, lang);
          const colonia = tower ? HERO_TOWERS[item.towerId].district : item.colonia;
          // Both tower complexes, Arboleda and Punto Central, are in zone 3.
          const zone = `${es ? 'Zona' : 'Zone'} ${tower ? 3 : item.zoneId}`;
          const area = tower ? item.totalAreaM2 : item.constructionM2 ?? item.landM2;
          const specs = [
            area != null && `${area.toLocaleString(es ? 'es-MX' : 'en-US')} m²`,
            item.bedrooms != null && `${item.bedrooms} ${es ? 'rec.' : 'bd'}`,
          ].filter(Boolean).join(' · ');
          const active = activeId === item.id;
          const photo = item.photos[0];
          return (
            <li className="property-card" key={item.id} data-active={active}>
              <button type="button" className="property-preview" aria-pressed={active}
                onClick={() => active ? onDetails(item) : onPreview(item)}>
                <span className="property-visual">
                  {photo
                    ? <img src={import.meta.env.BASE_URL + photo.replace(/^\/+/, '')} alt="" decoding="async" />
                    : <ArchitecturalPreview zone={zone} colonia={colonia} />}
                  <span className="property-tags">
                    <span>{item.operation === 'sale' ? sale : rent}</span>
                    {isCaty(item) && <span><Star size={12} fill="currentColor" aria-hidden="true" />Caty Erhard</span>}
                  </span>
                </span>
                <span className="property-copy">
                  <strong>{title}</strong>
                  <span className="property-location"><MapPin size={14} aria-hidden="true" />{colonia} · {zone}</span>
                  <b>{price}</b>
                </span>
              </button>
              <div className="property-actions">
                <span>{specs}</span>
                <button type="button" onClick={() => onDetails(item)}>
                  {es ? 'Ver ficha y fotos' : 'Details and photos'} <ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
