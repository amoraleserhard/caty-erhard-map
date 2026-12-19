import { TowerId } from '../data/listings';

export type Vec3 = [number, number, number];

export interface CameraPreset {
  position: Vec3;
  target: Vec3;
}

export interface TowerSceneAnchor {
  modelUrl: string;
  center: Vec3;
  pinPosition: Vec3;
  cameraPosition: Vec3;
  cameraTarget: Vec3;
  heightUnits: number;
}

export interface TrafficPath {
  name: string;
  points: Vec3[];
}

export interface SceneManifest {
  scaleMetersPerUnit: number;
  cameraPresets: {
    overview: CameraPreset;
    arboleda: CameraPreset;
    skylineLow: CameraPreset;
  };
  towers: Record<TowerId, TowerSceneAnchor>;
  trafficPaths: TrafficPath[];
  emissiveMaterials: {
    hero: string[];
    context: string[];
  };
}

export type CameraPresetKey =
  | keyof SceneManifest['cameraPresets']
  | 'municipio'
  | 'sierraMadre'
  | 'monterrey'
  | 'lomaLarga'
  | 'huasteca';
