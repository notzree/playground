import React, { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ErrorBanner,
  GarmentShopRow,
  HairlineButton,
  PhotoFrame
} from '../src/components/EditorialUI';
import {
  FIT_PREFERENCE_OPTIONS,
  derivePhotoReadiness,
  formatHeightDisplay,
  getNextOnboardingStep,
  getPrevOnboardingStep,
  getStepProgress,
  type OnboardingStep
} from '../src/domain/onboarding';
import type { FitPreference, FitRender } from '../src/domain/types';
import { useAppState } from '../src/state/AppStateContext';
import { COLORS, SPACE, TYPE } from '../src/theme/tokens';
import { promptAndPickPhoto } from '../src/utils/photoPicker';

export default function OnboardingScreen() {
  const {
    data,
    error,
    busyAction,
    updateProfile,
    setReferencePhoto,
    generateFit,
    completeOnboarding,
    clearError
  } = useAppState();

  const [step, setStep] = useState<OnboardingStep>('style');
  const [heightCm, setHeightCm] = useState<number>(data?.profile.heightCm || 178);
  const [fitPreference, setFitPreference] = useState<FitPreference>(
    data?.profile.fitPreference || 'oversized'
  );
  const [firstFit, setFirstFit] = useState<FitRender | null>(null);
  const [generatingFirstFit, setGeneratingFirstFit] = useState(false);
  const revealTriggeredRef = useRef(false);

  const profile = data?.profile;
  const featuredPack = data?.packs[0];
  const progress = getStepProgress(step);
  const readiness = profile
    ? derivePhotoReadiness(profile)
    : 'none';

  useEffect(() => {
    if (profile) {
      setHeightCm(profile.heightCm);
      setFitPreference(profile.fitPreference);
    }
  }, [profile?.heightCm, profile?.fitPreference]);

  useEffect(() => {
    if (step !== 'reveal' || !featuredPack || revealTriggeredRef.current) return;
    revealTriggeredRef.current = true;
    setGeneratingFirstFit(true);
    generateFit({
      packId: featuredPack.id,
      sizes: featuredPack.recommendedSizes,
      sceneId: 'studio-editorial',
      poseStyle: 'editorial'
    })
      .then((render) => {
        if (render) setFirstFit(render);
      })
      .finally(() => setGeneratingFirstFit(false));
  }, [step, featuredPack, generateFit]);

  if (!data || !profile || !featuredPack) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.centerState}>
          <ActivityIndicator size="small" color={COLORS.ink} />
        </View>
      </SafeAreaView>
    );
  }

  const handleSkip = async () => {
    await completeOnboarding();
    router.replace('/(tabs)');
  };

  const handleStep1Continue = async () => {
    await updateProfile({
      heightCm,
      fitPreference,
      recalculateMeasurements: true
    });
    const next = getNextOnboardingStep('style');
    if (next) setStep(next);
  };

  const handleStep2Continue = () => {
    revealTriggeredRef.current = false;
    setFirstFit(null);
    const next = getNextOnboardingStep('photos');
    if (next) setStep(next);
  };

  const handleBack = () => {
    const prev = getPrevOnboardingStep(step);
    if (prev) setStep(prev);
  };

  const handleFinish = async () => {
    await completeOnboarding();
    router.replace('/(tabs)');
  };

  const packGarments = Object.values(featuredPack.defaultItems)
    .map((id) => (id ? data.garments[id] : null))
    .filter((g): g is NonNullable<typeof g> => Boolean(g));

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <View style={styles.topBarLeft}>
          {step !== 'style' ? (
            <Pressable onPress={handleBack} hitSlop={8}>
              <Text style={TYPE.micro}>← BACK</Text>
            </Pressable>
          ) : (
            <Text style={TYPE.label}>PLAYGROUND</Text>
          )}
        </View>
        <Text style={TYPE.mono}>{`0${progress.current} / 0${progress.total}`}</Text>
        <Pressable onPress={handleSkip} hitSlop={8}>
          <Text style={[TYPE.micro, { color: COLORS.ink }]}>SKIP</Text>
        </Pressable>
      </View>

      <View style={styles.progressTrack}>
        <View
          style={[
            styles.progressFill,
            { width: `${(progress.current / progress.total) * 100}%` }
          ]}
        />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ErrorBanner message={error} onDismiss={clearError} />

        {step === 'style' ? (
          <View>
            <Text style={TYPE.micro}>{`${featuredPack.dropNumber} · WEEKLY CURATED FITS`}</Text>
            <Text style={[TYPE.display, { marginTop: SPACE.sm }]}>
              Full fits, rendered on your real body.
            </Text>
            <Text style={[TYPE.bodyMuted, { marginTop: SPACE.sm }]}>
              Set your frame and silhouette preference in ten seconds. Change anything later.
            </Text>

            <View style={styles.dropPreviewStrip}>
              <View style={styles.dropPreviewTop}>
                <Text style={TYPE.micro}>THIS WEEK</Text>
                <Text style={TYPE.micro}>{`${data.packs.length} FULL FITS`}</Text>
              </View>
              <Text style={[TYPE.body, { marginTop: SPACE.xs }]}>{featuredPack.title}</Text>
              <Text style={[TYPE.bodyMuted, { fontSize: 12, marginTop: 2 }]}>
                {featuredPack.subtitle}
              </Text>
            </View>

            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeaderRow}>
                <Text style={TYPE.micro}>HEIGHT</Text>
                <Text style={TYPE.mono}>{formatHeightDisplay(heightCm)}</Text>
              </View>
              <View style={styles.stepperRow}>
                <Pressable
                  onPress={() => setHeightCm((h) => Math.max(145, h - 2))}
                  style={styles.stepperBtn}
                >
                  <Text style={styles.stepperSymbol}>−</Text>
                </Pressable>
                <View style={styles.stepperPresets}>
                  {[165, 173, 178, 183, 188].map((preset) => {
                    const active = Math.abs(heightCm - preset) <= 1;
                    return (
                      <Pressable
                        key={preset}
                        onPress={() => setHeightCm(preset)}
                        style={[styles.presetChip, active && styles.presetChipActive]}
                      >
                        <Text
                          style={[
                            styles.presetChipText,
                            active && styles.presetChipTextActive
                          ]}
                        >
                          {`${preset}`}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Pressable
                  onPress={() => setHeightCm((h) => Math.min(210, h + 2))}
                  style={styles.stepperBtn}
                >
                  <Text style={styles.stepperSymbol}>+</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.sectionBlock}>
              <Text style={TYPE.micro}>SILHOUETTE PREFERENCE</Text>
              <View style={{ marginTop: SPACE.sm, gap: SPACE.sm }}>
                {FIT_PREFERENCE_OPTIONS.map((opt) => {
                  const active = fitPreference === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() => setFitPreference(opt.id)}
                      style={[styles.optionCard, active && styles.optionCardActive]}
                    >
                      <View style={styles.optionHeader}>
                        <Text style={[TYPE.label, active && { color: COLORS.inverseInk }]}>
                          {opt.label}
                        </Text>
                        <Text
                          style={[
                            TYPE.micro,
                            { color: active ? COLORS.inverseInk : COLORS.inkMuted }
                          ]}
                        >
                          {active ? 'SELECTED' : ''}
                        </Text>
                      </View>
                      <Text
                        style={[
                          TYPE.bodyMuted,
                          { fontSize: 12, marginTop: 4 },
                          active && { color: '#D4D4CE' }
                        ]}
                      >
                        {opt.detail}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
        ) : null}

        {step === 'photos' ? (
          <View>
            <Text style={TYPE.micro}>REFERENCE PHOTOS · 30 SECONDS</Text>
            <Text style={[TYPE.display, { marginTop: SPACE.sm }]}>
              Two photos unlock every drop.
            </Text>
            <Text style={[TYPE.bodyMuted, { marginTop: SPACE.sm }]}>
              Natural daylight works best. Photos stay private and can be replaced or deleted anytime.
            </Text>

            <View style={styles.photoGrid}>
              <View style={{ flex: 1 }}>
                <PhotoFrame
                  indexLabel="01"
                  title="FACE"
                  photoDataUrl={profile.facePhotoDataUrl}
                  emptyHeadline="Clear face photo"
                  emptyHint="Front-facing, no hat or sunglasses."
                  ctaLabel="ADD FACE"
                  loading={busyAction === 'profile'}
                  onAddOrReplace={() =>
                    promptAndPickPhoto((url) => {
                      setReferencePhoto('face', url);
                    })
                  }
                  onRemove={() => setReferencePhoto('face', null)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PhotoFrame
                  indexLabel="02"
                  title="FULL BODY"
                  photoDataUrl={profile.bodyPhotoDataUrl}
                  emptyHeadline="Head-to-toe"
                  emptyHint="Relaxed stance so lengths match your frame."
                  ctaLabel="ADD BODY"
                  loading={busyAction === 'profile'}
                  onAddOrReplace={() =>
                    promptAndPickPhoto((url) => {
                      setReferencePhoto('body', url);
                    })
                  }
                  onRemove={() => setReferencePhoto('body', null)}
                />
              </View>
            </View>

            <View style={styles.readinessNote}>
              <Text style={TYPE.micro}>
                {readiness === 'ready'
                  ? '2 OF 2 READY · FULL LIKENESS & PROPORTION LOCK'
                  : readiness === 'partial'
                    ? '1 OF 2 ADDED · ADD THE SECOND FOR FULL ACCURACY, OR CONTINUE NOW'
                    : 'OPTIONAL · YOU CAN BROWSE DROP 01 FIRST AND ADD PHOTOS LATER'}
              </Text>
            </View>
          </View>
        ) : null}

        {step === 'reveal' ? (
          <View>
            <Text style={[TYPE.micro, { color: firstFit ? COLORS.success : COLORS.inkMuted }]}>
              {generatingFirstFit
                ? 'TAILORING DROP 01 TO YOUR FRAME'
                : firstFit
                  ? '✓ FIRST CURATED FIT READY'
                  : 'DROP 01 PREVIEW'}
            </Text>
            <Text style={[TYPE.display, { marginTop: SPACE.xs }]}>{featuredPack.title}</Text>
            <Text style={[TYPE.bodyMuted, { marginTop: SPACE.xs }]}>
              {`Sized for ${formatHeightDisplay(profile.heightCm)} · ${profile.fitPreference.toUpperCase()} silhouette.`}
            </Text>

            <View style={styles.revealFrame}>
              {generatingFirstFit ? (
                <View style={styles.centerState}>
                  <ActivityIndicator size="small" color={COLORS.ink} />
                  <Text style={[TYPE.micro, { marginTop: SPACE.md }]}>
                    RENDERING YOUR FIT...
                  </Text>
                </View>
              ) : firstFit?.imageDataUrl ? (
                <Image
                  source={{ uri: firstFit.imageDataUrl }}
                  style={styles.revealImage}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.centerState}>
                  <Text style={TYPE.bodyMuted}>Preview unavailable. Enter Drop 01 to retry.</Text>
                </View>
              )}
            </View>

            {firstFit ? (
              <View style={styles.revealMetaStrip}>
                <Text style={TYPE.micro}>{`FIT MATCH ${firstFit.overallFitScore}%`}</Text>
                <Text style={TYPE.mono}>{`BUNDLE $${featuredPack.bundlePrice}`}</Text>
              </View>
            ) : null}

            <View style={{ marginTop: SPACE.lg }}>
              <Text style={TYPE.micro}>PIECES IN THIS FIT</Text>
              {packGarments.slice(0, 4).map((g) => (
                <GarmentShopRow
                  key={g.id}
                  garment={g}
                  selectedSize={featuredPack.recommendedSizes[g.slot]}
                />
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footerBar}>
        {step === 'style' ? (
          <HairlineButton
            label="CONTINUE TO PHOTOS"
            onPress={handleStep1Continue}
            loading={busyAction === 'profile'}
          />
        ) : null}

        {step === 'photos' ? (
          <View style={{ gap: SPACE.sm }}>
            <HairlineButton
              label={readiness === 'none' ? 'PREVIEW DROP 01 FIRST' : 'RENDER MY FIRST FIT'}
              onPress={handleStep2Continue}
            />
          </View>
        ) : null}

        {step === 'reveal' ? (
          <HairlineButton
            label="ENTER DROP 01"
            onPress={handleFinish}
            disabled={generatingFirstFit}
            loading={busyAction === 'profile'}
          />
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.md
  },
  topBarLeft: {
    minWidth: 96
  },
  progressTrack: {
    height: 1,
    backgroundColor: COLORS.border,
    width: '100%'
  },
  progressFill: {
    height: 1,
    backgroundColor: COLORS.ink
  },
  content: {
    padding: SPACE.md,
    paddingBottom: SPACE.xxl
  },
  dropPreviewStrip: {
    marginTop: SPACE.lg,
    padding: SPACE.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  dropPreviewTop: {
    flexDirection: 'row',
    justifyContent: 'space-between'
  },
  sectionBlock: {
    marginTop: SPACE.lg
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACE.sm
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm
  },
  stepperBtn: {
    width: 44,
    height: 44,
    borderWidth: 1,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center'
  },
  stepperSymbol: {
    fontSize: 20,
    color: COLORS.ink,
    fontWeight: '300'
  },
  stepperPresets: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 4
  },
  presetChip: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bg
  },
  presetChipActive: {
    backgroundColor: COLORS.ink,
    borderColor: COLORS.ink
  },
  presetChipText: {
    ...TYPE.mono,
    fontSize: 11,
    color: COLORS.ink
  },
  presetChipTextActive: {
    color: COLORS.inverseInk
  },
  optionCard: {
    padding: SPACE.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg
  },
  optionCardActive: {
    backgroundColor: COLORS.ink,
    borderColor: COLORS.ink
  },
  optionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  photoGrid: {
    flexDirection: 'row',
    gap: SPACE.sm,
    marginTop: SPACE.lg
  },
  readinessNote: {
    marginTop: SPACE.md,
    padding: SPACE.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  revealFrame: {
    marginTop: SPACE.md,
    width: '100%',
    aspectRatio: 2 / 3,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden'
  },
  revealImage: {
    width: '100%',
    height: '100%'
  },
  revealMetaStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: SPACE.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACE.lg
  },
  footerBar: {
    padding: SPACE.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.bg
  }
});
