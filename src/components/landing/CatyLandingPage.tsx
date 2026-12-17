import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  FileDown,
  Layers,
  Link2,
  Mail,
  MapPin,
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
import './landing.css';

export type LandingMapTarget =
  | { tower: TowerId; unitId?: string }
  | { preset: CameraPresetKey };

type PortfolioFilter = 'all' | 'sale' | 'rent' | 'houses';

interface CatyLandingPageProps {
  lang: Language;
  currency: Currency;
  shortlist: string[];
  highlightedHouseId?: string | null;
  open: boolean;
  mapReady: boolean;
  onChangeLang: (lang: Language) => void;
  onChangeCurrency: (currency: Currency) => void;
  onToggleShortlist: (id: string) => void;
  onClearHighlightedHouse?: () => void;
  onEnterMap: (target?: LandingMapTarget) => void;
  onOpenQuiz: () => void;
  onOpenLightbox?: (photos: string[], index: number, title: string) => void;
  onOpenHouseVideo?: (house: CuratedHouseListing) => void;
  onPrintDossier?: (item: PrintableProperty) => void;
}

const INSTAGRAM_URL = 'https://www.instagram.com/catyerhard/';

const TOWERS = Object.values(HERO_TOWERS).map((tower) => {
  const units = getListingsForTower(tower.id);
  const photos = units[0].photos;
  const cover = tower.id === 'punto-central' ? photos[3] : photos[0];
  return {
    ...tower,
    units,
    cover,
    preview: tower.id === 'torre-arbol' ? photos[1] : cover,
  };
});

const ROMAN = ['I', 'II', 'III'];

// lucide-react 1.x no longer ships brand marks, so draw the camera outline in its style.
const InstagramGlyph: React.FC = () => (
  <svg className="lucide" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="5" />
    <circle cx="12" cy="12" r="4" />
    <circle cx="17.3" cy="6.7" r=".6" fill="currentColor" stroke="none" />
  </svg>
);

