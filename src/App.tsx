import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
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
import { MapWatermark } from './components/hud/MapWatermark';
import { NorthCompassRose } from './components/hud/NorthCompassRose';
import { StreetLegendPanel } from './components/hud/StreetLegendPanel';
import {
  Avenue,
  CityFocus,
  CityLayers,
  focusCamera,
  Landmark,
  municipio,
  primaryZoneForStreet,
  Zone,
  zones,
} from './data/sanPedroZones';
import { buildZoneRevealSteps, phaseStartStep, type ZoneRevealState } from './data/zoneReveal';
import type { SanPedroCrossing } from './data/sanPedroCrossings';
import { ZoneExplorerPanel } from './components/hud/ZoneExplorerPanel';
import { ZoneRevealPlayer } from './components/hud/ZoneRevealPlayer';
import { AmetriaPropertyModal } from './components/drawer/AmetriaPropertyModal';
import type { AmetriaListing } from './components/scene/AmetriaListingsLayer3D';
import {
  catalog, matchesFilter, PropertyPinFilter, PropertySidebar, type CatalogFilter, type MapProperty,
} from './components/hud/PropertySidebar';
import { loadContact, ZoneMatchModal } from './components/quiz/ZoneMatchModal';
import { ControlDock, type MapPanel } from './components/hud/ControlDock';
import { ShortlistBar } from './components/hud/ShortlistBar';
import { MapBuildingShowcaseHud } from './components/hud/MapBuildingShowcaseHud';
import { CatyLandingPage, LandingMapTarget } from './components/landing/CatyLandingPage';
import {
  ARBOL_CUTAWAY_CAMERA,
  ARBOL_EXTERIOR_CAMERA,
  MapBuildingMode,
  MapBuildingShowcaseState,
  ShowcaseFloorBand,
} from './data/omnyaShowcase';
import { VideoGalleryView } from './components/videos/VideoGalleryView';
import { PrintableDossier, PrintableProperty } from './components/print/PrintableDossier';
import {
  Currency,
  formatCurrencyPrice,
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

// The city runs east–west. Looking along that axis keeps the numbered
// zones spread across the long edge of a portrait phone.
const portraitCity: CameraPreset = {
  position: [154, 1833, -196],
  target: [-490, 0, -40],
};

// World north is -Z. Keep the full-city distance so the scene's viewport
// fitting still applies when the user asks to put north at the top.
const northUpCity: CameraPreset = {
  position: [-600, 2050, 1450],
  target: municipio.target,
};

// Oblique panorama from northern San Pedro looking SSW down the Av. Gómez Morín /
// Roberto Garza Sada / Chipinque corridor toward La M (matching caty-la-m-7.jpg angle).
const sierraMadreCity: CameraPreset = {
  position: [-145, 225, -420],
  target: [-355, 108, 860],
};

// Oblique panorama from western/central San Pedro looking east across Arboleda,
// Club Campestre, and Valle Oriente toward Monterrey and Cerro de la Silla.
const monterreyCity: CameraPreset = {
  position: [-760, 250, 80],
  target: [680, 45, 110],
};

// Oblique view from southern San Pedro looking north toward Cerro de la Loma Larga.
const lomaLargaCity: CameraPreset = {
  position: [-300, 220, 480],
  target: [-140, 35, -620],
};

// Oblique view from central/eastern San Pedro looking west toward Cerro de la Huasteca.
const huastecaCity: CameraPreset = {
  position: [260, 240, -40],
  target: [-1220, 55, -70],
};

function initialMapLink() {
  const link = parseInitialDeepLink();
  if (link.towerId || link.houseId || link.zone) return link;
  const params = new URLSearchParams(window.location.search);
  const slug = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
  for (const key of ['zone', 'zona']) {
    const value = slug(params.get(key) ?? '');
    if (!value) continue;
    const match = zones.find(z => [String(z.zone), slug(z.name), slug(z.shortName)].includes(value));
    if (match) return { ...link, zone: match.zone, map: true };
  }
  return link;
}

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

export const App: React.FC = () => {
  const initialLink = useMemo(initialMapLink, []);

  const initialReveal = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('reveal') === '1' || params.get('reveal') === 'true';
  }, []);

  const opensMap = Boolean(initialLink.towerId || initialLink.map || initialReveal);
  const [view, setView] = useState<'landing' | 'map' | 'videos'>(() =>
    initialLink.videos ? 'videos' : opensMap ? 'map' : 'landing'
  );
  const [shouldMountScene, setShouldMountScene] = useState(opensMap);
  const [quizOpen, setQuizOpen] = useState(false);
  const [visitorName, setVisitorName] = useState(() => loadContact().name);
  const [showProperties, setShowProperties] = useState(true);
  const [panel, setPanel] = useState<MapPanel>(initialLink.zone ? 'zones' : null);
  const handlePanel = useCallback((next: MapPanel) => {
    if (next === 'properties') setShowProperties(true);
    setPanel(next);
  }, []);
  const [preview, setPreview] = useState<MapProperty | null>(null);
  const [propertyFilter, setPropertyFilter] = useState<CatalogFilter>('all');
  const [property, setProperty] = useState<AmetriaListing | null>(null);
  const openQuiz = () => {
    setPanel(null);
    setQuizOpen(true);
  };
  const [manifest, setManifest] = useState<SceneManifest | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [heroCoreReady, setHeroCoreReady] = useState(false);
  const [buildingShowcase, setBuildingShowcase] = useState<MapBuildingShowcaseState | null>(null);
  const [hoveredBuildingFloorId, setHoveredBuildingFloorId] = useState<string | null>(null);
  const [hoveredBuildingRoomId, setHoveredBuildingRoomId] = useState<string | null>(null);
  const [activeBuildingRoomId, setActiveBuildingRoomId] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const [tour3DActive, setTour3DActive] = useState(false);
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
  const [zoneReveal, setZoneReveal] = useState<ZoneRevealState | null>(() => {
    if (!initialReveal) return null;
    const zone = zones.find(z => z.zone === initialLink.zone) ?? zones[0];
    const params = new URLSearchParams(window.location.search);
    const stepParam = params.get('step');
    const steps = buildZoneRevealSteps(zone);
    let stepIndex = 0;
    if (stepParam === 'facts') {
      stepIndex = phaseStartStep(zone, 'facts');
    } else if (stepParam === 'street') {
      stepIndex = phaseStartStep(zone, 'street');
    } else if (stepParam !== null && stepParam !== '') {
      const parsed = Number(stepParam);
      if (Number.isInteger(parsed)) {
        stepIndex = Math.max(0, Math.min(steps.length - 1, parsed));
      }
    }
    return { zone, stepIndex, playing: false, cameraGuide: 'off' };
  });
  const [layers, setLayers] = useState<CityLayers>({
    zones: !initialLink.towerId,
    avenues: 'off',
    landmarks: false,
    crossings: !initialLink.towerId,
  });
  const [hoveredTower, setHoveredTower] = useState<TowerId | null>(null);
  const [activePreset, setActivePreset] = useState<CameraPresetKey | 'north' | null>(() =>
    initialLink.towerId || initialLink.zone ? null : 'municipio'
  );
  const [portraitQuery] = useState(() => window.matchMedia('(max-width: 767px) and (max-aspect-ratio: 3/5)'));
  const [portrait, setPortrait] = useState(portraitQuery.matches);
  useEffect(() => {
    const onChange = () => setPortrait(portraitQuery.matches);
    portraitQuery.addEventListener('change', onChange);
    return () => portraitQuery.removeEventListener('change', onChange);
  }, [portraitQuery]);
  const cityCamera = portrait ? portraitCity : municipio;
  const activeCamera = useMemo<CameraPreset>(() => {
    if (buildingShowcase?.towerId === 'torre-arbol') {
      return buildingShowcase.mode === 'cutaway' ? ARBOL_CUTAWAY_CAMERA : ARBOL_EXTERIOR_CAMERA;
    }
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
    if (zoneReveal) {
      const steps = buildZoneRevealSteps(zoneReveal.zone);
      const step = steps[Math.min(zoneReveal.stepIndex, steps.length - 1)] ?? steps[0];
      return step.phase === 'overview' ? cityCamera : zoneReveal.zone.cameraPreset;
    }
    if (cityFocus) return focusCamera(cityFocus);
    if (activePreset === 'north') return northUpCity;
    if (activePreset === 'sierraMadre') return sierraMadreCity;
    if (activePreset === 'monterrey') return monterreyCity;
    if (activePreset === 'lomaLarga') return lomaLargaCity;
    if (activePreset === 'huasteca') return huastecaCity;
    return activePreset === 'municipio' ? cityCamera : scene.cameraPresets[activePreset ?? 'overview'];
  }, [buildingShowcase, manifest, selectedTower, cityFocus, zoneReveal, activePreset, property, preview, cityCamera]);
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

  // The URL synchronizer writes the canonical numeric "zone" key.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has('zona')) {
      url.searchParams.delete('zona');
      window.history.replaceState(window.history.state, '', url);
    }
  }, []);

  useEffect(() => {
    saveShortlist(shortlist);
  }, [shortlist]);

  // Keep shareable URL cleanly updated whenever the active property or language changes.
  useEffect(() => {
    const activePropId =
      view === 'map' ? selectedUnitId : view === 'landing' ? highlightedHouseId : null;
    syncBrowserUrl(activePropId, lang, view, cityFocus?.zone.zone);
  }, [view, selectedTower, selectedUnitId, highlightedHouseId, lang, cityFocus]);

  // Clear printable dossier after print dialog closes.
  useEffect(() => {
    const onAfterPrint = () => setPrintableProperty(null);
    window.addEventListener('afterprint', onAfterPrint);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, []);

  // Mount the full SanPedroSkyline WebGL canvas strictly while view === 'map' so only
  // one city WebGL context runs at a time (hero and map share the same in-memory useGLTF cache).
  useEffect(() => {
    if (view === 'map') {
      if (!shouldMountScene) setShouldMountScene(true);
    } else {
      setSceneReady(false);
      setBuildingShowcase(null);
      setHoveredBuildingFloorId(null);
      setHoveredBuildingRoomId(null);
      setActiveBuildingRoomId(null);
    }
  }, [view, shouldMountScene]);

  useEffect(() => {
    if (!shouldMountScene || manifest) return;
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
  }, [shouldMountScene, manifest]);

  const handleToggleShortlist = useCallback((id: string) => {
    setShortlist((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }, []);

  const handleSelectTower = useCallback(
    (towerId: TowerId, unitId?: string, fromSidebar: PropertyListing | null = null) => {
      if (!fromSidebar) setPanel(null);
      setPreview(fromSidebar);
      setCityFocus(null);
      setLayers({ zones: false, avenues: 'off', landmarks: false, crossings: false });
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
    (preset: CameraPresetKey | 'north') => {
      setPreview(null);
      setCityFocus(null);
      setLayers({
        zones: preset === 'municipio' || preset === 'north',
        avenues: 'off',
        landmarks: false,
        crossings: preset === 'municipio' || preset === 'north' || preset === 'overview',
      });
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
    setPanel('zones');
    setTourActive(false);
    setSelectedTower(null);
    setSelectedUnitId(null);
    setHoveredTower(null);
    setActivePreset(null);
    setCityFocus(focus);
    setLayers(prev => ({
      zones: prev.zones || (!focus.avenue && !focus.landmark && !focus.crossing),
      // Selecting one street shows its route cleanly without enabling all 38.
      avenues: prev.avenues === 'all' ? 'all' : focus.avenue ? 'selected' : 'off',
      landmarks: !!focus.landmark || prev.landmarks,
      crossings: !!focus.crossing || prev.crossings,
    }));
    setCameraTrigger(n => n + 1);
  }, []);

  const handleSelectStreet = useCallback((avenue: Avenue | null) => {
    setPreview(null);
    setTourActive(false);
    setSelectedTower(null);
    setSelectedUnitId(null);
    setHoveredTower(null);
    if (!avenue) {
      setCityFocus(prev => (prev ? { zone: prev.zone } : null));
      setLayers(prev => ({
        ...prev,
        avenues: prev.avenues === 'all' ? 'all' : 'off',
      }));
      return;
    }
    const zone = primaryZoneForStreet(avenue.number);
    setActivePreset(null);
    setCityFocus({ zone, avenue });
    setLayers(prev => ({
      ...prev,
      avenues: prev.avenues === 'all' ? 'all' : 'selected',
    }));
    setCameraTrigger(n => n + 1);
  }, []);

  const handleProperty = useCallback((listing: AmetriaListing) => {
    const zone = zones.find(item => item.zone === listing.zoneId);
    if (zone) handleFocus({ zone });
    setPanel(null);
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

  const openTorreArbolShowcase = useCallback((initialMode: MapBuildingMode = 'tower') => {
    setPanel(null);
    setPreview(null);
    setZoneReveal(null);
    setCityFocus(null);
    setTourActive(false);
    setSelectedTower(null);
    setSelectedUnitId(null);
    setHoveredTower(null);
    setActivePreset(null);
    setHoveredBuildingFloorId(null);
    setHoveredBuildingRoomId(null);
    setActiveBuildingRoomId(null);
    setBuildingShowcase({
      towerId: 'torre-arbol',
      mode: initialMode,
      roofLifted: initialMode === 'cutaway',
    });
    setCameraTrigger((n) => n + 1);
  }, []);

  const handleCloseMapBuildingShowcase = useCallback(() => {
    setBuildingShowcase(null);
    setHoveredBuildingFloorId(null);
    setHoveredBuildingRoomId(null);
    setActiveBuildingRoomId(null);
    setActivePreset('overview');
    setCameraTrigger((n) => n + 1);
  }, []);

  const handleBuildingShowcaseMode = useCallback((nextMode: MapBuildingMode) => {
    setHoveredBuildingFloorId(null);
    setHoveredBuildingRoomId(null);
    setActiveBuildingRoomId(null);
    setBuildingShowcase((prev) =>
      prev
        ? { ...prev, mode: nextMode, roofLifted: nextMode === 'cutaway' }
        : { towerId: 'torre-arbol', mode: nextMode, roofLifted: nextMode === 'cutaway' }
    );
    setCameraTrigger((n) => n + 1);
  }, []);

  const handleToggleBuildingRoof = useCallback(() => {
    setBuildingShowcase((prev) => (prev ? { ...prev, roofLifted: !prev.roofLifted } : null));
  }, []);

  const handleActivateBuildingFloor = useCallback((band: ShowcaseFloorBand) => {
    setHoveredBuildingFloorId(null);
    if (band.action.kind === 'room') {
      const roomId = band.action.roomId;
      setBuildingShowcase((prev) =>
        prev ? { ...prev, mode: 'cutaway', roofLifted: true } : { towerId: 'torre-arbol', mode: 'cutaway', roofLifted: true }
      );
      setActiveBuildingRoomId(roomId);
      setCameraTrigger((n) => n + 1);
      return;
    }
    handleBuildingShowcaseMode('cutaway');
  }, [handleBuildingShowcaseMode]);

  const handleOpenTorreArbolDetails = useCallback(() => {
    setBuildingShowcase(null);
    setHoveredBuildingFloorId(null);
    setHoveredBuildingRoomId(null);
    setActiveBuildingRoomId(null);
    handleSelectTower('torre-arbol', 'torre-arbol-penthouse');
  }, [handleSelectTower]);

  const handleOpenBuildingShowcaseFromDrawer = useCallback(() => {
    openTorreArbolShowcase('cutaway');
  }, [openTorreArbolShowcase]);

  const torreArbolPriceLabel = useMemo(() => {
    const units = getListingsForTower('torre-arbol');
    const unit = units.find((u) => u.id === 'torre-arbol-penthouse') ?? units[0];
    return unit
      ? `${unit.operation === 'sale' ? t(lang).forSale : t(lang).forRent} · ${formatCurrencyPrice(unit.priceMxn, unit.operation, currency, lang)}`
      : undefined;
  }, [currency, lang]);

  const handleMapTower = (towerId: TowerId) => {
    if (towerId === 'torre-arbol') {
      openTorreArbolShowcase();
      return;
    }
    if (preview && 'towerId' in preview && preview.towerId === towerId) {
      handleDetails(preview);
      return;
    }
    const match = getListingsForTower(towerId).find(unit => !showProperties || matchesFilter(unit, propertyFilter));
    if (match) handleSelectTower(towerId, match.id);
  };

  const handleLandmark = useCallback((landmark: Landmark) => {
    const tower = landmark.linkedTowerId;
    if (tower === 'torre-arbol') {
      openTorreArbolShowcase();
      return;
    }
    if (tower === 'punto-central') {
      handleSelectTower(tower);
      return;
    }
    const zone = zones.find(z => z.zone === landmark.zone);
    if (zone) handleFocus({ zone, landmark });
  }, [handleFocus, handleSelectTower, openTorreArbolShowcase]);

  const handleSelectCrossing = useCallback((crossing: SanPedroCrossing) => {
    const zone = zones.find(z => z.zone === crossing.zone) ?? zones[0];
    handleFocus({ zone, crossing });
  }, [handleFocus]);

  const handleToggleLayer = (layer: keyof CityLayers) => {
    setLayers(prev => {
      if (layer !== 'avenues') return { ...prev, [layer]: !prev[layer] };
      if (prev.avenues === 'all') return { ...prev, avenues: 'off' };
      return { ...prev, avenues: 'all' };
    });
  };

  const handleStartReveal = useCallback((targetZone?: Zone, initialStep = 0) => {
    const zone = targetZone ?? cityFocus?.zone ?? zones[0];
    const steps = buildZoneRevealSteps(zone);
    const stepIndex = Math.max(0, Math.min(steps.length - 1, initialStep));
    setPanel(null);
    setPreview(null);
    setProperty(null);
    setTourActive(false);
    setSelectedTower(null);
    setSelectedUnitId(null);
    setHoveredTower(null);
    setActivePreset(null);
    setCityFocus({ zone });
    setZoneReveal({ zone, stepIndex, playing: false, cameraGuide: 'off' });
    setCameraTrigger(n => n + 1);
  }, [cityFocus]);

  const handleStartFacts = useCallback((targetZone: Zone) => {
    handleStartReveal(targetZone, phaseStartStep(targetZone, 'facts'));
  }, [handleStartReveal]);

  const handleUpdateReveal = useCallback((next: ZoneRevealState) => {
    const prevSteps = zoneReveal ? buildZoneRevealSteps(zoneReveal.zone) : [];
    const prevPhase = zoneReveal ? prevSteps[Math.min(zoneReveal.stepIndex, prevSteps.length - 1)]?.phase : null;
    const nextSteps = buildZoneRevealSteps(next.zone);
    const nextPhase = nextSteps[Math.min(next.stepIndex, nextSteps.length - 1)]?.phase;
    setZoneReveal(next);
    setCityFocus({ zone: next.zone });
    if (!zoneReveal || zoneReveal.zone.zone !== next.zone.zone || (prevPhase === 'overview') !== (nextPhase === 'overview')) {
      setCameraTrigger(n => n + 1);
    }
  }, [zoneReveal]);

  const handleExitReveal = useCallback(() => {
    setZoneReveal(null);
    setCameraTrigger(n => n + 1);
  }, []);

  const handleToggleTour = () => {
    if (!tourActive) {
      setZoneReveal(null);
      setPanel(null);
      setPreview(null);
      setCityFocus(null);
      setLayers({ zones: false, avenues: 'off', landmarks: false, crossings: false });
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
    if (preview && 'towerId' in preview) {
      setSelectedTower(null);
      setSelectedUnitId(null);
      return;
    }
    handleSelectPreset('overview');
  }, [preview, handleSelectPreset]);

  const handleEnterMap = useCallback(
    (target?: LandingMapTarget) => {
      setShouldMountScene(true);
      if (target && 'tower' in target) {
        handleSelectTower(target.tower, target.unitId);
      } else if (target && 'zone' in target) {
        handleFocus({ zone: target.zone });
      } else {
        handleSelectPreset(target?.preset ?? 'municipio');
      }
      setView('map');
    },
    [handleFocus, handleSelectTower, handleSelectPreset]
  );

  const onJumpToSchool = useCallback((school: Landmark) => {
    setShouldMountScene(true);
    setProperty(null);
    setShowProperties(true);
    handleLandmark(school);
    setView('map');
  }, [handleLandmark]);

  const handleReturnHome = useCallback(() => {
    setZoneReveal(null);
    setTourActive(false);
    setHoveredTower(null);
    setLightbox(null);
    setActiveHouseVideo(null);
    setSelectedTower(null);
    setSelectedUnitId(null);
    setHighlightedHouseId(null);
    setCityFocus(null);
    setPreview(null);
    setPanel(null);
    setView('landing');
  }, []);

  const handleOpenVideos = useCallback(() => {
    setZoneReveal(null);
    setTourActive(false);
    setHoveredTower(null);
    setLightbox(null);
    setActiveHouseVideo(null);
    setSelectedTower(null);
    setSelectedUnitId(null);
    setHighlightedHouseId(null);
    setCityFocus(null);
    setPreview(null);
    setPanel(null);
    setProperty(null);
    setView('videos');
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

  const handleSceneReady = useCallback(() => {
    setSceneReady(true);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === 'es' ? 'es-MX' : lang;
    document.title =
      view === 'videos'
        ? t(lang).videosDocTitle
        : view === 'landing'
          ? landingT(lang).docTitle
          : t(lang).mapDocTitle;
  }, [lang, view]);

  useEffect(() => {
    document.body.style.cursor = hoveredTower ? 'pointer' : 'auto';
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, [hoveredTower]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || quizOpen || view !== 'map' || lightbox || activeHouseVideo || property || zoneReveal || buildingShowcase) return;
      if (selectedTower) handleCloseDrawer();
      else if (panel) {
        setPanel(null);
        if (panel !== 'properties') {
          const toggleId = panel === 'layers'
            ? 'layer-toggle'
            : panel === 'streets'
              ? 'street-legend-toggle'
              : 'zone-toggle';
          document.getElementById(toggleId)?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, quizOpen, lightbox, activeHouseVideo, property, panel, selectedTower, zoneReveal, buildingShowcase, handleCloseDrawer]);

  const handleHeroCoreReady = useCallback(() => {
    setHeroCoreReady(true);
  }, []);

  const mapReady =
    !sceneFailed &&
    (view === 'landing' ? heroCoreReady : sceneReady);

  return (
    <>
      <main
        className="map-app"
        data-drawer={Boolean(selectedTower)}
        data-pins={showProperties}
        data-north-up={activePreset === 'north'}
        data-view={view}
        data-printing-dossier={Boolean(printableProperty)}
      >
        {/* 3D Interactive Skyline Viewport — mounted only while view === 'map' (shares cached GLBs with landing hero) */}
        <div className="map-scene" inert={view !== 'map'}>
          <SceneErrorBoundary lang={lang} onError={() => setSceneFailed(true)}>
            {shouldMountScene && view === 'map' && manifest && (
              <Suspense fallback={null}>
                <SanPedroSkyline
                  manifest={manifest}
                  extraOverlay={showProperties && !selectedTower && !tourActive && !zoneReveal && !buildingShowcase && (
                    <AmetriaListingsLayer3D filter={propertyFilter === 'caty' ? 'all' : propertyFilter} showZones={layers.zones}
                      onSelect={handleProperty} />
                  )}
                  timeOfDay={timeOfDay}
                  selectedTower={selectedTower}
                  hoveredTower={hoveredTower ?? (preview && 'towerId' in preview ? preview.towerId : null)}
                  activeCamera={!sceneReady && cityFocus ? cityCamera : activeCamera}
                  layers={layers}
                  focus={cityFocus}
                  onFocusCity={handleFocus}
                  onLandmark={handleLandmark}
                  onSelectCrossing={handleSelectCrossing}
                  cameraTrigger={cameraTrigger}
                  showTraffic={showTraffic}
                  tourActive={tourActive}
                  useGoogleTiles={useGoogleTiles}
                  googleMapsApiKey={GOOGLE_MAPS_API_KEY}
                  paused={tour3DActive || Boolean(activeBuildingRoomId)}
                  lang={lang}
                  onSelectTower={handleMapTower}
                  onHoverTower={setHoveredTower}
                  onSceneReady={handleSceneReady}
                  onTourStop={handleTourStop}
                  onTourTimeOfDay={setTimeOfDay}
                  zoneReveal={zoneReveal}
                  onSelectLaM={() => handleSelectPreset('sierraMadre')}
                  onRevealZoneChange={zone =>
                    handleUpdateReveal({
                      zone,
                      stepIndex: 0,
                      playing: false,
                      cameraGuide: zoneReveal?.cameraGuide ?? 'off',
                    })
                  }
                  buildingShowcase={buildingShowcase}
                  hoveredBuildingFloorId={hoveredBuildingFloorId}
                  activeBuildingRoomId={activeBuildingRoomId}
                  hoveredBuildingRoomId={hoveredBuildingRoomId}
                  reducedMotion={reducedMotion}
                  onHoverBuildingFloor={setHoveredBuildingFloorId}
                  onActivateBuildingFloor={handleActivateBuildingFloor}
                  onHoverBuildingRoom={setHoveredBuildingRoomId}
                  onSelectBuildingRoom={setActiveBuildingRoomId}
                />
              </Suspense>
            )}
          </SceneErrorBoundary>
        </div>

        {view === 'map' && !sceneReady && !sceneFailed && (
          <div className="map-loader" role="status">
            <img className="ce-logo" src={import.meta.env.BASE_URL + 'assets/brand/caty-logo-on-dark.png'} alt="Caty Erhard" />
            <span className="brand-city">San Pedro Garza García</span>
          </div>
        )}

        {/* Map chrome stays out of the tab order while the landing, videos, or building showcase HUD is active */}
        <div className="map-chrome" inert={view !== 'map' || Boolean(buildingShowcase)} onKeyDown={event => {
          // Leave Space available for native button activation in the HUD.
          if (event.code === 'Space' && event.target instanceof HTMLButtonElement) event.stopPropagation();
        }}>
          {/* Top Editorial Header */}
          {!zoneReveal && !buildingShowcase && (
            <TopBrandBar
              lang={lang}
              onToggleLang={setLang}
              onReturnHome={handleReturnHome}
              onOpenVideos={handleOpenVideos}
              onOpenQuiz={openQuiz}
            />
          )}

          {view === 'map' && sceneReady && !sceneFailed && !tourActive && !buildingShowcase && (
            <MapWatermark timeOfDay={timeOfDay} />
          )}

          {view === 'map' && sceneReady && !sceneFailed && !buildingShowcase && (
            <NorthCompassRose
              lang={lang}
              onAlignNorth={() => {
                setPanel(null);
                handleSelectPreset('north');
              }}
            />
          )}

          {view === 'map' && zoneReveal && (
            <ZoneRevealPlayer
              reveal={zoneReveal}
              lang={lang}
              onUpdate={handleUpdateReveal}
              onExit={handleExitReveal}
            />
          )}

          {view === 'map' && !selectedTower && !tourActive && !zoneReveal && !buildingShowcase && (
            <div className="map-left-panels">
              <ZoneExplorerPanel
                key={cityFocus?.crossing?.id ?? cityFocus?.landmark?.id ?? cityFocus?.zone.zone ?? 'city'}
                focus={cityFocus}
                lang={lang}
                onOpenQuiz={openQuiz}
                onFocusCity={handleFocus}
                onStartReveal={handleStartReveal}
              onStartFacts={handleStartFacts}
                open={panel === 'zones'}
                onToggle={() => setPanel(panel === 'zones' ? null : 'zones')}
                onTower={handleSelectTower}
                onLandmark={handleLandmark}
              />
              <StreetLegendPanel
                lang={lang}
                open={panel === 'streets'}
                onToggle={() => setPanel(panel === 'streets' ? null : 'streets')}
                selectedStreetNumber={cityFocus?.avenue?.number}
                onSelectStreet={handleSelectStreet}
              />
            </div>
          )}

          {showProperties && !zoneReveal && !buildingShowcase && <PropertyPinFilter filter={propertyFilter} />}
          {view === 'map' && panel === 'properties' && !tourActive && !zoneReveal && !buildingShowcase && (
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
              onClose={() => setPanel(null)}
            />
          )}
          {view === 'map' && !selectedTower && !zoneReveal && !buildingShowcase && (
            <ControlDock
              layers={layers}
              onToggleLayer={handleToggleLayer}
              propertyCount={catalog.filter(item => matchesFilter(item, propertyFilter)).length}
              panel={panel}
              onPanel={handlePanel}
              showProperties={showProperties}
              onToggleProperties={() => setShowProperties(value => !value)}
              lang={lang}
              timeOfDay={timeOfDay}
              activePreset={activePreset}
              showTraffic={showTraffic}
              tourActive={tourActive}
              hasGoogleTilesKey={Boolean(GOOGLE_MAPS_API_KEY)}
              useGoogleTiles={useGoogleTiles}
              onChangeTimeOfDay={(mode) => {
                setTourActive(false);
                setTimeOfDay(mode);
              }}
              onSelectPreset={preset => {
                setPanel(null);
                handleSelectPreset(preset);
              }}
              onReset={northUp => {
                setPanel(null);
                handleSelectPreset(northUp ? 'north' : 'municipio');
              }}
              onToggleTraffic={() => setShowTraffic((v) => !v)}
              onToggleTour={handleToggleTour}
              onStartReveal={() => handleStartReveal()}
              onToggleGoogleTiles={() => setUseGoogleTiles((v) => !v)}
            />
          )}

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
                onTour3DActiveChange={setTour3DActive}
                onOpenBuildingShowcase={
                  selectedTower === 'torre-arbol' ? handleOpenBuildingShowcaseFromDrawer : undefined
                }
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
              house={activeHouseVideo}
              lang={lang}
              onClose={() => setActiveHouseVideo(null)}
            />
          </Suspense>
        )}

        {/* Floating HUD over the LIVE 3D Torre Árbol building & rooftop penthouse cutaway */}
        {view === 'map' && buildingShowcase && (
          <MapBuildingShowcaseHud
            showcase={buildingShowcase}
            lang={lang}
            priceLabel={torreArbolPriceLabel}
            timeOfDay={timeOfDay}
            hoveredFloorId={hoveredBuildingFloorId}
            hoveredRoomId={hoveredBuildingRoomId}
            activeRoomId={activeBuildingRoomId}
            reducedMotion={reducedMotion}
            onChangeMode={handleBuildingShowcaseMode}
            onToggleRoof={handleToggleBuildingRoof}
            onChangeTimeOfDay={setTimeOfDay}
            onActivateFloor={handleActivateBuildingFloor}
            onHoverRoom={setHoveredBuildingRoomId}
            onSelectRoom={setActiveBuildingRoomId}
            onCloseRoom={() => setActiveBuildingRoomId(null)}
            onOpenDetails={handleOpenTorreArbolDetails}
            onBackToMap={handleCloseMapBuildingShowcase}
            onOpenLightbox={(photos, index, title) =>
              setLightbox({ photos, index, title })
            }
          />
        )}

        {/* Caty Erhard landing page, layered over the warming 3D map */}
        <CatyLandingPage
          lang={lang}
          currency={currency}
          shortlist={shortlist}
          highlightedHouseId={highlightedHouseId}
          open={view === 'landing'}
          mapReady={mapReady}
          onHeroSceneReady={handleHeroCoreReady}
          onChangeLang={setLang}
          onChangeCurrency={setCurrency}
          onToggleShortlist={handleToggleShortlist}
          onClearHighlightedHouse={() => setHighlightedHouseId(null)}
          onEnterMap={handleEnterMap}
          onOpenVideos={handleOpenVideos}
          onJumpToSchool={onJumpToSchool}
          onOpenQuiz={openQuiz}
          onOpenLightbox={(photos, index, title) =>
            setLightbox({ photos, index, title })
          }
          onOpenHouseVideo={setActiveHouseVideo}
          onPrintDossier={handlePrintDossier}
        />

        {/* Dedicated Videos space — completely separate from the 3D map */}
        <VideoGalleryView
          open={view === 'videos'}
          onReturnHome={handleReturnHome}
          onEnterMap={() => handleEnterMap({ preset: 'municipio' })}
        />

        {quizOpen && (
          <ZoneMatchModal
            lang={lang}
            onClose={() => setQuizOpen(false)}
            onViewZone={(zone, name) => {
              setVisitorName(name);
              setQuizOpen(false);
              handleEnterMap({ zone });
            }}
          />
        )}

        {/* Floating shortlist dock (only appears when >= 1 property is saved) */}
        {!lightbox && !activeHouseVideo && !buildingShowcase && view !== 'videos' && (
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
