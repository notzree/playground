import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveInitialRoute,
  derivePhotoReadiness,
  deriveDropOnboardingNudge,
  derivePhotoSlots,
  getNextOnboardingStep,
  getPrevOnboardingStep,
  getStepProgress,
  formatHeightDisplay,
  formatDropCountdown
} from './onboarding';

test('onboarding state machine routes new users to onboarding and completed users to tabs', () => {
  assert.equal(deriveInitialRoute({ onboardingCompleted: false }), '/onboarding');
  assert.equal(deriveInitialRoute({ onboardingCompleted: true }), '/(tabs)');

  assert.equal(getNextOnboardingStep('style'), 'photos');
  assert.equal(getNextOnboardingStep('photos'), 'reveal');
  assert.equal(getNextOnboardingStep('reveal'), null);

  assert.equal(getPrevOnboardingStep('style'), null);
  assert.equal(getPrevOnboardingStep('photos'), 'style');
  assert.equal(getPrevOnboardingStep('reveal'), 'photos');

  assert.deepEqual(getStepProgress('photos'), { current: 2, total: 3 });
});

test('empty-state launchpad nudges guide users with missing photos and disappear once ready', () => {
  assert.equal(derivePhotoReadiness({ facePhotoDataUrl: null, bodyPhotoDataUrl: null }), 'none');
  const twoMissing = deriveDropOnboardingNudge({ facePhotoDataUrl: null, bodyPhotoDataUrl: null });
  assert.ok(twoMissing);
  assert.deepEqual(twoMissing.missingSlots, ['face', 'body']);
  assert.equal(twoMissing.ctaLabel, 'ADD 2 PHOTOS');

  assert.equal(derivePhotoReadiness({ facePhotoDataUrl: 'data:image/png;base64,a', bodyPhotoDataUrl: null }), 'partial');
  const oneMissing = deriveDropOnboardingNudge({ facePhotoDataUrl: 'data:image/png;base64,a', bodyPhotoDataUrl: null });
  assert.ok(oneMissing);
  assert.deepEqual(oneMissing.missingSlots, ['body']);
  assert.equal(oneMissing.ctaLabel, 'ADD FULL-BODY PHOTO');

  assert.equal(derivePhotoReadiness({ facePhotoDataUrl: 'data:image/png;base64,a', bodyPhotoDataUrl: 'data:image/png;base64,b' }), 'ready');
  assert.equal(deriveDropOnboardingNudge({ facePhotoDataUrl: 'data:image/png;base64,a', bodyPhotoDataUrl: 'data:image/png;base64,b' }), null);

  const slots = derivePhotoSlots(
    { facePhotoDataUrl: 'data:image/png;base64,a', bodyPhotoDataUrl: null },
    { canonicalTwinDataUrl: null }
  );
  assert.deepEqual(slots.map((s) => s.id), ['face', 'body', 'twin']);
  assert.equal(slots[0].photoDataUrl, 'data:image/png;base64,a');
  assert.equal(slots[1].photoDataUrl, null);
});

test('editorial display formatters produce expected height and countdown strings', () => {
  assert.equal(formatHeightDisplay(178), `5'10" / 178CM`);
  const now = Date.parse('2026-12-29T12:00:00Z');
  assert.equal(formatDropCountdown('2026-12-31T15:00:00Z', now), '2D 03H LEFT');
  assert.equal(formatDropCountdown('2026-12-29T14:05:00Z', now), '02H 05M LEFT');
});
