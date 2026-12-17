import {
  CATY_CONTACT,
  CuratedHouseListing,
  HERO_TOWERS,
  LISTINGS,
  Language,
  PropertyListing,
  SAN_PEDRO_HOUSES,
  TowerId,
} from '../data/listings';

export type Currency = 'MXN' | 'USD';

/**
 * Approximate reference exchange rate used solely when visitors toggle to USD display.
 * All official pricing remains in MXN and is subject to confirmation.
 */
export const USD_REFERENCE_RATE_MXN = 18.0;

const SHORTLIST_STORAGE_KEY = 'caty-erhard-shortlist-v1';

export function formatCurrencyPrice(
  priceMxn: number,
  operation: 'sale' | 'rent',
  currency: Currency,
  lang: Language
): string {
  const perMonth = operation === 'rent' ? (lang === 'es' ? ' / mes' : ' / mo') : '';
  if (currency === 'MXN') {
    const formatted = Math.round(priceMxn).toLocaleString('en-US');
    return `$${formatted} MXN${perMonth}`;
  }
  const rawUsd = priceMxn / USD_REFERENCE_RATE_MXN;
  const step = operation === 'rent' ? 50 : 1000;
  const rounded = Math.round(rawUsd / step) * step;
  return `~$${rounded.toLocaleString('en-US')} USD${perMonth}`;
}

export function formatPricePerM2(
  priceMxn: number,
  areaM2: number,
  operation: 'sale' | 'rent',
  currency: Currency,
  lang: Language
): string {
  if (!areaM2 || areaM2 <= 0) return '';
  const perMonth = operation === 'rent' ? (lang === 'es' ? '/mes' : '/mo') : '';
  if (currency === 'MXN') {
    const val = Math.round(priceMxn / areaM2);
    return `$${val.toLocaleString('en-US')} MXN/m²${perMonth}`;
  }
  const valUsd = Math.round(priceMxn / areaM2 / USD_REFERENCE_RATE_MXN);
  return `~$${valUsd.toLocaleString('en-US')} USD/m²${perMonth}`;
}

export function downloadCatyVCard(): void {
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'N:Erhard;Caty;;;',
    'FN:Caty Erhard',
    'ORG:Ametría Inmobiliaria',
    'TITLE:Asesora Inmobiliaria · San Pedro Garza García',
    `TEL;TYPE=CELL,VOICE:+${CATY_CONTACT.whatsappDigits}`,
    `EMAIL;TYPE=WORK,INTERNET:${CATY_CONTACT.email}`,
    `URL:${CATY_CONTACT.website}`,
    'ADR;TYPE=WORK:;;San Pedro Garza García;Nuevo León;;México',
    'NOTE:Asesoría Inmobiliaria en San Pedro Garza García · Afiliada a Ametría Inmobiliaria · Instagram @catyerhard',
    'END:VCARD',
  ];
  const blob = new Blob([lines.join('\r\n') + '\r\n'], {
    type: 'text/vcard;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Caty-Erhard.vcf';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface InitialDeepLink {
  map?: boolean;
  videos?: boolean;
  zone?: number;
  lang?: Language;
  towerId?: TowerId;
  unitId?: string;
  houseId?: string;
}

export function parseInitialDeepLink(): InitialDeepLink {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const result: InitialDeepLink = {};

  const langParam = params.get('lang');
  if (langParam === 'es' || langParam === 'en') {
    result.lang = langParam;
  }

  const propParam = params.get('propiedad') || params.get('property');
  if (propParam) {
    const unit = LISTINGS.find((l) => l.id === propParam || l.ebId.toLowerCase() === propParam.toLowerCase());
    if (unit) {
      result.towerId = unit.towerId;
      result.unitId = unit.id;
      return result;
    }
    const house = SAN_PEDRO_HOUSES.find(
      (h) => h.id === propParam || h.ebId.toLowerCase() === propParam.toLowerCase()
    );
    if (house) {
      result.houseId = house.id;
      return result;
    }
  }

  const torreParam = params.get('torre') || params.get('tower');
  if (torreParam && Object.hasOwn(HERO_TOWERS, torreParam)) {
    result.towerId = torreParam as TowerId;
  } else {
    const viewParam = params.get('view');
    if (viewParam === 'videos') {
      result.videos = true;
    } else {
      const zone = params.get('zone');
      if (zone && /^(?:[1-9]|1[0-5])$/.test(zone)) result.zone = Number(zone);
      result.map = viewParam === 'map' || !!result.zone;
    }
  }

  return result;
}

export function buildPropertyShareUrl(propertyId: string, lang: Language): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('propiedad', propertyId);
  if (lang === 'en') url.searchParams.set('lang', 'en');
  return url.toString();
}

export function syncBrowserUrl(
  propertyId: string | null,
  lang: Language,
  view: 'landing' | 'map' | 'videos',
  zone?: number
): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('property');
    url.searchParams.delete('torre');
    url.searchParams.delete('tower');
    url.searchParams.delete('zone');
    url.searchParams.delete('view');
    if (view === 'videos') {
      url.searchParams.set('view', 'videos');
    } else if (view === 'map' && !propertyId) {
      url.searchParams.set('view', 'map');
      if (zone) url.searchParams.set('zone', String(zone));
    }
    if (propertyId && view !== 'videos') {
      url.searchParams.set('propiedad', propertyId);
    } else {
      url.searchParams.delete('propiedad');
    }
    if (lang === 'en') {
      url.searchParams.set('lang', 'en');
    } else {
      url.searchParams.delete('lang');
    }
    window.history.replaceState(null, '', url.toString());
  } catch {
    // Ignore history API restrictions in sandboxed embeds.
  }
}

