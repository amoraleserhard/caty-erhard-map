import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Monitor } from 'lucide-react';
import {
  CuratedHouseListing,
  Language,
  PropertyListing,
  TimeOfDay,
  TowerId,
  getListingsForTower,
} from './data/listings';
import { landingT, t } from './data/i18n';
import { CameraPreset, CameraPresetKey, SceneManifest } from './types/scene';
import { SceneErrorBoundary } from './components/scene/SceneErrorBoundary';
import { TopBrandBar } from './components/hud/TopBrandBar';
import { CityFocus, CityLayers, focusCamera, Landmark, municipio, zones } from './data/sanPedroZones';
import { ZoneExplorerPanel } from './components/hud/ZoneExplorerPanel';
import { AmetriaPropertyModal } from './components/drawer/AmetriaPropertyModal';
import type { AmetriaListing } from './components/scene/AmetriaListingsLayer3D';
import {
  catalog, matchesFilter, PropertyPinFilter, PropertySidebar, type CatalogFilter, type MapProperty,
} from './components/hud/PropertySidebar';
import { isMapUnlocked, loadContact, ZoneMatchModal } from './components/quiz/ZoneMatchModal';
import { ControlDock } from './components/hud/ControlDock';
import { ShortlistBar } from './components/hud/ShortlistBar';
import { CatyLandingPage, LandingMapTarget } from './components/landing/CatyLandingPage';
import { PrintableDossier, PrintableProperty } from './components/print/PrintableDossier';
import {
  Currency,
  loadShortlist,
  parseInitialDeepLink,
  saveShortlist,
  syncBrowserUrl,
} from './utils/propertyHelpers';

const AmetriaListingsLayer3D = lazy(() =>
  import('./components/scene/AmetriaListingsLayer3D').then(m => ({ default: m.AmetriaListingsLayer3D }))
);
const SanPedroSkyline = lazy(() => import('./components/scene/SanPedroSkyline'));
const ListingDrawer = lazy(() =>
  import('./components/drawer/ListingDrawer').then((m) => ({ default: m.ListingDrawer }))
);
const PhotoLightbox = lazy(() =>
  import('./components/drawer/PhotoLightbox').then((m) => ({ default: m.PhotoLightbox }))
);
const HouseWalkthroughModal = lazy(() =>
  import('./components/drawer/HouseWalkthroughModal').then((m) => ({
    default: m.HouseWalkthroughModal,
  }))
);

const FALLBACK_MANIFEST: SceneManifest = {
  scaleMetersPerUnit: 5,
  cameraPresets: {
    overview: { position: [22, 68, 128], target: [8, 18, -6] },
    arboleda: { position: [-18, 38, 66], target: [-8, 18, 2] },
    skylineLow: { position: [68, 28, 86], target: [6, 22, -14] },
  },
  towers: {
    'torre-arbol': {
      modelUrl: 'models/tower-arbol.glb',
      center: [-22, 32, -8],
      pinPosition: [-22, 66, -8],
      cameraPosition: [-52, 46, 46],
      cameraTarget: [-20, 28, -8],
      heightUnits: 64,
    },
    'torre-dana': {
      modelUrl: '',
      center: [-25, 10.3, 10],
      pinPosition: [-25, 21.55, 10],
      cameraPosition: [-58, 22, -22],
      cameraTarget: [-25, 10.5, 10],
      heightUnits: 20.4,
    },
    'torre-la-nube': {
      modelUrl: '',
      center: [-11, 13.02, 24],
      pinPosition: [-11, 26.85, 24],
      cameraPosition: [-46, 25, -14],
      cameraTarget: [-11, 13, 24],
      heightUnits: 25.54,
    },
    'torre-dahlia': {
      modelUrl: 'models/tower-dahlia.glb',
      center: [6, 16, 12],
      pinPosition: [6, 34, 12],
      cameraPosition: [-16, 30, 56],
      cameraTarget: [6, 15, 12],
      heightUnits: 32,
    },
    'punto-central': {
      modelUrl: 'models/tower-punto-central.glb',
      center: [42, 26, -10],
      pinPosition: [42, 56, -10],
      cameraPosition: [74, 42, 46],
      cameraTarget: [42, 24, -10],
      heightUnits: 54,
    },
  },
  trafficPaths: [],
  emissiveMaterials: {
    hero: ['WindowGlow_Warm', 'WindowGlow_Soft', 'WindowGlow_Penthouse'],
    context: ['ContextWindowGlow'],
  },
};

