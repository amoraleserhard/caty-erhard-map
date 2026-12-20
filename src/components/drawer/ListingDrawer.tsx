import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  Check,
  Expand,
  FileDown,
  Link2,
  Mail,
  Phone,
  UserPlus,
  X,
} from 'lucide-react';
import {
  CATY_CONTACT,
  HERO_TOWERS,
  Language,
  PropertyListing,
  TowerId,
  getListingsForTower,
} from '../../data/listings';
import { t } from '../../data/i18n';
import { getTour3DForListing } from '../../data/penthouseTour3d';
import { WalkthroughPlayer } from './WalkthroughPlayer';
import { PenthouseTour3D } from './PenthouseTour3D';
import { PrintableProperty } from '../print/PrintableDossier';
import {
  Currency,
  buildPropertyShareUrl,
  downloadCatyVCard,
  formatCurrencyPrice,
  formatPricePerM2,
} from '../../utils/propertyHelpers';

type DrawerTab = 'overview' | 'tour3d' | 'gallery' | 'walkthrough' | 'floorplan';

interface ListingDrawerProps {
  towerId: TowerId;
  initialUnitId?: string | null;
  lang: Language;
  currency: Currency;
  shortlist: string[];
  onToggleCurrency: (currency: Currency) => void;
  onToggleShortlist: (id: string) => void;
  onUnitChange?: (unitId: string) => void;
  onTour3DActiveChange?: (active: boolean) => void;
  onOpenBuildingShowcase?: (listingId: string) => void;
  onPrintDossier: (item: PrintableProperty) => void;
  onClose: () => void;
  onOpenLightbox: (photos: string[], index: number, title: string) => void;
}

const contactUrl = (message: string) =>
  `https://wa.me/${CATY_CONTACT.whatsappDigits}?text=${encodeURIComponent(message)}`;

