import type { DigitalTwin, FitPreference, UserProfile } from './types';

export type OnboardingStep = 'style' | 'photos' | 'reveal';
export type PhotoReadiness = 'none' | 'partial' | 'ready';
export type ManagedPhotoSlotId = 'face' | 'body' | 'twin';

export const ONBOARDING_STEPS: readonly OnboardingStep[] = ['style', 'photos', 'reveal'] as const;

export const FIT_PREFERENCE_OPTIONS: ReadonlyArray<{
  id: FitPreference;
  label: string;
  detail: string;
}> = [
  { id: 'tailored', label: 'TAILORED', detail: 'Clean shoulder line, close drape' },
  { id: 'regular', label: 'REGULAR', detail: 'Balanced room, true-to-size length' },
  { id: 'oversized', label: 'OVERSIZED', detail: 'Dropped shoulders, boxy volume' }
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

export function derivePhotoReadiness(profile: Pick<UserProfile, 'facePhotoDataUrl' | 'bodyPhotoDataUrl'>): PhotoReadiness {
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
      title: 'FACE REFERENCE',
      photoDataUrl: profile.facePhotoDataUrl,
      emptyHeadline: 'Add a clear front-facing photo',
      emptyHint: 'Even natural light, no hat or sunglasses. Locks facial likeness across drops.',
      ctaLabel: 'ADD FACE PHOTO',
      required: true
    },
    {
      id: 'body',
      indexLabel: '02',
      title: 'FULL-BODY REFERENCE',
      photoDataUrl: profile.bodyPhotoDataUrl,
      emptyHeadline: 'Add a head-to-toe photo',
      emptyHint: 'Stand relaxed facing camera so hem lengths and shoulder drop match your frame.',
      ctaLabel: 'ADD BODY PHOTO',
      required: true
    },
    {
      id: 'twin',
      indexLabel: '03',
      title: 'STUDIO TWIN',
      photoDataUrl: twin.canonicalTwinDataUrl,
      emptyHeadline: 'Clean studio canvas not built yet',
      emptyHint: 'Generated automatically from your face and body photos for consistent lookbook renders.',
      ctaLabel: 'BUILD STUDIO TWIN',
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
      eyebrow: 'PERSONALIZE THIS DROP',
      headline: 'See every fit on your own body',
      body: 'Add a face and full-body photo once. Takes 30 seconds.',
      ctaLabel: 'ADD 2 PHOTOS',
      missingSlots: missing
    };
  }

  const label = missing[0] === 'face' ? 'face' : 'full-body';
  return {
    eyebrow: 'ONE PHOTO LEFT',
    headline: `Add your ${label} photo for sharper renders`,
    body: 'Completing both references locks your proportions and likeness.',
    ctaLabel: `ADD ${label.toUpperCase()} PHOTO`,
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
