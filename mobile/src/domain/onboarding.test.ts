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
  toggleStylePreference,
  rankPacksByPreferences,
  formatHeightDisplay,
  formatDropCountdown
} from './onboarding';

test('onboarding state machine routes new users to onboarding and completed users to tabs', () => {
  assert.equal(deriveInitialRoute({ onboardingCompleted: false }), '/onboarding');
  assert.equal(deriveInitialRoute({ onboardingCompleted: true }), '/(tabs)');

  assert.equal(getNextOnboardingStep('preferences'), 'photos');
  assert.equal(getNextOnboardingStep('photos'), 'reveal');
  assert.equal(getNextOnboardingStep('reveal'), null);

  assert.equal(getPrevOnboardingStep('preferences'), null);
  assert.equal(getPrevOnboardingStep('photos'), 'preferences');
  assert.equal(getPrevOnboardingStep('reveal'), 'photos');

  assert.deepEqual(getStepProgress('photos'), { current: 2, total: 3 });
});

test('drop style preferences toggle cleanly and rank matching packs first', () => {
  let prefs = toggleStylePreference([], 'technical');
  assert.deepEqual(prefs, ['technical']);
  prefs = toggleStylePreference(prefs, 'minimal');
  assert.deepEqual(prefs, ['technical', 'minimal']);
  prefs = toggleStylePreference(prefs, 'technical');
  assert.deepEqual(prefs, ['minimal']);

  const packs = [
    { id: 'pack-neo-utilitarian', title: 'Neo-Utilitarian Street', subtitle: 'Waxed canvas', vibeTags: ['Workwear'] },
    { id: 'pack-tokyo-shell', title: 'Tokyo Technical Shell', subtitle: '3L storm armor', vibeTags: ['Gorpcore', '3L Shell'] }
  ] as Parameters<typeof rankPacksByPreferences>[0];

  const ranked = rankPacksByPreferences(packs, ['technical']);
  assert.equal(ranked[0].id, 'pack-tokyo-shell');
});

test('empty-state launchpad nudges guide users with missing photos and disappear once ready', () => {
  assert.equal(derivePhotoReadiness({ facePhotoDataUrl: null, bodyPhotoDataUrl: null }), 'none');
  const twoMissing = deriveDropOnboardingNudge({ facePhotoDataUrl: null, bodyPhotoDataUrl: null });
  assert.ok(twoMissing);
  assert.deepEqual(twoMissing.missingSlots, ['face', 'body']);
  assert.equal(twoMissing.ctaLabel, 'UPLOAD PHOTOS');

  assert.equal(derivePhotoReadiness({ facePhotoDataUrl: 'data:image/png;base64,a', bodyPhotoDataUrl: null }), 'partial');
  const oneMissing = deriveDropOnboardingNudge({ facePhotoDataUrl: 'data:image/png;base64,a', bodyPhotoDataUrl: null });
  assert.ok(oneMissing);
  assert.deepEqual(oneMissing.missingSlots, ['body']);
  assert.equal(oneMissing.ctaLabel, 'UPLOAD FULL-BODY');

  assert.equal(derivePhotoReadiness({ facePhotoDataUrl: 'data:image/png;base64,a', bodyPhotoDataUrl: 'data:image/png;base64,b' }), 'ready');
  assert.equal(deriveDropOnboardingNudge({ facePhotoDataUrl: 'data:image/png;base64,a', bodyPhotoDataUrl: 'data:image/png;base64,b' }), null);

  const slots = derivePhotoSlots(
    { facePhotoDataUrl: 'data:image/png;base64,a', bodyPhotoDataUrl: null },
    { canonicalTwinDataUrl: null }
  );
  assert.deepEqual(slots.map((s) => s.id), ['face', 'body', 'twin']);
});

test('editorial display formatters produce expected height and countdown strings', () => {
  assert.equal(formatHeightDisplay(178), `5'10" / 178CM`);
  const now = Date.parse('2026-12-29T12:00:00Z');
  assert.equal(formatDropCountdown('2026-12-31T15:00:00Z', now), '2D 03H LEFT');
  assert.equal(formatDropCountdown('2026-12-29T14:05:00Z', now), '02H 05M LEFT');
});