function Details({
  listing,
  lang,
  currency,
  isSaved,
  copied,
  onToggleCurrency,
  onToggleShortlist,
  onCopyLink,
  onPrint,
}: {
  listing: PropertyListing;
  lang: Language;
  currency: Currency;
  isSaved: boolean;
  copied: boolean;
  onToggleCurrency: (currency: Currency) => void;
  onToggleShortlist: () => void;
  onCopyLink: () => void;
  onPrint: () => void;
}) {
  const copy = t(lang);
  const tower = HERO_TOWERS[listing.towerId];
  const pricePerM2 = formatPricePerM2(
    listing.priceMxn,
    listing.totalAreaM2,
    listing.operation,
    currency,
    lang
  );
  const specs = [
    [copy.areaLabel, <>{listing.totalAreaM2} <small>m²</small></>],
    [copy.bedroomsLabel, listing.bedrooms],
    [copy.bathroomsLabel, listing.bathrooms + listing.halfBathrooms * 0.5],
    [copy.parkingLabel, listing.parkingSpaces],
  ] as const;

  return (
    <section className="residence-details">
      <div className="sheet-utility-row">
        <div className="sheet-pricing-meta">
          <span className="sheet-ppm2">{pricePerM2}</span>
          <div className="sheet-currency-switch" role="group" aria-label={copy.currencyAria}>
            {(['MXN', 'USD'] as const).map((code) => (
              <button
                key={code}
                type="button"
                aria-pressed={currency === code}
                onClick={() => onToggleCurrency(code)}
              >
                {code}
              </button>
            ))}
          </div>
        </div>
        <div className="sheet-quick-actions">
          <button
            type="button"
            aria-pressed={isSaved}
            onClick={onToggleShortlist}
            title={isSaved ? copy.savedShortlist : copy.saveShortlist}
            aria-label={isSaved ? copy.savedShortlist : copy.saveShortlist}
          >
            <Bookmark size={14} fill={isSaved ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onCopyLink}
            title={copied ? copy.linkCopied : copy.copyLink}
            aria-label={copied ? copy.linkCopied : copy.copyLink}
            data-copied={copied}
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
            <span>{copied ? copy.linkCopied : copy.copyLink}</span>
          </button>
          <button
            type="button"
            onClick={onPrint}
            title={copy.downloadDossier}
            aria-label={copy.downloadDossier}
          >
            <FileDown size={14} aria-hidden="true" />
            <span>{copy.downloadDossier}</span>
          </button>
        </div>
      </div>

      {currency === 'USD' && <p className="sheet-usd-note">{copy.usdRefNote}</p>}

      <p className="eyebrow">
        {listing.featuredCatyListing ? copy.catyDirectBadge : copy.agencyListingBadge}
      </p>
      <h3>{listing.title[lang].replace('Torre ', 'Torre\u00a0').replace(' · ', '\u00a0· ')}</h3>
      <dl className="specs">
        {specs.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p>{listing.summary[lang]}</p>
      <h4 className="eyebrow">{copy.highlightsTitle}</h4>
      <ul className="highlights">
        {listing.highlights[lang].map((item) => <li key={item}>{item}</li>)}
      </ul>
      <h4 className="eyebrow">{copy.amenitiesTitle}</h4>
      <p>{listing.amenities[lang].join(' · ')}</p>
      <h4 className="eyebrow">{tower.complex} · {tower.district}</h4>
      <p>{tower.architectNote[lang]}</p>
      <p className="listing-reference">{listing.condition[lang]} · {copy.listingId} {listing.ebId}</p>
    </section>
  );
}

const withBase = (p: string) => (/^https?:\/\//.test(p) ? p : `${import.meta.env.BASE_URL}${p.replace(/^\/+/, '')}`);

export const ListingDrawer: React.FC<ListingDrawerProps> = ({
  towerId,
  initialUnitId,
  lang,
  currency,
  shortlist,
  onToggleCurrency,
  onToggleShortlist,
  onUnitChange,
  onTour3DActiveChange,
  onOpenBuildingShowcase,
  onPrintDossier,
  onClose,
  onOpenLightbox,
}) => {
  const copy = t(lang);
  const tower = HERO_TOWERS[towerId];
  const units = useMemo(() => getListingsForTower(towerId), [towerId]);
  const initialIndex = initialUnitId
    ? Math.max(0, units.findIndex((u) => u.id === initialUnitId))
    : 0;
  const [unitIndex, setUnitIndex] = useState(initialIndex);
  const [activeTab, setActiveTab] = useState<DrawerTab>('overview');
  const [copied, setCopied] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const copyTimerRef = useRef<number | undefined>(undefined);

  // Sync only when initialUnitId changes externally (e.g., shortlist click or deep link).
  useEffect(() => {
    if (!initialUnitId) return;
    const idx = units.findIndex((u) => u.id === initialUnitId);
    if (idx >= 0) {
      setUnitIndex((curr) => (curr === idx ? curr : idx));
    }
  }, [initialUnitId, units]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const previous = document.activeElement;
    closeButton.current?.focus({ preventScroll: true });
    // The curtain keeps the selected tower mounted. Unmount its player on return home.
    const chrome = closeButton.current?.closest('.map-chrome');
    const observer = new MutationObserver(() => {
      if (chrome?.hasAttribute('inert')) {
        setActiveTab('overview');
      }
    });
    if (chrome) observer.observe(chrome, { attributeFilter: ['inert'] });
    return () => {
      observer.disconnect();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  const listing = units[unitIndex] ?? units[0];
  const tour3dConfig = listing ? getTour3DForListing(listing.id) : undefined;

  useEffect(() => {
    setCopied(false);
    if (activeTab === 'tour3d' && !tour3dConfig) {
      setActiveTab('overview');
    }
  }, [listing?.id, activeTab, tour3dConfig]);

  useEffect(() => {
    const active = activeTab === 'tour3d' && Boolean(tour3dConfig);
    onTour3DActiveChange?.(active);
    return () => {
      onTour3DActiveChange?.(false);
    };
  }, [activeTab, tour3dConfig, onTour3DActiveChange]);

  if (!listing) return null;

  const handleSelectUnit = (index: number) => {
    setUnitIndex(index);
    const chosen = units[index];
    if (chosen && onUnitChange) onUnitChange(chosen.id);
  };

  const title = listing.title[lang];
  const floorPlan = listing.hasVerifiedFloorPlan ? listing.floorPlanUrl : undefined;
  const openPhoto = (index: number) => onOpenLightbox(listing.photos, index, title);
  const formattedPrice = formatCurrencyPrice(listing.priceMxn, listing.operation, currency, lang);
  const isSaved = shortlist.includes(listing.id);

  const handleCopyLink = async () => {
    const shareUrl = buildPropertyShareUrl(listing.id, lang);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt(copy.copyLink, shareUrl);
    }
  };

  const tabs: ReadonlyArray<readonly [DrawerTab, string]> = [
    ['overview', copy.tabOverview],
    ...(tour3dConfig ? ([['tour3d', copy.tabTour3D]] as const) : []),
    ['gallery', copy.tabGallery],
    ['walkthrough', copy.tabWalkthrough],
    ['floorplan', copy.tabFloorPlan],
  ];

  return (
    <aside
      className="property-sheet"
      aria-labelledby="tower-name"
      data-media={activeTab === 'gallery' || activeTab === 'walkthrough' || activeTab === 'tour3d'}
    >
      <header className="sheet-cover">
        <button
          type="button"
          className="cover-photo"
          onClick={() => openPhoto(0)}
          aria-label={copy.viewFullGallery}
          title={copy.viewFullGallery}
        >
          <img key={listing.id} src={withBase(listing.photos[0])} alt={title} />
          <span><Expand size={15} /> 01 / {String(listing.photos.length).padStart(2, '0')}</span>
        </button>
        <button type="button" ref={closeButton} className="sheet-close" onClick={onClose} aria-label={copy.close} title={copy.backToSkyline}>
          <X size={24} />
        </button>
        <div className="cover-caption">
          <h2 id="tower-name">{tower.name}</h2>
          <p aria-live="polite">
            <span>{listing.operation === 'sale' ? copy.forSale : copy.forRent}</span>
            {formattedPrice}
          </p>
        </div>
      </header>

      {units.length > 1 && (
        <div className="unit-selector" role="group" aria-label={copy.selectUnit}>
          {units.map((unit, index) => (
            <button
              key={unit.id}
              type="button"
              aria-pressed={index === unitIndex}
              onClick={() => handleSelectUnit(index)}
            >
              {unit.totalAreaM2} m² · {unit.id === 'punto-central-ventum' ? 'Torre Ventum' : unit.floorLabel?.[lang]}
            </button>
          ))}
        </div>
      )}

      <div className="sheet-tabs" role="group" aria-label={title}>
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === activeTab}
            aria-controls="sheet-content"
            onClick={() => setActiveTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div key={listing.id + activeTab} className="sheet-body editorial-scroll" id="sheet-content">
        {activeTab === 'overview' && (
          <Details
            listing={listing}
            lang={lang}
            currency={currency}
            isSaved={isSaved}
            copied={copied}
            onToggleCurrency={onToggleCurrency}
            onToggleShortlist={() => onToggleShortlist(listing.id)}
            onCopyLink={handleCopyLink}
            onPrint={() => onPrintDossier({ kind: 'unit', listing })}
          />
        )}
        {activeTab === 'tour3d' && tour3dConfig && (
          <>
            {onOpenBuildingShowcase && (
              <button
                type="button"
                className="drawer-fullscreen-showcase-btn"
                onClick={() => onOpenBuildingShowcase(listing.id)}
              >
                <span>
                  {lang === 'es'
                    ? 'Abrir recorrido inmersivo en pantalla completa'
                    : 'Open full-screen building & cutaway experience'}
                </span>
                <ArrowUpRight size={16} aria-hidden="true" />
              </button>
            )}
            <PenthouseTour3D
              key={listing.id}
              listing={listing}
              config={tour3dConfig}
              lang={lang}
              onOpenLightbox={onOpenLightbox}
            />
          </>
        )}
        {activeTab === 'gallery' && (
          <div className="photo-grid">
            {listing.photos.map((photo, index) => (
              <button
                type="button"
                key={photo}
                onClick={() => openPhoto(index)}
                aria-label={copy.photoCount(index + 1, listing.photos.length)}
              >
                <img src={withBase(photo)} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        )}
        {activeTab === 'walkthrough' && <WalkthroughPlayer listing={listing} lang={lang} />}
        {activeTab === 'floorplan' && (
          <section className="floor-plan">
            {floorPlan ? (
              <button type="button" onClick={() => onOpenLightbox([floorPlan], 0, title)}>
                <img src={withBase(floorPlan)} alt={`${copy.tabFloorPlan} · ${title}`} />
              </button>
            ) : (
              <>
                <p className="eyebrow">{copy.listingId} {listing.ebId}</p>
                <h3>{copy.floorPlanPendingTitle}</h3>
                <p>{copy.floorPlanPendingBody}</p>
                <a
                  href={contactUrl(copy.floorPlanPrefill(title, listing.ebId))}
                  target="_blank"
                  rel="noreferrer"
                >
                  {copy.requestFloorPlan} <ArrowUpRight size={15} />
                </a>
              </>
            )}
          </section>
        )}
      </div>

      <footer className="advisor">
        <div className="signature">
          <span className="advisor-portrait"><img src={withBase('assets/brand/caty-portrait.webp')} alt="" width="44" height="44" loading="lazy" decoding="async" /></span>
          <div>
            <p>Caty Erhard</p>
            <span>{copy.affiliation}</span>
          </div>
          <button
            type="button"
            onClick={downloadCatyVCard}
            aria-label={copy.saveContact}
            title={copy.saveContact}
          >
            <UserPlus size={16} />
          </button>
          <a href={CATY_CONTACT.phoneHref} aria-label={CATY_CONTACT.phoneDisplay} title={CATY_CONTACT.phoneDisplay}>
            <Phone size={16} />
          </a>
          <a href={`mailto:${CATY_CONTACT.email}`} aria-label={CATY_CONTACT.email} title={CATY_CONTACT.email}>
            <Mail size={17} />
          </a>
        </div>
        <a
          className="visit-link"
          href={contactUrl(copy.whatsappPrefill(title, listing.ebId))}
          target="_blank"
          rel="noreferrer"
        >
          {copy.scheduleVisit}
          <ArrowUpRight size={17} />
        </a>
        <p className="availability">{copy.availabilityNote}</p>
      </footer>
    </aside>
  );
};
