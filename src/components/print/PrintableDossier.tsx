import React from 'react';
import {
  CATY_CONTACT,
  CuratedHouseListing,
  HERO_TOWERS,
  Language,
  PropertyListing,
} from '../../data/listings';
import { t } from '../../data/i18n';
import { Currency, formatCurrencyPrice, formatPricePerM2 } from '../../utils/propertyHelpers';

export type PrintableProperty =
  | { kind: 'unit'; listing: PropertyListing }
  | { kind: 'house'; house: CuratedHouseListing };

interface PrintableDossierProps {
  item: PrintableProperty | null;
  lang: Language;
  currency: Currency;
}

/**
 * Clean 1-page editorial brochure rendered only during window.print() (@media print).
 * Keeps zero visual footprint on screen while giving Caty and buyers an instant branded PDF.
 */
const withBase = (p: string) => (/^https?:\/\//.test(p) ? p : `${import.meta.env.BASE_URL}${p.replace(/^\/+/, '')}`);

export const PrintableDossier: React.FC<PrintableDossierProps> = ({ item, lang, currency }) => {
  if (!item) return null;
  const copy = t(lang);

  const isUnit = item.kind === 'unit';
  const title = isUnit ? item.listing.title[lang] : item.house.title[lang];
  const zone = isUnit
    ? `${HERO_TOWERS[item.listing.towerId].complex} · ${HERO_TOWERS[item.listing.towerId].district}, San Pedro Garza García`
    : item.house.zone;
  const ebId = isUnit ? item.listing.ebId : item.house.ebId;
  const operation = isUnit ? item.listing.operation : 'sale';
  const priceMxn = isUnit ? item.listing.priceMxn : item.house.priceMxn;
  const areaM2 = isUnit ? item.listing.totalAreaM2 : item.house.constructionM2;
  const priceStr = formatCurrencyPrice(priceMxn, operation, currency, lang);
  const pricePerM2 = formatPricePerM2(priceMxn, areaM2, operation, currency, lang);
  const photos = isUnit ? item.listing.photos : item.house.photos;
  const summary = isUnit ? item.listing.summary[lang] : item.house.summary[lang];
  const badge = (isUnit ? item.listing.featuredCatyListing : item.house.featuredCatyListing)
    ? copy.catyDirectBadge
    : copy.agencyListingBadge;

  const specs: Array<[string, string]> = isUnit
    ? [
        [copy.areaLabel, `${item.listing.totalAreaM2} m²`],
        [copy.bedroomsLabel, String(item.listing.bedrooms)],
        [copy.bathroomsLabel, String(item.listing.bathrooms + item.listing.halfBathrooms * 0.5)],
        [copy.parkingLabel, String(item.listing.parkingSpaces)],
      ]
    : [
        [copy.areaLabel, `${item.house.constructionM2} m²`],
        [lang === 'es' ? 'Terreno' : 'Lot', `${item.house.lotM2.toLocaleString('en-US')} m²`],
        [copy.bedroomsLabel, String(item.house.bedrooms)],
        [copy.bathroomsLabel, String(item.house.bathrooms + item.house.halfBathrooms * 0.5)],
        [copy.parkingLabel, String(item.house.parkingSpaces)],
      ];

  return (
    <article className="print-dossier" aria-hidden="true">
      <header className="print-dossier-head">
        <div>
          <p className="print-brand">Caty Erhard</p>
          <p className="print-sub">{copy.affiliation} · San Pedro Garza García</p>
        </div>
        <img src={withBase('assets/brand/ametria-logo.png')} alt="Ametría Inmobiliaria" className="print-logo" />
      </header>

      <section className="print-hero-row">
        <div className="print-hero-photo">
          <img src={withBase(photos[0])} alt={title} />
        </div>
        {photos.length > 2 && (
          <div className="print-side-photos">
            <img src={withBase(photos[1])} alt="" />
            <img src={withBase(photos[2])} alt="" />
          </div>
        )}
      </section>

      <section className="print-title-band">
        <div>
          <p className="print-eyebrow">{badge} · {copy.listingId} {ebId}</p>
          <h1>{title}</h1>
          <p className="print-zone">{zone}</p>
        </div>
        <div className="print-price-box">
          <p className="print-op">{operation === 'sale' ? copy.forSale : copy.forRent}</p>
          <p className="print-price">{priceStr}</p>
          {pricePerM2 && <p className="print-ppm2">{pricePerM2}</p>}
          {currency === 'USD' && (
            <p className="print-usd-note">
              {lang === 'es' ? 'Ref. aprox. USD ($18 MXN)' : 'Approx. USD ref. (18 MXN)'}
            </p>
          )}
        </div>
      </section>

      <dl className="print-specs">
        {specs.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <section className="print-body">
        <p className="print-summary">{summary}</p>
        {isUnit && (
          <div className="print-columns">
            <div>
              <h2>{copy.highlightsTitle}</h2>
              <ul>
                {item.listing.highlights[lang].map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </div>
            <div>
              <h2>{copy.amenitiesTitle}</h2>
              <p>{item.listing.amenities[lang].join(' · ')}</p>
              <h2 style={{ marginTop: '12px' }}>{HERO_TOWERS[item.listing.towerId].complex}</h2>
              <p>{HERO_TOWERS[item.listing.towerId].architectNote[lang]}</p>
            </div>
          </div>
        )}
      </section>

      <footer className="print-dossier-foot">
        <div className="print-advisor">
          <img src={withBase('assets/brand/caty-portrait.webp')} alt="Caty Erhard" />
          <div>
            <strong>Caty Erhard</strong>
            <span>{CATY_CONTACT.phoneDisplay} · {CATY_CONTACT.email} · catyerhard.com</span>
          </div>
        </div>
        <p className="print-legal">{copy.availabilityNote}</p>
      </footer>
    </article>
  );
};
