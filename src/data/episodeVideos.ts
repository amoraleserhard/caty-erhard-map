export type VideoFormat = 'horizontal' | 'vertical';

export interface EpisodeVideoClip {
  id: string;
  orderLabel: string;
  title: string;
  description: string;
  format: VideoFormat;
  formatLabel: string;
  durationLabel: string;
  videoUrl: string;
  thumbnailUrl: string;
  downloadName: string;
}

const ASSET_BASE = `${import.meta.env.BASE_URL}assets/videos-episodio-1`;

export const EPISODE_VIDEO_CLIPS: EpisodeVideoClip[] = [
  {
    id: 'mapa-15-zonas',
    orderLabel: 'Clip 1 · Introducción',
    title: 'Las 15 zonas de San Pedro Garza García',
    description:
      'Vista general del mapa completo con las 15 zonas de San Pedro, destacando las tres zonas que se recorren en el Episodio 1.',
    format: 'horizontal',
    formatLabel: 'Horizontal · YouTube',
    durationLabel: '10 seg',
    videoUrl: `${ASSET_BASE}/00-mapa-15-zonas-16x9.mp4`,
    thumbnailUrl: `${ASSET_BASE}/previews/00-mapa-15-zonas-16x9.png`,
    downloadName: 'Caty-Erhard-00-Mapa-15-Zonas-Horizontal.mp4',
  },
  {
    id: 'zona-01-horizontal',
    orderLabel: 'Clip 2 · Zona 1',
    title: 'Zona 1 · Valle Oriente (Horizontal)',
    description:
      'Acercamiento a Valle Oriente con sus avenidas principales: Lázaro Cárdenas, Eugenio Garza Lagüera y Real San Agustín.',
    format: 'horizontal',
    formatLabel: 'Horizontal · YouTube',
    durationLabel: '13 seg',
    videoUrl: `${ASSET_BASE}/01-zona-01-valle-oriente-16x9.mp4`,
    thumbnailUrl: `${ASSET_BASE}/previews/01-zona-01-valle-oriente-16x9-calle-01.png`,
    downloadName: 'Caty-Erhard-01-Valle-Oriente-Horizontal.mp4',
  },
  {
    id: 'zona-01-vertical',
    orderLabel: 'Clip 3 · Zona 1',
    title: 'Zona 1 · Valle Oriente (Vertical)',
    description:
      'Versión vertical para teléfono del recorrido animado por Valle Oriente y sus vialidades principales.',
    format: 'vertical',
    formatLabel: 'Vertical · Reels y Shorts',
    durationLabel: '13 seg',
    videoUrl: `${ASSET_BASE}/01-zona-01-valle-oriente-9x16.mp4`,
    thumbnailUrl: `${ASSET_BASE}/previews/01-zona-01-valle-oriente-9x16-calle-01.png`,
    downloadName: 'Caty-Erhard-01-Valle-Oriente-Vertical.mp4',
  },
  {
    id: 'zona-02-horizontal',
    orderLabel: 'Clip 4 · Zona 2',
    title: 'Zona 2 · Campestre y Antiguo Camino San Agustín (Horizontal)',
    description:
      'Acercamiento a Campestre y Antiguo Camino San Agustín, mostrando sus ejes de conexión y accesos principales.',
    format: 'horizontal',
    formatLabel: 'Horizontal · YouTube',
    durationLabel: '19 seg',
    videoUrl: `${ASSET_BASE}/02-zona-02-campestre-16x9.mp4`,
    thumbnailUrl: `${ASSET_BASE}/previews/02-zona-02-campestre-16x9-calle-01.png`,
    downloadName: 'Caty-Erhard-02-Campestre-Horizontal.mp4',
  },
  {
    id: 'zona-02-vertical',
    orderLabel: 'Clip 5 · Zona 2',
    title: 'Zona 2 · Campestre y Antiguo Camino San Agustín (Vertical)',
    description:
      'Versión vertical para teléfono del mapa animado de Campestre y Antiguo Camino San Agustín.',
    format: 'vertical',
    formatLabel: 'Vertical · Reels y Shorts',
    durationLabel: '19 seg',
    videoUrl: `${ASSET_BASE}/02-zona-02-campestre-9x16.mp4`,
    thumbnailUrl: `${ASSET_BASE}/previews/02-zona-02-campestre-9x16-calle-01.png`,
    downloadName: 'Caty-Erhard-02-Campestre-Vertical.mp4',
  },
  {
    id: 'zona-03-horizontal',
    orderLabel: 'Clip 6 · Zona 3',
    title: 'Zona 3 · Arboleda y Vereda Alta (Horizontal)',
    description:
      'Acercamiento a Arboleda y Vereda Alta con Vasconcelos, Alfonso Reyes, Roberto Garza Sada, Ricardo Margáin y Gómez Morín.',
    format: 'horizontal',
    formatLabel: 'Horizontal · YouTube',
    durationLabel: '19 seg',
    videoUrl: `${ASSET_BASE}/03-zona-03-arboleda-vereda-alta-16x9.mp4`,
    thumbnailUrl: `${ASSET_BASE}/previews/03-zona-03-arboleda-vereda-alta-16x9-calle-01.png`,
    downloadName: 'Caty-Erhard-03-Arboleda-Vereda-Alta-Horizontal.mp4',
  },
  {
    id: 'zona-03-vertical',
    orderLabel: 'Clip 7 · Zona 3',
    title: 'Zona 3 · Arboleda y Vereda Alta (Vertical)',
    description:
      'Versión vertical para teléfono del mapa animado de Arboleda y Vereda Alta y sus avenidas límite.',
    format: 'vertical',
    formatLabel: 'Vertical · Reels y Shorts',
    durationLabel: '19 seg',
    videoUrl: `${ASSET_BASE}/03-zona-03-arboleda-vereda-alta-9x16.mp4`,
    thumbnailUrl: `${ASSET_BASE}/previews/03-zona-03-arboleda-vereda-alta-9x16-calle-01.png`,
    downloadName: 'Caty-Erhard-03-Arboleda-Vereda-Alta-Vertical.mp4',
  },
  {
    id: 'pantalla-final-horizontal',
    orderLabel: 'Clip 8 · Cierre',
    title: 'Pantalla final (Horizontal)',
    description:
      'Pantalla de cierre para el video de YouTube con el nombre de Caty Erhard, teléfono y datos de contacto.',
    format: 'horizontal',
    formatLabel: 'Horizontal · YouTube',
    durationLabel: '6 seg',
    videoUrl: `${ASSET_BASE}/99-pantalla-final-16x9.mp4`,
    thumbnailUrl: `${ASSET_BASE}/previews/99-pantalla-final-16x9.png`,
    downloadName: 'Caty-Erhard-99-Pantalla-Final-Horizontal.mp4',
  },
  {
    id: 'pantalla-final-vertical',
    orderLabel: 'Clip 9 · Cierre',
    title: 'Pantalla final (Vertical)',
    description:
      'Pantalla de cierre en formato vertical para Reels y Shorts con nombre, teléfono y datos de contacto.',
    format: 'vertical',
    formatLabel: 'Vertical · Reels y Shorts',
    durationLabel: '6 seg',
    videoUrl: `${ASSET_BASE}/99-pantalla-final-9x16.mp4`,
    thumbnailUrl: `${ASSET_BASE}/previews/99-pantalla-final-9x16.png`,
    downloadName: 'Caty-Erhard-99-Pantalla-Final-Vertical.mp4',
  },
];
