import type {
  DigitalTwin,
  StylePreferenceId,
  UserProfile,
  WeeklyPack
} from './types';

export type OnboardingStep = 'preferences' | 'photos' | 'reveal';
export type PhotoReadiness = 'none' | 'partial' | 'ready';
export type ManagedPhotoSlotId = 'face' | 'body' | 'twin';

export const ONBOARDING_STEPS: readonly OnboardingStep[] = ['preferences', 'photos', 'reveal'] as const;

export const DROP_STYLE_PREFERENCES: ReadonlyArray<{
  id: StylePreferenceId;
  label: string;
  keywords: string[];
}> = [
  { id: 'workwear', label: 'WORKWEAR', keywords: ['workwear', 'utilitarian', 'heavyweight', 'boxy'] },
  { id: 'minimal', label: 'MINIMAL', keywords: ['tonal', 'minimal', 'quiet', 'cashmere'] },
  { id: 'technical', label: 'TECHNICAL', keywords: ['gorpcore', 'shell', 'articulated', 'technical', 'tokyo'] },
  { id: 'streetwear', label: 'STREETWEAR', keywords: ['street', 'boxy', 'cropped'] },
  { id: 'tailored', label: 'TAILORED', keywords: ['tailored', 'wool', 'flannel', 'luxury'] },
  { id: 'archive', label: 'ARCHIVE', keywords: ['archive', 'heavyweight', 'selvedge'] }
];

export interface PhotoSlotCardModel {
  id: ManagedPhotoSlotId;
  indexLabel: string;
  title: string;
  photoDataUrl: string | null;
  emptyHeadline: string;
  emptyHint: string;
  ctaLabel: string;
  required: boolean;
}

export interface EmptyLaunchpad {
  eyebrow: string;
  headline: string;
  body: string;
  ctaLabel: string;
  missingSlots: Array<'face' | 'body'>;
}

export function toggleStylePreference(
  current: StylePreferenceId[],
  id: StylePreferenceId
): StylePreferenceId[] {
  return current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
}

export function rankPacksByPreferences(
  packs: WeeklyPack[],
  preferences: StylePreferenceId[]
): WeeklyPack[] {
  if (!preferences.length) return packs;
  const keywords = preferences.flatMap(
    (pref) => DROP_STYLE_PREFERENCES.find((opt) => opt.id === pref)?.keywords || []
  );
  return [...packs].sort((a, b) => {
    const score = (pack: WeeklyPack) => {
      const hay = `${pack.title} ${pack.subtitle} ${(pack.vibeTags || []).join(' ')}`.toLowerCase();
      return keywords.reduce((acc, kw) => (hay.includes(kw) ? acc + 1 : acc), 0);
    };
    return score(b) - score(a);
  });
}

export function derivePhotoReadiness(
  profile: Pick<UserProfile, 'facePhotoDataUrl' | 'bodyPhotoDataUrl'>
): PhotoReadiness {
  const hasFace = Boolean(profile.facePhotoDataUrl);
  const hasBody = Boolean(profile.bodyPhotoDataUrl);
  if (hasFace && hasBody) return 'ready';
  if (hasFace || hasBody) return 'partial';
  return 'none';
}

export function deriveInitialRoute(
  profile: Pick<UserProfile, 'onboardingCompleted'>
): '/onboarding' | '/(tabs)' {
  return profile.onboardingCompleted ? '/(tabs)' : '/onboarding';
}

export function getNextOnboardingStep(step: OnboardingStep): OnboardingStep | null {
  const idx = ONBOARDING_STEPS.indexOf(step);
  if (idx < 0 || idx >= ONBOARDING_STEPS.length - 1) return null;
  return ONBOARDING_STEPS[idx + 1];
}

export function getPrevOnboardingStep(step: OnboardingStep): OnboardingStep | null {
  const idx = ONBOARDING_STEPS.indexOf(step);
  if (idx <= 0) return null;
  return ONBOARDING_STEPS[idx - 1];
}

export function getStepProgress(step: OnboardingStep): { current: number; total: number } {
  return {
    current: ONBOARDING_STEPS.indexOf(step) + 1,
    total: ONBOARDING_STEPS.length
  };
}

export function derivePhotoSlots(
  profile: Pick<UserProfile, 'facePhotoDataUrl' | 'bodyPhotoDataUrl'>,
  twin: Pick<DigitalTwin, 'canonicalTwinDataUrl'>
): PhotoSlotCardModel[] {
  return [
    {
      id: 'face',
      indexLabel: '01',
      title: 'FACE',
      photoDataUrl: profile.facePhotoDataUrl,
      emptyHeadline: 'Face photo',
      emptyHint: 'Front-facing, natural light, no hat or sunglasses.',
      ctaLabel: 'UPLOAD FACE',
      required: true
    },
    {
      id: 'body',
      indexLabel: '02',
      title: 'FULL BODY',
      photoDataUrl: profile.bodyPhotoDataUrl,
      emptyHeadline: 'Full-body photo',
      emptyHint: 'Head-to-toe, relaxed stance facing camera.',
      ctaLabel: 'UPLOAD BODY',
      required: true
    },
    {
      id: 'twin',
      indexLabel: '03',
      title: 'STUDIO TWIN',
      photoDataUrl: twin.canonicalTwinDataUrl,
      emptyHeadline: 'Not generated',
      emptyHint: 'Studio reference generated from your face and body photos.',
      ctaLabel: 'GENERATE TWIN',
      required: false
    }
  ];
}

export function deriveDropOnboardingNudge(
  profile: Pick<UserProfile, 'facePhotoDataUrl' | 'bodyPhotoDataUrl'>
): EmptyLaunchpad | null {
  const missing: Array<'face' | 'body'> = [];
  if (!profile.facePhotoDataUrl) missing.push('face');
  if (!profile.bodyPhotoDataUrl) missing.push('body');
  if (missing.length === 0) return null;

  if (missing.length === 2) {
    return {
      eyebrow: 'PHOTOS',
      headline: 'No reference photos',
      body: 'Upload a face and full-body photo to render fits on yourself.',
      ctaLabel: 'UPLOAD PHOTOS',
      missingSlots: missing
    };
  }

  const label = missing[0] === 'face' ? 'face' : 'full-body';
  return {
    eyebrow: 'PHOTOS',
    headline: `Missing ${label} photo`,
    body: `Add a ${label} photo in your library to complete try-on references.`,
    ctaLabel: `UPLOAD ${label.toUpperCase()}`,
    missingSlots: missing
  };
}

export function formatHeightDisplay(heightCm: number): string {
  const totalInches = Math.round(heightCm / 2.54);
  const feet = Math.floor(totalInches / 12);
  const inches = totalInches % 12;
  return `${feet}'${inches}" / ${Math.round(heightCm)}CM`;
}

export function formatDropCountdown(dropEndsAtIso: string, nowMs = Date.now()): string {
  const diffMs = Math.max(0, new Date(dropEndsAtIso).getTime() - nowMs);
  const totalHours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return `${days}D ${String(hours).padStart(2, '0')}H LEFT`;
  const mins = Math.floor((diffMs % 3_600_000) / 60_000);
  return `${String(hours).padStart(2, '0')}H ${String(mins).padStart(2, '0')}M LEFT`;
}