function assetUrl(path: string) {
  return path.startsWith('/') ? import.meta.env.BASE_URL + path.slice(1) : path;
}

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

export const App: React.FC = () => {
  const initialLink = useMemo(() => parseInitialDeepLink(), []);

  // Only mount the heavy WebGL/3D Tiles scene at desktop/tablet width (>= 768px)
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );
  const opensMap = Boolean(initialLink.towerId || initialLink.map);
  const [view, setView] = useState<'landing' | 'map'>(() =>
    opensMap ? 'map' : 'landing'
  );
  const [shouldMountScene, setShouldMountScene] = useState(opensMap);
  const [quizOpen, setQuizOpen] = useState(false);
  const [unlocked, setUnlocked] = useState(isMapUnlocked);
  const [visitorName, setVisitorName] = useState(() => loadContact().name);
  const [pendingMapTarget, setPendingMapTarget] = useState<LandingMapTarget>();
  const [showProperties, setShowProperties] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [preview, setPreview] = useState<MapProperty | null>(null);
  const [propertyFilter, setPropertyFilter] = useState<CatalogFilter>('all');
  const [property, setProperty] = useState<AmetriaListing | null>(null);
  const openQuiz = () => {
    if (isDesktop) setShouldMountScene(true);
    setPendingMapTarget(undefined);
    setQuizOpen(true);
  };
  const [manifest, setManifest] = useState<SceneManifest | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneWarm, setSceneWarm] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [lang, setLang] = useState<Language>(() => initialLink.lang ?? 'es');
  const [currency, setCurrency] = useState<Currency>('MXN');
  const [shortlist, setShortlist] = useState<string[]>(() => loadShortlist());
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('golden');
  const [useGoogleTiles, setUseGoogleTiles] = useState(false);
  const [selectedTower, setSelectedTower] = useState<TowerId | null>(
    () => initialLink.towerId ?? null
  );
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(() => {
    if (initialLink.unitId) return initialLink.unitId;
    if (initialLink.towerId) return getListingsForTower(initialLink.towerId)[0]?.id ?? null;
    return null;
  });
  const [highlightedHouseId, setHighlightedHouseId] = useState<string | null>(
    () => initialLink.houseId ?? null
  );
  const [cityFocus, setCityFocus] = useState<CityFocus | null>(() => {
    const zone = zones.find(z => z.zone === initialLink.zone);
    return zone ? { zone } : null;
  });
  const [layers, setLayers] = useState<CityLayers>({
    zones: !initialLink.towerId,
    avenues: initialLink.zone ? 'zone' : 'off',
    landmarks: Boolean(initialLink.zone),
  });
  const [hoveredTower, setHoveredTower] = useState<TowerId | null>(null);
  const [activePreset, setActivePreset] = useState<CameraPresetKey | null>(() =>
    initialLink.towerId || initialLink.zone ? null : 'municipio'
  );
  const activeCamera = useMemo<CameraPreset>(() => {
    const target = property ?? preview;
    if (target && 'worldPos' in target) {
      const [x, y, z] = target.worldPos;
      return { position: [x + 46, y + 77, z - 112], target: [x, y, z] };
    }
    const scene = manifest ?? FALLBACK_MANIFEST;
    const tower = selectedTower ?? target?.towerId;
    if (tower) {
      const anchor = scene.towers[tower];
      return { position: anchor.cameraPosition, target: anchor.cameraTarget };
    }
    if (cityFocus) return focusCamera(cityFocus);
    return activePreset === 'municipio' ? municipio : scene.cameraPresets[activePreset ?? 'overview'];
  }, [manifest, selectedTower, cityFocus, activePreset, property, preview]);
  const [cameraTrigger, setCameraTrigger] = useState(0);
  const [showTraffic, setShowTraffic] = useState(true);
  const [tourActive, setTourActive] = useState(false);
  const [lightbox, setLightbox] = useState<{
    photos: string[];
    index: number;
    title: string;
  } | null>(null);
  const [activeHouseVideo, setActiveHouseVideo] = useState<CuratedHouseListing | null>(null);
  const [printableProperty, setPrintableProperty] = useState<PrintableProperty | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    saveShortlist(shortlist);
  }, [shortlist]);

  // Keep shareable URL cleanly updated whenever the active property or language changes.
  useEffect(() => {
    const activePropId =
      view === 'map' ? selectedUnitId : highlightedHouseId;
    syncBrowserUrl(activePropId, lang, view === 'map', cityFocus?.zone.zone);
  }, [view, selectedTower, selectedUnitId, highlightedHouseId, lang, cityFocus]);

  // Clear printable dossier after print dialog closes.
  useEffect(() => {
    const onAfterPrint = () => setPrintableProperty(null);
    window.addEventListener('afterprint', onAfterPrint);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, []);

  // Start after the first landing paint, independently of slow photos or fonts.
  useEffect(() => {
    if (!isDesktop || shouldMountScene) return;
    let timer: number | undefined;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => setShouldMountScene(true), 600);
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [isDesktop, shouldMountScene]);

  useEffect(() => {
    if (!isDesktop || !shouldMountScene || manifest) return;
    let cancelled = false;
    fetch(import.meta.env.BASE_URL + 'models/scene-manifest.json')
      .then((res) => (res.ok ? res.json() : FALLBACK_MANIFEST))
      .then((data: SceneManifest) => {
        if (cancelled) return;
        setManifest(data);
      })
      .catch(() => {
        if (!cancelled) {
          setManifest(FALLBACK_MANIFEST);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isDesktop, shouldMountScene, manifest]);

  const handleToggleShortlist = useCallback((id: string) => {
    setShortlist((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }, []);

  const handleSelectTower = useCallback(
    (towerId: TowerId, unitId?: string, fromSidebar: PropertyListing | null = null) => {
      setPreview(fromSidebar);
      setCityFocus(null);
      setLayers({ zones: false, avenues: 'off', landmarks: false });
      const defaultUnit = unitId ?? getListingsForTower(towerId)[0]?.id ?? null;
      setTourActive(false);
      setHighlightedHouseId(null);
      setSelectedTower(towerId);
      setSelectedUnitId(defaultUnit);
      setHoveredTower(null);
      setActivePreset(null);
      setCameraTrigger((n) => n + 1);
    },
    []
  );

  const handleSelectPreset = useCallback(
    (preset: CameraPresetKey) => {
      setPreview(null);
      setCityFocus(null);
      setLayers({ zones: preset === 'municipio', avenues: 'off', landmarks: false });
      setHoveredTower(null);
      setTourActive(false);
      setSelectedTower(null);
      setSelectedUnitId(null);
      setActivePreset(preset);
      setCameraTrigger((n) => n + 1);
    },
    []
  );

  const handleFocus = useCallback((focus: CityFocus) => {
    setPreview(null);
    if (window.innerWidth < 1180) setSidebarOpen(false);
    setTourActive(false);
    setSelectedTower(null);
    setSelectedUnitId(null);
    setHoveredTower(null);
    setActivePreset(null);
    setCityFocus(focus);
    setLayers(prev => ({
      zones: prev.zones || (!focus.avenue && !focus.landmark),
      avenues: prev.avenues === 'all' ? 'all' : 'zone',
      landmarks: !!focus.landmark || prev.landmarks,
    }));
    setCameraTrigger(n => n + 1);
  }, []);

  const handleProperty = useCallback((listing: AmetriaListing) => {
    const zone = zones.find(item => item.zone === listing.zoneId);
    if (zone) handleFocus({ zone });
    setProperty(listing);
  }, [handleFocus]);

  // Preview moves the existing camera rig without selecting a drawer unit or
  // writing a property deep link until the visitor actually opens the sheet.
  const handlePreview = (item: MapProperty) => {
    setTourActive(false);
    setHoveredTower(null);
    setCityFocus(null);
    setActivePreset(null);
    setPreview(item);
    setCameraTrigger(n => n + 1);
  };

  const handleDetails = (item: MapProperty) => {
    if ('towerId' in item) {
      handleSelectTower(item.towerId, item.id, item);
    } else {
      handlePreview(item);
      setProperty(item);
    }
  };

  const handleMapTower = (towerId: TowerId) => {
    if (preview && 'towerId' in preview && preview.towerId === towerId) {
      handleDetails(preview);
      return;
    }
    const match = getListingsForTower(towerId).find(unit => !showProperties || matchesFilter(unit, propertyFilter));
    if (match) handleSelectTower(towerId, match.id);
  };

  const handleLandmark = useCallback((landmark: Landmark) => {
    const tower = landmark.linkedTowerId;
    if (tower === 'torre-arbol' || tower === 'punto-central') {
      handleSelectTower(tower);
      return;
    }
    const zone = zones.find(z => z.zone === landmark.zone);
    if (zone) handleFocus({ zone, landmark });
  }, [handleFocus, handleSelectTower]);

  const handleToggleLayer = (layer: keyof CityLayers) => {
    setLayers(prev => {
      if (layer !== 'avenues') return { ...prev, [layer]: !prev[layer] };
      if (prev.avenues === 'all') return { ...prev, avenues: 'off' };
      if (prev.avenues === 'off' && cityFocus) return { ...prev, avenues: 'zone' };
      return { ...prev, avenues: 'all' };
    });
  };

  const handleToggleTour = () => {
    if (!tourActive) {
      setPreview(null);
      setCityFocus(null);
      setLayers({ zones: false, avenues: 'off', landmarks: false });
      setSelectedTower(null);
      setSelectedUnitId(null);
      setActivePreset(null);
      setHoveredTower(null);
    }
    setTourActive(!tourActive);
  };

  const handleTourStop = useCallback(() => {
    setTourActive(false);
  }, []);

  const handleCloseDrawer = useCallback(() => {
    // On mobile (< 768px), closing a property sheet returns smoothly to the landing page
    // instead of stranding the visitor on the desktop-only 3D advisory screen.
    if (!isDesktop) {
      setSelectedTower(null);
      setSelectedUnitId(null);
      setView('landing');
      return;
    }
    if (preview && 'towerId' in preview) {
      setSelectedTower(null);
      setSelectedUnitId(null);
      return;
    }
    handleSelectPreset('overview');
  }, [isDesktop, preview, handleSelectPreset]);

  const handleEnterMap = useCallback(
    (target?: LandingMapTarget) => {
      if (isDesktop) setShouldMountScene(true);
      if (view === 'landing' && !unlocked && !isMapUnlocked()) {
        setPendingMapTarget(target);
        setQuizOpen(true);
        return;
      }
      if (target && 'tower' in target) {
        handleSelectTower(target.tower, target.unitId);
      } else {
        handleSelectPreset(target?.preset ?? 'municipio');
      }
      setView('map');
    },
    [isDesktop, view, unlocked, handleSelectTower, handleSelectPreset]
  );

  const handleReturnHome = useCallback(() => {
    setTourActive(false);
    setHoveredTower(null);
    setLightbox(null);
    setActiveHouseVideo(null);
    setSelectedTower(null);
    setSelectedUnitId(null);
    setHighlightedHouseId(null);
    setCityFocus(null);
    setPreview(null);
    setSidebarOpen(false);
    setView('landing');
  }, []);

  const handleSelectShortlistEntry = useCallback(
    (entry: { id: string; towerId?: TowerId; isHouse: boolean }) => {
      if (entry.isHouse) {
        setTourActive(false);
        setSelectedTower(null);
        setSelectedUnitId(null);
        setView('landing');
        setHighlightedHouseId(entry.id);
      } else if (entry.towerId) {
        handleEnterMap({ tower: entry.towerId, unitId: entry.id });
      }
    },
    [handleEnterMap]
  );

  const handlePrintDossier = useCallback((item: PrintableProperty) => {
    setPrintableProperty(item);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('.print-dossier img'));
        const waitForImages = Promise.all(
          imgs.map((img) => {
            if (img.complete && img.naturalWidth > 0) {
              return img.decode().catch(() => {});
            }
            return new Promise<void>((resolve) => {
              const done = () => {
                img.decode().catch(() => {}).finally(resolve);
              };
              img.addEventListener('load', done, { once: true });
              img.addEventListener('error', () => resolve(), { once: true });
            });
          })
        );
        const timeout = new Promise<void>((resolve) => window.setTimeout(resolve, 2000));
        Promise.race([waitForImages, timeout]).finally(() => {
          window.print();
        });
      });
    });
  }, []);

  const handleSceneWarm = useCallback(() => setSceneWarm(true), []);

  const handleSceneReady = useCallback(() => {
    setSceneReady(true);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === 'es' ? 'es-MX' : lang;
    document.title = view === 'landing' ? landingT(lang).docTitle : t(lang).mapDocTitle;
  }, [lang, view]);

  useEffect(() => {
    document.body.style.cursor = hoveredTower ? 'pointer' : 'auto';
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, [hoveredTower]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || quizOpen || view !== 'map' || lightbox || activeHouseVideo || property) return;
      if (selectedTower) handleCloseDrawer();
      else if (sidebarOpen) setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, quizOpen, lightbox, activeHouseVideo, property, sidebarOpen, selectedTower, handleCloseDrawer]);

  const copy = t(lang);
  const mapReady = sceneReady && !sceneFailed && (sceneWarm || !showProperties || view === 'map');

  return (
    <>
      <main
        className="map-app"
        data-drawer={Boolean(selectedTower)}
        data-pins={showProperties}
        data-view={view}
        data-printing-dossier={Boolean(printableProperty)}
      >
        {/* 3D Interactive Skyline Viewport — lazy-loaded after hero paint */}
        <div className="map-scene" inert={view === 'landing'}>
          <SceneErrorBoundary lang={lang} onError={() => setSceneFailed(true)}>
            {isDesktop && shouldMountScene && manifest && (
              <Suspense fallback={null}>
                <SanPedroSkyline
                  manifest={manifest}
                  extraOverlay={showProperties && !selectedTower && !tourActive && (
                    <AmetriaListingsLayer3D filter={propertyFilter === 'caty' ? 'all' : propertyFilter} showZones={layers.zones}
                      onWarm={view === 'landing' && !sceneWarm ? handleSceneWarm : undefined}
                      onSelect={handleProperty} />
                  )}
                  timeOfDay={timeOfDay}
                  selectedTower={selectedTower}
                  hoveredTower={hoveredTower ?? (preview && 'towerId' in preview ? preview.towerId : null)}
                  activeCamera={activeCamera}
                  layers={layers}
                  focus={cityFocus}
                  onFocusCity={handleFocus}
                  onLandmark={handleLandmark}
                  cameraTrigger={cameraTrigger}
                  showTraffic={showTraffic}
                  tourActive={tourActive}
                  useGoogleTiles={useGoogleTiles}
                  googleMapsApiKey={GOOGLE_MAPS_API_KEY}
                  paused={view === 'landing'}
                  lang={lang}
                  onSelectTower={handleMapTower}
                  onHoverTower={setHoveredTower}
                  onSceneReady={handleSceneReady}
                  onTourStop={handleTourStop}
                  onTourTimeOfDay={setTimeOfDay}
                />
              </Suspense>
            )}
          </SceneErrorBoundary>
        </div>

        {isDesktop && !sceneReady && !sceneFailed && (
          <div className="map-loader" role="status">
            <span className="brand-name">Caty Erhard</span>
            <span className="brand-city">San Pedro Garza García</span>
          </div>
        )}

        {/* Desktop-only advisory on narrow screens when no residence sheet is open */}
        {view === 'map' && !selectedTower && !cityFocus && (
          <div className="fixed inset-0 z-50 bg-[#0c1018]/96 backdrop-blur-xl flex md:hidden flex-col items-center justify-center text-center p-8 gap-4">
            <Monitor className="w-10 h-10 text-[#c8a97e]" />
            <h2 className="font-serif-editorial text-3xl text-[#f6f2ea]">
              {copy.desktopNoticeTitle}
            </h2>
            <p className="text-sm text-[#f6f2ea]/72 max-w-sm leading-relaxed">
              {copy.desktopNoticeBody}
            </p>
            <a
              href="https://catyerhard.com/"
              className="mt-2 px-5 py-2.5 bg-[#c8a97e] text-[#0e1116] text-xs font-semibold tracking-wider uppercase"
            >
              catyerhard.com
            </a>
            <button
              type="button"
              onClick={handleReturnHome}
              className="inline-flex items-center gap-2 text-xs tracking-wider uppercase text-[#f6f2ea]/80 hover:text-[#c8a97e]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {copy.backHome}
            </button>
          </div>
        )}

        {/* Map chrome stays out of the tab order while the landing page is showing */}
        <div className="map-chrome" inert={view === 'landing'}>
          {/* Top Editorial Header */}
          <TopBrandBar
            lang={lang}
            onToggleLang={setLang}
            onReturnHome={handleReturnHome}
            onOpenQuiz={openQuiz}
          />

          {(isDesktop || cityFocus) && view === 'map' && !selectedTower && !tourActive && (
            <ZoneExplorerPanel
              key={cityFocus?.landmark?.id ?? cityFocus?.zone.zone ?? 'city'}
              focus={cityFocus}
              mobile={!isDesktop}
              onOpenQuiz={openQuiz}
              onFocusCity={handleFocus}
              onReset={() => handleSelectPreset('municipio')}
              onTower={handleSelectTower}
              onLandmark={handleLandmark}
            />
          )}

          {showProperties && <PropertyPinFilter filter={propertyFilter} />}
          {isDesktop && view === 'map' && sidebarOpen && !tourActive && (
            <PropertySidebar
              lang={lang}
              filter={propertyFilter}
              activeId={preview?.id}
              onFilter={filter => {
                setShowProperties(true);
                setPropertyFilter(filter);
                if (preview && !matchesFilter(preview, filter)) handleSelectPreset('municipio');
              }}
              onPreview={handlePreview}
              onDetails={handleDetails}
              onClose={() => setSidebarOpen(false)}
            />
          )}
          <ControlDock
            layers={layers}
            onToggleLayer={handleToggleLayer}
            propertyCount={catalog.filter(item => matchesFilter(item, propertyFilter)).length}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => {
              if (!sidebarOpen) setShowProperties(true);
              setSidebarOpen(open => !open);
            }}
            showProperties={showProperties}
            onToggleProperties={() => setShowProperties(value => !value)}
            lang={lang}
            timeOfDay={timeOfDay}
            activePreset={activePreset}
            selectedTower={selectedTower}
            showTraffic={showTraffic}
            tourActive={tourActive}
            hasGoogleTilesKey={Boolean(GOOGLE_MAPS_API_KEY)}
            useGoogleTiles={useGoogleTiles}
            onChangeTimeOfDay={(mode) => {
              setTourActive(false);
              setTimeOfDay(mode);
            }}
            onSelectPreset={handleSelectPreset}
            onToggleTraffic={() => setShowTraffic((v) => !v)}
            onToggleTour={handleToggleTour}
            onToggleGoogleTiles={() => setUseGoogleTiles((v) => !v)}
          />

          {/* Right Listing Drawer (full-screen residence sheet on mobile) */}
          {selectedTower && (
            <Suspense fallback={null}>
              <ListingDrawer
                key={selectedTower}
                towerId={selectedTower}
                initialUnitId={selectedUnitId}
                lang={lang}
                currency={currency}
                shortlist={shortlist}
                onToggleCurrency={setCurrency}
                onToggleShortlist={handleToggleShortlist}
                onUnitChange={setSelectedUnitId}
                onPrintDossier={handlePrintDossier}
                onClose={handleCloseDrawer}
                onOpenLightbox={(photos, index, title) =>
                  setLightbox({ photos, index, title })
                }
              />
            </Suspense>
          )}
        </div>

        {property && (
          <AmetriaPropertyModal property={property} visitorName={visitorName}
            onClose={() => setProperty(null)} onVideo={setActiveHouseVideo} />
        )}

        {/* Fullscreen Photo Lightbox */}
        {lightbox && (
          <Suspense fallback={null}>
            <PhotoLightbox
              photos={lightbox.photos}
              currentIndex={lightbox.index}
              title={lightbox.title}
              lang={lang}
              onClose={() => setLightbox(null)}
              onChangeIndex={(nextIdx) =>
                setLightbox((prev) => (prev ? { ...prev, index: nextIdx } : null))
              }
            />
          </Suspense>
        )}

        {/* Single-Family House Flow Walkthrough Modal */}
        {activeHouseVideo && (
          <Suspense fallback={null}>
            <HouseWalkthroughModal
              house={{
                ...activeHouseVideo,
                photos: activeHouseVideo.photos.map(assetUrl),
                walkthroughVideoUrl: activeHouseVideo.walkthroughVideoUrl && assetUrl(activeHouseVideo.walkthroughVideoUrl),
              }}
              lang={lang}
              onClose={() => setActiveHouseVideo(null)}
            />
          </Suspense>
        )}

        {/* Caty Erhard landing page, layered over the warming 3D map */}
        <CatyLandingPage
          lang={lang}
          currency={currency}
          shortlist={shortlist}
          highlightedHouseId={highlightedHouseId}
          open={view === 'landing'}
          mapReady={mapReady}
          onChangeLang={setLang}
          onChangeCurrency={setCurrency}
          onToggleShortlist={handleToggleShortlist}
          onClearHighlightedHouse={() => setHighlightedHouseId(null)}
          onEnterMap={handleEnterMap}
          onOpenQuiz={openQuiz}
          onOpenLightbox={(photos, index, title) =>
            setLightbox({ photos, index, title })
          }
          onOpenHouseVideo={setActiveHouseVideo}
          onPrintDossier={handlePrintDossier}
        />

        {quizOpen && (
          <ZoneMatchModal
            gateMode={view === 'landing' && !unlocked}
            mapReady={mapReady}
            onClose={() => {
              setQuizOpen(false);
              setPendingMapTarget(undefined);
            }}
            onViewZone={(zone, name) => {
              setUnlocked(true);
              setVisitorName(name);
              setQuizOpen(false);
              setPendingMapTarget(undefined);
              setShouldMountScene(true);
              if (pendingMapTarget && 'tower' in pendingMapTarget) {
                handleSelectTower(pendingMapTarget.tower, pendingMapTarget.unitId);
              } else {
                handleFocus({ zone });
              }
              setView('map');
            }}
          />
        )}

        {/* Floating shortlist dock (only appears when >= 1 property is saved) */}
        {!lightbox && !activeHouseVideo && (
          <ShortlistBar
            ids={shortlist}
            lang={lang}
            currency={currency}
            onRemove={handleToggleShortlist}
            onClear={() => setShortlist([])}
            onSelectEntry={handleSelectShortlistEntry}
          />
        )}
      </main>

      {/* Clean 1-page printable PDF brochure (visible only in @media print) */}
      <PrintableDossier item={printableProperty} lang={lang} currency={currency} />
    </>
  );
};

export default App;
