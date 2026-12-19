import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Download,
  Images,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  FileDown,
  Film,
  Map as MapIcon,
  Link2,
  Phone,
  Mail,
  Menu,
  MessageCircle,
  Play,
  UserPlus,
  X,
} from 'lucide-react';
import {
  CATY_CONTACT,
  CuratedHouseListing,
  HERO_TOWERS,
  Language,
  SAN_PEDRO_HOUSES,
  TowerId,
  getListingsForTower,
} from '../../data/listings';
import { landingT, t } from '../../data/i18n';
import { CameraPresetKey } from '../../types/scene';
import { PrintableProperty } from '../print/PrintableDossier';
import {
  Currency,
  buildPropertyShareUrl,
  downloadCatyVCard,
  formatCurrencyPrice,
  formatPricePerM2,
} from '../../utils/propertyHelpers';
import { type Landmark, type Zone, zones } from '../../data/sanPedroZones';
import catalog from '../../data/ametriaSanPedroListings.json';
import { WalkthroughPlayer } from '../drawer/WalkthroughPlayer';
import {
  BuyerAlerts, CommonQuestions, FloatingChat, SellerStrategy, ZoneTools,
  type Comparison, propertyCount, whatsapp,
} from './LeadConversionBlocks';
import { TowerShowcaseHero } from './TowerShowcaseHero';
import './landing.css';

export type LandingMapTarget =
  | { tower: TowerId; unitId?: string }
  | { zone: Zone }
  | { preset: CameraPresetKey };

type PortfolioFilter = 'all' | 'sale' | 'rent' | 'houses';

interface CatyLandingPageProps {
  lang: Language;
  currency: Currency;
  shortlist: string[];
  highlightedHouseId?: string | null;
  open: boolean;
  mapReady: boolean;
  onHeroSceneReady?: () => void;
  onChangeLang: (lang: Language) => void;
  onChangeCurrency: (currency: Currency) => void;
  onToggleShortlist: (id: string) => void;
  onClearHighlightedHouse?: () => void;
  onJumpToSchool: (school: Landmark) => void;
  onEnterMap: (target?: LandingMapTarget) => void;
  onOpenVideos: () => void;
  onOpenQuiz: () => void;
  onOpenLightbox?: (photos: string[], index: number, title: string) => void;
  onOpenHouseVideo?: (house: CuratedHouseListing) => void;
  onPrintDossier?: (item: PrintableProperty) => void;
}

const phone = CATY_CONTACT.phoneDisplay.replace(/^\+52 /, '');
const assetUrl = (path: string) => import.meta.env.BASE_URL + path.replace(/^\/+/, '');
const guide = assetUrl('downloads/guia-15-zonas-caty-erhard.pdf');
const masterMap = assetUrl('downloads/mapa-maestro-san-pedro-caty-erhard.pdf');
const padNumber = (n: number) => String(n).padStart(2, '0');

const towers = Object.values(HERO_TOWERS).map(tower => ({
  ...tower,
  units: getListingsForTower(tower.id),
}));

const houses = SAN_PEDRO_HOUSES.map(house => {
  const area = house.zone.split(' · ')[0];
  return {
    ...house,
    title: { es: `Casa en ${area}`, en: `House in ${area}` },
    summary: house.id === 'casa-olinala' ? {
      es: 'Casa rodeada de árboles, con 80 metros de frente, sala de doble altura, biblioteca, cuarto de juegos independiente, paneles solares y cochera para 8 autos.',
      en: 'Surrounded by trees, this home has 80 meters of frontage, a double-height living room, a library, a separate game room, solar panels and parking for 8 cars.',
    } : house.summary,
  };
});

const highlights = catalog.listings.filter(item => [
  'ametria-las-privanzas-renta', 'ametria-san-agustin-terreno',
  'ametria-del-valle-los-rios-casa', 'ametria-callejones-casa-venta',
].includes(item.id));

const Brand = ({ dark = false }: { dark?: boolean }) => (
  <img className="ce-logo" src={assetUrl(dark ? 'assets/brand/caty-logo-on-dark.png' : 'assets/brand/caty-logo-on-light.png')}
    alt="Caty Erhard" width="87" height="38" />
);