export const CatyLandingPage: React.FC<CatyLandingPageProps> = ({
  lang,
  currency,
  shortlist,
  highlightedHouseId,
  open,
  mapReady,
  onChangeLang,
  onChangeCurrency,
  onToggleShortlist,
  onClearHighlightedHouse,
  onEnterMap,
  onOpenQuiz,
  onOpenLightbox,
  onOpenHouseVideo,
  onPrintDossier,
}) => {
  const copy = landingT(lang);
  const rootRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [filter, setFilter] = useState<PortfolioFilter>('all');
  const [copiedHouseId, setCopiedHouseId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const ui = t(lang);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [plate, setPlate] = useState(0);
  const featured = TOWERS[plate];
  const step = (delta: number) => setPlate((n) => (n + delta + TOWERS.length) % TOWERS.length);

  useEffect(() => {
    if (!menuOpen) return;
    rootRef.current?.querySelector<HTMLAnchorElement>('.landing-links a')?.focus({ preventScroll: true });
    const desktop = window.matchMedia('(min-width: 1121px)');
    const closeMenu = () => setMenuOpen(false);
    desktop.addEventListener('change', closeMenu);
    return () => desktop.removeEventListener('change', closeMenu);
  }, [menuOpen]);

  // Scroll once to a deep-linked or shortlist-selected house when landing opens.
  useEffect(() => {
    if (!open || !highlightedHouseId) return;
    setFilter((curr) => (curr === 'rent' ? 'all' : curr));
    const timer = window.setTimeout(() => {
      const target = rootRef.current?.querySelector<HTMLElement>(`#house-${highlightedHouseId}`);
      if (target) {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        target.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth', block: 'center' });
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [open, highlightedHouseId]);

  // Fade sections in as they scroll into the overlay's own viewport.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.setAttribute('data-revealed', 'true');
            io.unobserve(entry.target);
          }
        }
      },
      { root, threshold: 0.12 }
    );
    root.querySelectorAll('[data-reveal]').forEach((el) => io.observe(el));
    root.setAttribute('data-reveal-ready', 'true');
    return () => io.disconnect();
  }, [filter]);

  // Hand focus back to the page when the curtain comes down again.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) rootRef.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  const scrollTo = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    setMenuOpen(false);
    const section = rootRef.current?.querySelector<HTMLElement>(`#${id}`);
    if (!section) return;
    section.tabIndex = -1;
    requestAnimationFrame(() => section.focus({ preventScroll: true }));
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    section.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth' });
  };

  const handleCopyHouseLink = async (houseId: string) => {
    const shareUrl = buildPropertyShareUrl(houseId, lang);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedHouseId(houseId);
      if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(
        () => setCopiedHouseId((curr) => (curr === houseId ? null : curr)),
        2200
      );
    } catch {
      window.prompt(ui.copyLink, shareUrl);
    }
  };

  const filteredTowers =
    filter === 'houses'
      ? []
      : TOWERS.map((tower) => {
          const matchingUnits =
            filter === 'all'
              ? tower.units
              : tower.units.filter((u) => u.operation === filter);
          return { ...tower, matchingUnits };
        }).filter((tower) => tower.matchingUnits.length > 0);

  const showHouses = filter === 'all' || filter === 'sale' || filter === 'houses';

  const filterOptions: Array<{ id: PortfolioFilter; label: string }> = [
    { id: 'all', label: copy.filterAll },
    { id: 'sale', label: copy.filterSale },
    { id: 'rent', label: copy.filterRent },
    { id: 'houses', label: copy.filterHouses },
  ];

  const mapStatus = (
    <span className="landing-status" data-ready={mapReady} aria-live="polite">
      <i aria-hidden="true" />
      <span className="desktop-only">{mapReady ? copy.mapReady : copy.mapPreparing}</span>
      <span className="mobile-only">{copy.mapDesktop}</span>
    </span>
  );

  const whatsappHref = `https://wa.me/${CATY_CONTACT.whatsappDigits}?text=${encodeURIComponent(
    copy.whatsappPrefill
  )}`;

  return (
    <div
      ref={rootRef}
      className="landing"
      data-open={open}
      data-scrolled={scrolled || menuOpen}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && menuOpen) {
          setMenuOpen(false);
          menuButton.current?.focus();
        }
      }}
      inert={!open}
      tabIndex={-1}
      onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 12)}
    >
      <a className="landing-skip" href="#landing-main" onClick={scrollTo('landing-main')}>
        {copy.skipToContent}
      </a>

      <header className="landing-nav">
        <a className="landing-mark" href="#landing-top" onClick={scrollTo('landing-top')}>
          <span className="landing-mark-name">Caty Erhard</span>
          <span className="landing-mark-sub">San Pedro Garza García</span>
        </a>
        <nav id="landing-links" aria-label={copy.navAria} className="landing-links" data-visible={menuOpen}>
          <a href="#trayectoria" onClick={scrollTo('trayectoria')}>{copy.navStory}</a>
          <a href="#asesoria" onClick={scrollTo('asesoria')}>{copy.navAdvisory}</a>
          <a href="#comunidades" onClick={scrollTo('comunidades')}>{copy.navCommunities}</a>
          <a href="#residencias" onClick={scrollTo('residencias')}>{copy.navResidences}</a>
          <a href="#contacto" onClick={scrollTo('contacto')}>{copy.navContact}</a>
        </nav>
        <div className="landing-nav-end">
          <div role="group" aria-label={ui.langSwitcherAria} className="landing-lang">
            {(['es', 'en'] as const).map((code) => (
              <button
                key={code}
                type="button"
                lang={code}
                aria-pressed={lang === code}
                onClick={() => onChangeLang(code)}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
          <a className="landing-nav-cta" href="#contacto" onClick={scrollTo('contacto')}>
            {copy.navContact} <ArrowUpRight aria-hidden="true" />
          </a>
          <button className="landing-menu" type="button" ref={menuButton}
            aria-controls="landing-links" aria-expanded={menuOpen} aria-label={menuOpen ? ui.close : copy.menu}
            onClick={() => setMenuOpen(!menuOpen)}>
            {menuOpen ? <X /> : <Menu />}
          </button>
        </div>
      </header>

      <main id="landing-main" inert={menuOpen}>
        <section id="landing-top" className="landing-hero">
          <div className="landing-hero-media" aria-hidden="true">
            <img key={featured.id} src={featured.cover} alt="" fetchPriority="high" decoding="async" />
          </div>
          <div className="landing-hero-copy">
            <p className="landing-eyebrow">{copy.heroEyebrow}</p>
            <h1 className="landing-hero-title">
              {copy.heroTitleLead} <em>{copy.heroTitleAccent}</em>
            </h1>
            <p className="landing-hero-lede">{copy.heroLede}</p>
            <div className="landing-hero-actions">
              <button type="button" className="landing-btn desktop-only" onClick={() => onEnterMap({ preset: 'municipio' })}>
                <Layers aria-hidden="true" /> {copy.heroPrimary} <ArrowUpRight aria-hidden="true" />
              </button>
              <a className="landing-btn mobile-only" href="#residencias" onClick={scrollTo('residencias')}>
                {copy.mobileBrowse} <ArrowDown aria-hidden="true" />
              </a>
              <button type="button" className="quiz-trigger" lang="es-MX" aria-haspopup="dialog" onClick={onOpenQuiz}>
                ¿Qué zona va contigo? <ArrowRight size={18} aria-hidden="true" />
              </button>
              {mapStatus}
            </div>
          </div>
          <div className="landing-hero-foot">
            <a href="#trayectoria" onClick={scrollTo('trayectoria')}>
              <ArrowDown aria-hidden="true" /> {copy.heroSecondary}
            </a>
            <div className="landing-plates">
              <button type="button" className="landing-plate-name" aria-live="polite"
                onClick={() => onEnterMap({ tower: featured.id })}>
                <span>0{plate + 1}</span> {featured.name}
                <ArrowUpRight aria-hidden="true" />
              </button>
              <button type="button" aria-label={ui.prevPhotoAria} onClick={() => step(-1)}><ArrowLeft /></button>
              <button type="button" aria-label={ui.nextPhotoAria} onClick={() => step(1)}><ArrowRight /></button>
            </div>
          </div>
        </section>

        <section id="trayectoria" className="landing-section landing-story">
          <figure className="landing-portrait" data-reveal>
            <div><img src="/assets/brand/caty-portrait.webp" alt={copy.portraitAlt} loading="lazy" decoding="async" /></div>
            <figcaption>Caty Erhard <span>Ametría Inmobiliaria</span></figcaption>
          </figure>
          <div className="landing-story-copy" data-reveal>
            <p className="landing-eyebrow">{copy.storyEyebrow}</p>
            <h2 className="landing-h2">{copy.storyTitle} <em>{copy.storyAccent}</em></h2>
            <p className="landing-body">{copy.storyBody}</p>
            <p className="landing-body">{copy.storyTeam}</p>
            <h3 className="landing-eyebrow landing-recognitions-title">{copy.recognitionsTitle}</h3>
            <dl className="landing-recognitions">
              {copy.recognitions.map(({ name, detail }) => (
                <div key={name}><dt>{name}</dt><dd>{detail}</dd></div>
              ))}
            </dl>
          </div>
        </section>

        {/* Philosophy */}
        <section className="landing-quote" aria-labelledby="landing-quote-label">
          <p id="landing-quote-label" className="landing-eyebrow">{copy.quoteEyebrow}</p>
          <blockquote data-reveal>
            <p>“{copy.quote}”</p>
            <footer>Caty Erhard</footer>
          </blockquote>
        </section>

        {/* Who she serves */}
        <section id="asesoria" className="landing-section landing-advisory">
          <header className="landing-section-head" data-reveal>
            <p className="landing-eyebrow">{copy.advisoryEyebrow}</p>
            <h2 className="landing-h2">{copy.advisoryTitle}</h2>
          </header>
          <ol className="landing-pillars">
            {copy.pillars.map((pillar, i) => (
              <li key={ROMAN[i]} data-reveal>
                <span className="landing-numeral">{ROMAN[i]}</span>
                <h3>{pillar.title}</h3>
                <p>{pillar.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Communities */}
        <section id="comunidades" className="landing-section landing-communities">
          <header className="landing-communities-head" data-reveal>
            <p className="landing-eyebrow">{copy.communitiesEyebrow}</p>
            <h2 className="landing-h2">“{copy.communitiesTitle}”</h2>
            <span>Caty Erhard</span>
          </header>
          <ul className="landing-community-grid">
            {copy.communities.map((community, i) => (
              <li key={community.name} data-reveal>
                <span className="landing-community-index">0{i + 1}</span>
                <h3>{community.name}</h3>
                <p>{community.body}</p>
              </li>
            ))}
          </ul>
          <button type="button" className="landing-community-link desktop-only"
            onClick={() => onEnterMap({ preset: 'arboleda' })}>
            {copy.communityMapLink} <ArrowUpRight aria-hidden="true" />
          </button>
        </section>

        {/* Residences on the 3D map */}
        <section id="residencias" className="landing-section landing-residences">
          <header className="landing-residences-head" data-reveal>
            <div>
              <p className="landing-eyebrow">{copy.residencesEyebrow}</p>
              <h2 className="landing-h2">{copy.residencesTitle}</h2>
            </div>
            <p className="landing-body">{copy.residencesBody}</p>
          </header>

          {/* Editorial Filter & Currency Bar */}
          <div className="landing-portfolio-bar" data-reveal>
            <div className="landing-filter-tabs" role="group" aria-label={copy.filterAria}>
              {filterOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={filter === opt.id}
                  onClick={() => {
                    onClearHighlightedHouse?.();
                    setFilter(opt.id);
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="landing-currency-bar">
              {currency === 'USD' && <span className="landing-usd-note">{ui.usdRefNote}</span>}
              <div className="landing-currency-switch" role="group" aria-label={ui.currencyAria}>
                {(['MXN', 'USD'] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={currency === code}
                    onClick={() => onChangeCurrency(code)}
                  >
                    {code}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredTowers.length > 0 && (
            <ul className="landing-residence-grid">
              {filteredTowers.map((tower, i) => {
                const primaryUnit = tower.matchingUnits[0];
                const isSaved = shortlist.includes(primaryUnit.id);
                return (
                  <li key={tower.id} className="landing-residence-item" data-reveal data-revealed="true">
                    <button
                      type="button"
                      className="landing-card-bookmark"
                      aria-pressed={isSaved}
                      aria-label={isSaved ? ui.savedShortlist : ui.saveShortlist}
                      title={isSaved ? ui.savedShortlist : ui.saveShortlist}
                      onClick={() => onToggleShortlist(primaryUnit.id)}
                    >
                      <Bookmark size={15} fill={isSaved ? 'currentColor' : 'none'} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="landing-residence-card-btn"
                      onClick={() => onEnterMap({ tower: tower.id, unitId: primaryUnit.id })}
                    >
                      <span className="landing-residence-photo">
                        <img src={tower.preview} alt="" loading="lazy" decoding="async" />
                        <span>0{i + 1}</span>
                      </span>
                      <span className="landing-residence-name">
                        {tower.name} <ArrowUpRight aria-hidden="true" />
                      </span>
                      {tower.matchingUnits.map((unit) => (
                        <span key={unit.id} className="landing-residence-meta">
                          <span>
                            {unit.totalAreaM2} m²
                            <small className="landing-meta-ppm2">
                              {' '}· {formatPricePerM2(unit.priceMxn, unit.totalAreaM2, unit.operation, currency, lang)}
                            </small>
                          </span>
                          <span>{formatCurrencyPrice(unit.priceMxn, unit.operation, currency, lang)}</span>
                        </span>
                      ))}
                      <span className="landing-residence-link">
                        <span className="desktop-only">{copy.viewOnMap}</span>
                        <span className="mobile-only">{copy.viewDetails}</span>
                        <ArrowRight aria-hidden="true" />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Caty Erhard's direct San Pedro single-family homes (private addresses kept off the 3D map) */}
          {showHouses && (
            <div className="landing-houses" data-compact={filter === 'houses'} data-reveal data-revealed="true">
              <div className="landing-houses-head">
                <div>
                  <p className="landing-eyebrow">{copy.housesEyebrow}</p>
                  <h3 className="landing-houses-title">{copy.housesTitle}</h3>
                </div>
                <p className="landing-body">{copy.housesNote}</p>
              </div>
              <ul className="landing-house-grid">
                {SAN_PEDRO_HOUSES.map((house) => {
                  const isSaved = shortlist.includes(house.id);
                  const isCopied = copiedHouseId === house.id;
                  const houseWa = `https://wa.me/${CATY_CONTACT.whatsappDigits}?text=${encodeURIComponent(
                    lang === 'es'
                      ? `Hola Caty, me interesa información sobre ${house.title.es} (${house.ebId}).`
                      : `Hi Caty, I would like information about ${house.title.en} (${house.ebId}).`
                  )}`;
                  return (
                    <li
                      key={house.id}
                      id={`house-${house.id}`}
                      className="landing-house-card"
                      data-highlighted={highlightedHouseId === house.id}
                    >
                      <div className="landing-house-media">
                        <button
                          type="button"
                          className="landing-house-photo"
                          aria-label={`${copy.viewGallery}: ${house.title[lang]}`}
                          onClick={() => onOpenLightbox?.(house.photos, 0, house.title[lang])}
                        >
                          <img src={house.photos[0]} alt={house.title[lang]} loading="lazy" decoding="async" />
                          <span>{house.ebId}</span>
                        </button>
                        <button
                          type="button"
                          className="landing-card-bookmark"
                          aria-pressed={isSaved}
                          aria-label={isSaved ? ui.savedShortlist : ui.saveShortlist}
                          title={isSaved ? ui.savedShortlist : ui.saveShortlist}
                          onClick={() => onToggleShortlist(house.id)}
                        >
                          <Bookmark size={15} fill={isSaved ? 'currentColor' : 'none'} aria-hidden="true" />
                        </button>
                      </div>
                      <div className="landing-house-body">
                        <p className="landing-house-zone">{house.zone}</p>
                        <h4 className="landing-house-name">{house.title[lang]}</h4>
                        <p className="landing-house-summary">{house.summary[lang]}</p>
                        <div className="landing-residence-meta">
                          <span>
                            {house.constructionM2} m² · {house.lotM2.toLocaleString('en-US')} m²
                            <small className="landing-meta-ppm2">
                              {' '}· {formatPricePerM2(house.priceMxn, house.constructionM2, 'sale', currency, lang)}
                            </small>
                          </span>
                          <span>{formatCurrencyPrice(house.priceMxn, 'sale', currency, lang)}</span>
                        </div>
                        <div className="landing-house-actions">
                          <button
                            type="button"
                            className="landing-residence-link"
                            onClick={() => onOpenLightbox?.(house.photos, 0, house.title[lang])}
                          >
                            {copy.viewGallery} ({house.photos.length}) <ArrowRight aria-hidden="true" />
                          </button>
                          {house.walkthroughVideoUrl && (
                            <button
                              type="button"
                              className="landing-residence-link landing-house-video-btn"
                              onClick={() => onOpenHouseVideo?.(house)}
                            >
                              <Play size={13} aria-hidden="true" /> {copy.viewWalkthrough}
                            </button>
                          )}
                          <a
                            href={houseWa}
                            target="_blank"
                            rel="noreferrer"
                            className="landing-residence-link landing-house-wa"
                          >
                            {copy.inquirePrivate} <ArrowUpRight aria-hidden="true" />
                          </a>
                        </div>
                        <div className="landing-house-tools">
                          <button
                            type="button"
                            onClick={() => handleCopyHouseLink(house.id)}
                            data-copied={isCopied}
                          >
                            {isCopied ? <Check size={13} aria-hidden="true" /> : <Link2 size={13} aria-hidden="true" />}
                            <span>{isCopied ? ui.linkCopied : ui.copyLink}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onPrintDossier?.({ kind: 'house', house })}
                          >
                            <FileDown size={13} aria-hidden="true" />
                            <span>{ui.downloadDossier}</span>
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <p className="landing-fineprint">{copy.availabilityNote}</p>

          <div className="landing-map-band desktop-only" data-reveal>
            <div>
              <h2>{copy.mapBandTitle}</h2>
              <p>{copy.mapBandBody}</p>
            </div>
            <div className="landing-map-band-action">
              <button type="button" className="landing-btn landing-btn-gold" onClick={() => onEnterMap({ preset: 'municipio' })}>
                {copy.heroPrimary}
                <ArrowRight aria-hidden="true" />
              </button>
              {mapStatus}
            </div>
          </div>
        </section>

        {/* Contact */}
        <section id="contacto" className="landing-section landing-contact">
          <div data-reveal>
            <p className="landing-eyebrow">{copy.contactEyebrow}</p>
            <h2 className="landing-h2 landing-contact-title">{copy.contactTitle}</h2>
            <p className="landing-body">{copy.contactBody}</p>
            <div className="landing-contact-actions">
              <a className="landing-btn landing-btn-dark" href={whatsappHref} target="_blank" rel="noreferrer">
                {copy.contactCta}
                <ArrowUpRight aria-hidden="true" />
              </a>
              <button
                type="button"
                className="landing-btn landing-btn-outline"
                onClick={downloadCatyVCard}
              >
                <UserPlus aria-hidden="true" />
                {copy.saveContactCta}
              </button>
            </div>
          </div>
          <dl className="landing-contact-list" data-reveal>
            <div>
              <dt><MessageCircle aria-hidden="true" />{copy.contactPhoneLabel}</dt>
              <dd><a href={whatsappHref} target="_blank" rel="noreferrer">{CATY_CONTACT.phoneDisplay}</a></dd>
            </div>
            <div>
              <dt><Mail aria-hidden="true" />{copy.contactEmailLabel}</dt>
              <dd><a href={`mailto:${CATY_CONTACT.email}`}>{CATY_CONTACT.email}</a></dd>
            </div>
            <div>
              <dt><InstagramGlyph />{copy.contactInstagramLabel}</dt>
              <dd><a href={INSTAGRAM_URL} target="_blank" rel="noreferrer">@catyerhard</a></dd>
            </div>
            <div>
              <dt><MapPin aria-hidden="true" />{copy.contactLocationLabel}</dt>
              <dd>{copy.contactLocation}</dd>
            </div>
          </dl>
        </section>
      </main>

      <footer className="landing-footer" inert={menuOpen}>
        <p className="landing-footer-mark">
          Caty Erhard
          <span>{copy.footerTagline}</span>
        </p>
        <p className="landing-footer-team">
          <img src="/assets/brand/ametria-logo.png" alt="Ametría Inmobiliaria" />
        </p>
        <p className="landing-footer-legal">© {new Date().getFullYear()} Caty Erhard</p>
      </footer>
    </div>
  );
};
