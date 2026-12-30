export type FitPreference = 'tailored' | 'regular' | 'oversized';
export type StylePreferenceId =
  | 'workwear'
  | 'minimal'
  | 'technical'
  | 'streetwear'
  | 'tailored'
  | 'archive';
export type BodyBuild = 'lean' | 'athletic' | 'average' | 'broad' | 'curvy';
export type GarmentSlot = 'outerwear' | 'top' | 'bottom' | 'footwear' | 'accessory';

export interface VisionProfile {
  source: string;
  identitySummary?: string;
  physiqueSummary?: string;
  proportionNotes?: string;
  shortBadge?: string;
  inferredBuild?: BodyBuild;
  photoTip?: string;
}

export interface UserProfile {
  name: string;
  handle: string;
  fitPreference: FitPreference;
  shoeSizeUS: string;
  facePhotoDataUrl: string | null;
  bodyPhotoDataUrl: string | null;
  photoDataUrl: string | null;
  onboardingCompleted: boolean;
  stylePreferences: StylePreferenceId[];
  visionProfile: VisionProfile | null;
  heightCm: number;
  weightKg: number;
  build: BodyBuild;
  chestCm: number;
  shoulderCm: number;
  waistCm: number;
  hipCm: number;
  inseamCm: number;
  torsoLengthCm: number;
}

export interface DigitalTwin {
  canonicalTwinDataUrl: string | null;
  canonicalTwinModel: string | null;
  sam3d: {
    glbUrl?: string | null;
    visualizationDataUrl?: string | null;
    keypointsCount?: number;
  } | null;
  textured3d: {
    glbUrl?: string | null;
  } | null;
  builtAt: string | null;
}

export interface Garment {
  id: string;
  slot: GarmentSlot;
  brand: string;
  name: string;
  color: string;
  swatch: string;
  accent?: string;
  price: number;
  fabric: string;
  fabricWeight?: string;
  intendedCut: string;
  styleNotes: string;
  buyUrl?: string;
  isFootwear?: boolean;
  isAccessory?: boolean;
}

export interface PackSocial {
  cop: number;
  drop: number;
  saved: boolean;
  userVote: 'cop' | 'drop' | null;
}

export interface WeeklyPack {
  id: string;
  dropCode: string;
  weekLabel: string;
  isLive?: boolean;
  title: string;
  subtitle: string;
  vibeTags: string[];
  bundleDiscountPct: number;
  defaultScene: string;
  defaultItems: Partial<Record<GarmentSlot, string>>;
  recommendedSizes: Partial<Record<GarmentSlot, string>>;
  totalPrice: number;
  bundlePrice: number;
  overallFitScore: number;
  social: PackSocial;
}

export interface OwnedAnchor {
  id: string;
  label: string;
  slot: 'outerwear' | 'top' | 'bottom';
  photoDataUrl: string | null;
  measurements: Record<string, number>;
  fitNote: string;
  createdAt: string;
}

export interface FitRender {
  id: string;
  createdAt: string;
  packId: string;
  packTitle: string;
  sceneId: string;
  configuredItems: Partial<Record<GarmentSlot, string>>;
  sizes: Partial<Record<GarmentSlot, string>>;
  overallFitScore: number;
  imageDataUrl: string;
  provider: string;
  model: string;
  refsUsed: number;
  durationMs: number;
}

export interface ProviderStatus {
  activeProvider: string;
  activeModel: string;
  providers: Array<{
    id: string;
    name: string;
    hasKey: boolean;
  }>;
}

export interface BootstrapPayload {
  dropEndsAt: string;
  sizes: string[];
  shoeSizes: string[];
  garments: Record<string, Garment>;
  ownedAnchors: OwnedAnchor[];
  digitalTwin: DigitalTwin;
  packs: WeeklyPack[];
  profile: UserProfile;
  renders: FitRender[];
  providerStatus: ProviderStatus;
}