function ZoneIndex({ lang, onEnterMap, onOpenQuiz, mapReady, children }: React.PropsWithChildren<Pick<CatyLandingPageProps,
  'lang' | 'onEnterMap' | 'onOpenQuiz' | 'mapReady'>>) {
  const copy = landingT(lang);
  const [active, setActive] = useState<number | null>(null);
  return (
    <section className="landing-section landing-zones" id="zonas">
      <div className="landing-split">
        <div>
          <p className="landing-kicker">{copy.direction}</p>
          <h2>{copy.zonesTitle}</h2>
          <p>{copy.method}</p>
          <div className="landing-shortcuts">
            <button className="landing-btn" type="button" onClick={() => onEnterMap()}>
              <MapIcon />{copy.openMap}<ArrowUpRight />
            </button>
            <button type="button" aria-haspopup="dialog" onClick={onOpenQuiz}>
              {copy.openQuiz}<ArrowRight />
            </button>
          </div>
          <div className="landing-status" data-ready={mapReady} role="status">
            <span>{mapReady ? copy.mapReady : copy.mapPreparing}</span>
          </div>
        </div>
        <figure>
          {/* Use the original master map coordinates. The list provides keyboard access. */}
          <svg className="landing-diagram" viewBox="72 40 1270 720" aria-hidden="true">
            {zones.map(zone => (
              <g key={zone.zone} data-active={active === zone.zone}
                data-first={zone.episode === 1}
                onMouseEnter={() => setActive(zone.zone)} onMouseLeave={() => setActive(null)}
                onClick={() => onEnterMap({ zone })}>
                <polygon points={zone.polygonPx.map(point => point.join(',')).join(' ')} />
                <text x={zone.centerPx[0]} y={zone.centerPx[1]}>{zone.zone}</text>
              </g>
            ))}
          </svg>
          <figcaption>Caty Erhard · {copy.advisor}<br />{copy.credit}</figcaption>
        </figure>
        <div className="landing-downloads">
          <h3>{copy.downloads}</h3>
          <a download href={guide}><Download />{copy.guide}</a>
          <a download href={masterMap}><Download />{copy.masterMap}</a>
        </div>
      </div>
      {children}
      <ol className="landing-zone-list">
        {zones.map(zone => (
          <li key={zone.zone}>
            <button type="button" data-active={active === zone.zone}
              onFocus={() => setActive(zone.zone)} onBlur={() => setActive(null)}
              onMouseEnter={() => setActive(zone.zone)} onMouseLeave={() => setActive(null)}
              onClick={() => onEnterMap({ zone })}>
              <span>{padNumber(zone.zone)}</span>
              <span>{zone.shortName}
                {zone.episode === 1 && <small>{copy.episode} · {zone.highlights[0]}</small>}
              </span>
              <ArrowUpRight aria-label={copy.mapLabel} />
            </button>
          </li>
        ))}
      </ol>
      <a className="landing-text-link" href="https://www.youtube.com/@catyerhard" target="_blank" rel="noreferrer">
        <Play />{copy.watchSeries}<ArrowUpRight />
      </a>
    </section>
  );
}

type CardProps = Pick<CatyLandingPageProps, 'lang' | 'currency' | 'shortlist' | 'highlightedHouseId' |
  'onToggleShortlist' | 'onOpenLightbox' | 'onOpenHouseVideo' | 'onPrintDossier' | 'onEnterMap'> &
  ({ house: CuratedHouseListing } | { tower: typeof towers[number] });

