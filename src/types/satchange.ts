export type ChangeType =
  | 'Urban expansion'
  | 'Deforestation'
  | 'Waterbody variation'
  | 'Agricultural transformation';

export type SeverityLevel = 'Low' | 'Medium' | 'High';

export interface ClassBreakdown {
  urban: number;
  deforestation: number;
  waterbody: number;
  agricultural: number;
}

export interface PreprocessingSummary {
  resolution: string;
  alignmentShiftPx: number;
  noiseReductionDb: number;
  normalizationMethod: string;
}

export interface ChangedRegionPolygon {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
  changeType: ChangeType;
  intensity: number;
}

export interface UserProfile {
  uid: string;
  fullName: string;
  email: string;
  username: string;
  authProvider: 'password' | 'google';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChangeAnalysisRecord {
  id: string;
  ownerId: string;
  locationName: string;
  latitude: number;
  longitude: number;
  date1: string;
  date2: string;
  release1Date: string;
  release2Date: string;
  changePercentage: number;
  changeType: ChangeType;
  severity: SeverityLevel;
  changedRegionsCount: number;
  classBreakdown: ClassBreakdown;
  preprocessingSummary: PreprocessingSummary;
  thumbnailEarlier: string;
  thumbnailRecent: string;
  thumbnailChangeMap: string;
  changedPolygons: ChangedRegionPolygon[];
  createdAtIso?: string;
}

export interface SatelliteTileRef {
  url: string;
  dx: number;
  dy: number;
}

export interface StacSceneMetadata {
  sceneId: string;
  datetime: string;
  cloudCover: number | null;
  platform: string;
  sunElevation: number | null;
}

export interface SatellitePairResponse {
  zoom: number;
  centerPxX: number;
  centerPxY: number;
  cropPixels: number;
  bounds: {
    south: number;
    north: number;
    west: number;
    east: number;
  };
  metersPerPixel: number;
  earlier: {
    requestedDate: string;
    releaseId: string;
    releaseDate: string;
    title: string;
    tiles: SatelliteTileRef[];
    sentinelMeta: StacSceneMetadata | null;
  };
  recent: {
    requestedDate: string;
    releaseId: string;
    releaseDate: string;
    title: string;
    tiles: SatelliteTileRef[];
    sentinelMeta: StacSceneMetadata | null;
  };
}

export type PipelineStage =
  | 'idle'
  | 'collecting'
  | 'preprocessing'
  | 'resnet'
  | 'siamese_transformer'
  | 'unet'
  | 'complete';