export function loadShortlist(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SHORTLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const validIds = new Set([
      ...LISTINGS.map((l) => l.id),
      ...SAN_PEDRO_HOUSES.map((h) => h.id),
    ]);
    return parsed.filter((id): id is string => typeof id === 'string' && validIds.has(id));
  } catch {
    return [];
  }
}

export function saveShortlist(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SHORTLIST_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export interface ShortlistSummaryEntry {
  id: string;
  ebId: string;
  title: string;
  subtitle: string;
  priceMxn: number;
  operation: 'sale' | 'rent';
  towerId?: TowerId;
  isHouse: boolean;
}

export function resolveShortlistEntries(ids: string[], lang: Language): ShortlistSummaryEntry[] {
  const out: ShortlistSummaryEntry[] = [];
  for (const id of ids) {
    const unit: PropertyListing | undefined = LISTINGS.find((l) => l.id === id);
    if (unit) {
      out.push({
        id: unit.id,
        ebId: unit.ebId,
        title: unit.title[lang],
        subtitle: `${HERO_TOWERS[unit.towerId].name} · ${unit.totalAreaM2} m²`,
        priceMxn: unit.priceMxn,
        operation: unit.operation,
        towerId: unit.towerId,
        isHouse: false,
      });
      continue;
    }
    const house: CuratedHouseListing | undefined = SAN_PEDRO_HOUSES.find((h) => h.id === id);
    if (house) {
      out.push({
        id: house.id,
        ebId: house.ebId,
        title: house.title[lang],
        subtitle: `${house.zone} · ${house.constructionM2} m²`,
        priceMxn: house.priceMxn,
        operation: 'sale',
        isHouse: true,
      });
    }
  }
  return out;
}

export function buildShortlistWhatsAppUrl(ids: string[], lang: Language): string {
  const entries = resolveShortlistEntries(ids, lang);
  const intro =
    lang === 'es'
      ? 'Hola Caty, me gustaría recibir más información sobre esta selección de propiedades:'
      : 'Hi Caty, I would like more information on this selection of properties:';
  const lines = entries.map((e, idx) => `${idx + 1}. ${e.title} (${e.ebId})`);
  const msg = `${intro}\n\n${lines.join('\n')}`;
  return `https://wa.me/${CATY_CONTACT.whatsappDigits}?text=${encodeURIComponent(msg)}`;
}