function PropertyCard(props: CardProps) {
  const { lang, currency, shortlist, onToggleShortlist, onOpenLightbox, onOpenHouseVideo, onPrintDossier, onEnterMap } = props;
  const copy = landingT(lang);
  const ui = t(lang);
  const tour = useRef<HTMLDialogElement>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [copied, setCopied] = useState<string>();
  const tower = 'tower' in props ? props.tower : undefined;
  const unit = tower?.units.find(item => item.id === selected) ?? tower?.units[0];
  const item = 'house' in props ? props.house : unit;
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(undefined), 2200);
    return () => clearTimeout(timer);
  }, [copied]);

  if (!item) return null;
  const house = 'constructionM2' in item ? item : undefined;
  const title = tower?.name ?? item.title[lang];
  const operation = unit?.operation ?? 'sale';
  const area = 'constructionM2' in item ? item.constructionM2 : item.totalAreaM2;
  const saved = shortlist.includes(item.id);
  const photos = item.photos;
  const photoIndex = unit?.id === 'torre-arbol-penthouse' ? 1 : unit?.id === 'punto-central-ventum' ? 3 : 0;
  const gallery = () => onOpenLightbox?.(photos, photoIndex, title);
  const label = operation === 'sale' ? copy.filterSale : copy.filterRent;

  const share = async () => {
    const url = buildPropertyShareUrl(item.id, lang);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(item.id);
    } catch {
      window.prompt(ui.copyLink, url);
    }
  };

  return (
    <li className="landing-card" id={house && `house-${house.id}`} data-highlighted={props.highlightedHouseId === item.id}>
      <div className="landing-cover">
        <button type="button" onClick={gallery} aria-label={`${copy.viewGallery} · ${title}`}>
          <img src={assetUrl(photos[photoIndex])} alt={title} loading="lazy" decoding="async" />
          <span><Images /> {photos.length}</span>
        </button>
        <button type="button" className="landing-bookmark" aria-pressed={saved}
          aria-label={saved ? ui.savedShortlist : ui.saveShortlist} onClick={() => onToggleShortlist(item.id)}>
          <Bookmark fill={saved ? 'currentColor' : 'none'} />
        </button>
      </div>
      <p className="landing-card-label">{label} · {item.ebId}</p>
      <h3>{title}</h3>
      {tower && tower.units.length > 1 && (
        <div className="landing-units" role="group" aria-label={copy.unitsLabel}>
          {tower.units.map(option => (
            <button type="button" key={option.id} aria-pressed={option.id === item.id}
              onClick={() => setSelected(option.id)}>
              {option.totalAreaM2} m² · {option.operation === 'sale' ? copy.filterSale : copy.filterRent}
            </button>
          ))}
        </div>
      )}
      {house && <p>{house.summary[lang]}</p>}
      <div className="landing-price">
        <strong>{formatCurrencyPrice(item.priceMxn, operation, currency, lang)}</strong>
        <span>{area} m²{house && ` · ${house.lotM2.toLocaleString('en-US')} m² ${lang === 'es' ? 'de terreno' : 'lot'}`} · {formatPricePerM2(item.priceMxn, area, operation, currency, lang)}</span>
      </div>
      <div className="landing-card-actions">
        {unit && <>
          <button type="button" aria-haspopup="dialog" onClick={() => {
            tour.current?.showModal();
            setTourOpen(true);
          }}>
            <Play />{copy.viewWalkthrough}
          </button>
          <dialog className="landing-tour" ref={tour} aria-label={title} onClose={() => setTourOpen(false)}>
            <header>
              <strong>{title}</strong>
              <button type="button" aria-label={ui.close} onClick={() => tour.current?.close()}><X /></button>
            </header>
            {tourOpen && <WalkthroughPlayer listing={unit} lang={lang} />}
          </dialog>
          <button type="button" onClick={() => onEnterMap({ tower: unit.towerId, unitId: unit.id })}>
            {copy.viewOnMap}<ArrowUpRight />
          </button>
        </>}
        {house && <>
          <button type="button" onClick={gallery}><Images />{copy.viewGallery}</button>
          {house.walkthroughVideoUrl && (
            <button type="button" onClick={() => onOpenHouseVideo?.(house)}>
              <Play />{copy.viewWalkthrough}
            </button>
          )}
          <a href={whatsapp(ui.whatsappPrefill(title, house.ebId))} target="_blank" rel="noreferrer">
            {copy.inquirePrivate}<ArrowUpRight />
          </a>
        </>}
      </div>
      <div className="landing-card-tools">
        <button type="button" onClick={share} aria-live="polite">
          {copied === item.id ? <><Check />{ui.linkCopied}</> : <><Link2 />{ui.copyLink}</>}
        </button>
        <button type="button" onClick={() => onPrintDossier?.('constructionM2' in item
          ? { kind: 'house', house: { ...item, photos } }
          : { kind: 'unit', listing: { ...item, photos } })}>
          <FileDown />{ui.downloadDossier}
        </button>
      </div>
    </li>
  );
}

export const CatyLandingPage: React.FC<CatyLandingPageProps> = (props) => {
  const { lang, currency, highlightedHouseId, open, mapReady, onHeroSceneReady, onChangeLang, onChangeCurrency,
    onClearHighlightedHouse, onEnterMap, onOpenVideos, onOpenQuiz, onOpenLightbox } = props;
  const copy = landingT(lang);
  const ui = t(lang);
  const root = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [comparison, setComparison] = useState<Comparison>();
  const [filter, setFilter] = useState<PortfolioFilter>('all');
  const filters: Record<PortfolioFilter, string> = {
    all: copy.filterAll, sale: copy.filterSale, rent: copy.filterRent, houses: copy.filterHouses,
  };
  const filtered = towers.map(tower => ({
    ...tower, units: tower.units.filter(unit => filter === 'all' || unit.operation === filter),
  })).filter(tower => tower.units.length);
  const enter = () => {
    setMenuOpen(false);
    onEnterMap();
  };
  const openVideos = () => {
    setMenuOpen(false);
    onOpenVideos();
  };

  useEffect(() => {
    if (!menuOpen) return;
    root.current?.querySelector<HTMLElement>('.landing-links a')?.focus({ preventScroll: true });
    const desktop = window.matchMedia('(min-width: 1200px)');
    const close = () => setMenuOpen(false);
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, [menuOpen]);

  useEffect(() => {
    if (!open || !highlightedHouseId) return;
    setFilter(curr => curr === 'rent' ? 'all' : curr);
    const frame = requestAnimationFrame(() =>
      document.getElementById(`house-${highlightedHouseId}`)?.scrollIntoView({ block: 'center' })
    );
    return () => cancelAnimationFrame(frame);
  }, [open, highlightedHouseId]);

  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) root.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  const scrollTo = (id: string) => (event: React.MouseEvent) => {
    event.preventDefault();
    setMenuOpen(false);
    requestAnimationFrame(() => {
      const section = document.getElementById(id);
      if (!section) return;
      section.tabIndex = -1;
      section.focus({ preventScroll: true });
      section.scrollIntoView();
    });
  };

  const currencySwitch = (
    <div className="landing-switch" role="group" aria-label={ui.currencyAria}>
      {(['MXN', 'USD'] as const).map(code => (
        <button type="button" key={code} aria-pressed={currency === code} onClick={() => onChangeCurrency(code)}>
          {code}
        </button>
      ))}
    </div>
  );

  return (
    <div ref={root} className="landing" data-open={open} inert={!open} tabIndex={-1}
      onKeyDown={event => {
        if (event.key === 'Escape' && menuOpen) {
          setMenuOpen(false);
          menuButton.current?.focus();
        }
      }}>
      <a className="landing-skip" href="#landing-main" onClick={scrollTo('landing-main')}>{copy.skipToContent}</a>
      <header className="landing-nav">
        <a href="#landing-main" onClick={scrollTo('landing-main')}><Brand /></a>
        <nav className="landing-links" id="landing-links" aria-label={copy.navAria} data-visible={menuOpen}>
          <a href="#caty" onClick={scrollTo('caty')}>{copy.navStory}</a>
          <a href="#propiedades" onClick={scrollTo('propiedades')}>{copy.navResidences}</a>
          <button type="button" onClick={enter}>{copy.mapLabel}</button>
          <button type="button" className="landing-links-videos" onClick={openVideos}>{copy.navVideos}</button>
          <a href="#vender" onClick={scrollTo('vender')}>{copy.sellLabel}</a>
          <a href="#contacto" onClick={scrollTo('contacto')}>{copy.navContact}</a>
          <div className="landing-settings">
            <div className="landing-switch" role="group" aria-label={ui.langSwitcherAria}>
              {(['es', 'en'] as const).map(code => (
                <button type="button" key={code} lang={code} aria-pressed={lang === code}
                  onClick={() => onChangeLang(code)}>{code.toUpperCase()}</button>
              ))}
            </div>
            {currencySwitch}
          </div>
        </nav>
        <button type="button" className="landing-nav-videos-mobile" onClick={openVideos}>
          <Film aria-hidden="true" />{copy.navVideos}
        </button>
        <a className="landing-btn landing-nav-cta" href={whatsapp(copy.whatsappPrefill)} target="_blank" rel="noreferrer">
          {copy.navChat}<ArrowUpRight />
        </a>
        <button type="button" className="landing-menu" ref={menuButton}
          aria-controls="landing-links" aria-expanded={menuOpen} aria-label={menuOpen ? ui.close : copy.menu}
          onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <X /> : <Menu />}
        </button>
      </header>

      <main id="landing-main" inert={menuOpen}>
        <TowerShowcaseHero
          lang={lang}
          open={open}
          onEnterMap={onEnterMap}
          onOpenLightbox={onOpenLightbox}
          onSceneReady={onHeroSceneReady}
        />

        <section className="landing-hero-bridge" aria-label={copy.navStory}>
          <div className="landing-bridge-author">
            <div className="landing-portrait-badge">
              <img
                src={assetUrl('assets/brand/caty-portrait.webp')}
                alt={copy.portraitAlt}
                width="1000"
                height="1000"
                loading="lazy"
              />
            </div>
            <div>
              <blockquote>{copy.sellerQuote}</blockquote>
              <p className="landing-bridge-lede">{copy.heroLede}</p>
            </div>
          </div>

          <div className="landing-bridge-actions">
            <div className="landing-invitations">
              <a className="landing-btn" href="#propiedades" onClick={scrollTo('propiedades')}>
                {copy.heroPrimary}<ArrowRight />
              </a>
              <button className="landing-text-link" type="button" onClick={enter}>
                <MapIcon />{copy.heroSecondary}<ArrowUpRight />
              </button>
              <button className="landing-text-link landing-videos-link" type="button" onClick={openVideos}>
                <Film />{copy.heroVideosCta}<ArrowRight />
              </button>
              <button className="landing-text-link landing-quiz" type="button" aria-haspopup="dialog" onClick={onOpenQuiz}>
                {copy.openQuiz}<ArrowRight />
              </button>
            </div>

            <div className="showcase-towers-strip">
              <span className="showcase-towers-label">{copy.showcaseOtherTowersLabel}</span>
              <div className="showcase-towers-pills">
                {(['torre-dana', 'torre-la-nube', 'torre-dahlia', 'punto-central'] as TowerId[]).map((towerId) => {
                  const tower = HERO_TOWERS[towerId];
                  return (
                    <button
                      key={towerId}
                      type="button"
                      onClick={() => onEnterMap({ tower: towerId })}
                    >
                      <span>{tower.name}</span>
                      <small>{tower.levels} {lang === 'es' ? 'niveles' : 'floors'}</small>
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section className="landing-section landing-about" id="caty" aria-labelledby="caty-story-heading">
          <div className="landing-split landing-about-story">
            <div className="landing-about-lead">
              <p className="landing-kicker">{copy.storyEyebrow}</p>
              <h2 id="caty-story-heading">{copy.workTitle}</h2>
              <p className="about-subhead">{copy.aboutSubhead}</p>
              <blockquote className="about-quote">
                {lang === 'es' ? `«${copy.quote}»` : `“${copy.quote}”`}
              </blockquote>
              <ul className="landing-milestones">
                {copy.milestones.map(item => (
                  <li key={item.figure}>
                    <strong>{item.figure}</strong>
                    <div>
                      <span className="landing-milestone-label">{item.label}</span>
                      <p>{item.detail}</p>
                      {item.verifyNote && <span className="landing-verify-flag">{item.verifyNote}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="landing-about-copy">
              <p>{copy.bio}</p>
              <p>{copy.careerBody}</p>
              <p>{copy.approach}</p>
              <div className="landing-about-actions">
                <a className="landing-text-link" href="#zonas" onClick={scrollTo('zonas')}>
                  <MapIcon aria-hidden="true" />{copy.seeZonesCta}<ArrowRight aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>

          <div className="about-cards">
            <div className="about-card">
              <h3>{copy.aboutCredentialsTitle}</h3>
              <ul className="about-credentials">
                {copy.aboutCredentials.map(cred => (
                  <li key={cred.title}>
                    <Check aria-hidden="true" />
                    <div>
                      <strong>{cred.title}</strong>
                      <span>{cred.detail}</span>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="about-affiliation">{copy.aboutAffiliation}</p>
            </div>

            <div className="about-card">
              <h3>{copy.aboutCommunitiesTitle}</h3>
              <p className="about-communities-intro">{copy.aboutCommunitiesIntro}</p>
              <ul className="about-communities">
                {copy.aboutCommunities.map(community => {
                  const targetZone = zones.find(z => z.zone === community.zoneId);
                  return (
                    <li key={community.name}>
                      <button
                        type="button"
                        onClick={() => targetZone && onEnterMap({ zone: targetZone })}
                      >
                        <span className="about-community-zone">{copy.zone} {padNumber(community.zoneId)}</span>
                        <span className="about-community-copy">
                          <strong>{community.name}</strong>
                          <span>{community.detail}</span>
                        </span>
                        <span className="sr-only"> — {copy.viewOnMap}</span>
                        <ArrowUpRight aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          <article className="landing-authorship" aria-labelledby="caty-authorship-heading">
            <div className="landing-authorship-body">
              <p className="landing-kicker">{copy.authorshipEyebrow}</p>
              <h3 id="caty-authorship-heading">{copy.authorshipTitle}</h3>
              <p>{copy.authorshipBody}</p>
              <p>{copy.authorshipDetail}</p>
            </div>
            <footer className="landing-authorship-credit">
              <strong>Caty Erhard · {copy.advisor}</strong>
              <span>{copy.credit}</span>
            </footer>
          </article>

          <div className="about-actions">
            <a className="landing-btn" href={whatsapp(copy.whatsappPrefill)} target="_blank" rel="noopener noreferrer">
              <MessageCircle aria-hidden="true" />{copy.navChat}<ArrowUpRight aria-hidden="true" />
            </a>
            <a className="landing-text-link" href={CATY_CONTACT.phoneHref} aria-label={`${copy.phone} ${CATY_CONTACT.phoneDisplay}`}>
              <Phone aria-hidden="true" />{CATY_CONTACT.phoneDisplay}
            </a>
            <a className="landing-text-link" href={`mailto:${CATY_CONTACT.email}`}>
              <Mail aria-hidden="true" />{CATY_CONTACT.email}
            </a>
            <a className="landing-text-link" href={CATY_CONTACT.website} target="_blank" rel="noopener noreferrer">
              {copy.aboutSiteLabel}<ArrowUpRight aria-hidden="true" />
            </a>
          </div>
        </section>

        <section className="landing-section landing-portfolio" id="propiedades">
          <p className="landing-kicker">{copy.featuredLabel}</p>
          <h2>{copy.propertiesTitle}</h2>
          <div className="landing-bar">
            <div className="landing-tabs" role="group" aria-label={copy.filterAria}>
              {(Object.keys(filters) as PortfolioFilter[]).map(id => (
                <button key={id} type="button" aria-pressed={filter === id}
                  onClick={() => { onClearHighlightedHouse?.(); setFilter(id); }}>
                  {filters[id]}
                </button>
              ))}
            </div>
            {currency === 'USD' && <small>{ui.usdRefNote}</small>}
            {currencySwitch}
          </div>
          {filtered.length > 0 && (
            <ul className="landing-grid">
              {filtered.map(tower => <PropertyCard key={tower.id} {...props} tower={tower} />)}
            </ul>
          )}
          {filter !== 'rent' && <>
            <div className="landing-houses">
              <h3>{copy.housesTitle}</h3>
              <p>{copy.housesPrivacy}</p>
            </div>
            <ul className="landing-grid landing-house-grid">
              {houses.map(house => <PropertyCard key={house.id} {...props} house={house} />)}
            </ul>
          </>}
          <p className="landing-note">{copy.availabilityNote}</p>
        </section>

        <section className="landing-section landing-split landing-catalog">
          <div>
            <h2>{copy.catalog}</h2>
            <p>{copy.catalogIntro}</p>
            <button className="landing-btn" type="button" onClick={enter}>
              {copy.catalogLink.replace('{count}', String(propertyCount))}<ArrowUpRight />
            </button>
          </div>
          <ul>
            {highlights.map(item => (
              <li key={item.id}>
                <span>{copy.zone} {padNumber(item.zoneId)}</span>
                <div>{item.colonia}<small>
                  {lang === 'es' ? item.propertyType : item.propertyType === 'Casa' ? 'House' :
                    item.propertyType === 'Terreno' ? 'Land' : 'Apartment'}
                  {' · '}{item.constructionM2 || item.landM2} m²
                </small></div>
                <span>{formatCurrencyPrice(item.priceAmount, item.operation === 'sale' ? 'sale' : 'rent', currency, lang)}</span>
              </li>
            ))}
          </ul>
        </section>

        <BuyerAlerts lang={lang} />

        <ZoneIndex lang={lang} onEnterMap={onEnterMap} onOpenQuiz={onOpenQuiz} mapReady={mapReady}>
          <ZoneTools lang={lang} comparison={comparison} onCompare={setComparison}
            onJumpToSchool={props.onJumpToSchool} onZone={zone => onEnterMap({ zone })} />
        </ZoneIndex>

        <SellerStrategy lang={lang} />
        <CommonQuestions lang={lang} />

        <section className="landing-section landing-videos-band" id="videos-episodio" aria-labelledby="landing-videos-heading">
          <div className="landing-videos-band-copy">
            <p className="landing-kicker">{copy.videosBandEyebrow}</p>
            <h2 id="landing-videos-heading">{copy.videosBandTitle}</h2>
            <p>{copy.videosBandBody}</p>
            <button type="button" className="landing-btn" onClick={openVideos}>
              <Film aria-hidden="true" />{copy.videosBandCta}<ArrowRight aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            className="landing-videos-band-preview"
            onClick={openVideos}
            aria-label={copy.videosBandCta}
          >
            <img
              src={assetUrl('assets/videos-episodio-1/previews/00-mapa-15-zonas-16x9.png')}
              alt="Vista previa del mapa de las 15 zonas de San Pedro Garza García"
              loading="lazy"
              decoding="async"
            />
            <span className="landing-videos-band-play" aria-hidden="true">
              <Play size={16} fill="currentColor" />
              <span>9 clips</span>
            </span>
          </button>
        </section>

        <section className="landing-contact" id="contacto">
          <p className="landing-kicker">{copy.navContact} · Caty Erhard</p>
          <h2>{copy.contactTitle}</h2>
          <div>
            <a href={CATY_CONTACT.phoneHref} aria-label={`${copy.phone} ${phone}`}><Phone />{phone}</a>
            <a className="landing-btn" href={whatsapp(copy.whatsappPrefill)} target="_blank" rel="noreferrer">
              <MessageCircle />{copy.contactCta}
            </a>
          </div>
          <div>
            <a href={`mailto:${CATY_CONTACT.email}`}><Mail />{CATY_CONTACT.email}</a>
            <a href="https://www.instagram.com/catyerhard/" target="_blank" rel="noreferrer">
              Instagram · @catyerhard<ArrowUpRight />
            </a>
            <button type="button" onClick={downloadCatyVCard}><UserPlus />{copy.saveContactCta}</button>
          </div>
        </section>
      </main>
      <footer className="landing-footer" inert={menuOpen}>
        <a href="#landing-main" onClick={scrollTo('landing-main')}><Brand dark /></a>
        <small>© {new Date().getFullYear()} Caty Erhard</small>
        <a href="#landing-main" onClick={scrollTo('landing-main')}>{copy.backToTop}<ArrowUp /></a>
        <img src={assetUrl('assets/brand/ametria-logo-official.png')} alt="AMETRÍA" loading="lazy" />
      </footer>
      {open && !menuOpen && <FloatingChat lang={lang} count={props.shortlist.length} comparison={comparison} />}
    </div>
  );
};
