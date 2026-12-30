import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  DROP_STYLE_PREFERENCES,
  derivePhotoReadiness,
  formatHeightDisplay,
  getNextOnboardingStep,
  getPrevOnboardingStep,
  getStepProgress,
  rankPacksByPreferences,
  toggleStylePreference,
  type OnboardingStep
} from '../src/domain/onboarding';
import type { FitRender, StylePreferenceId } from '../src/domain/types';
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

  const [step, setStep] = useState<OnboardingStep>('preferences');
  const [heightCm, setHeightCm] = useState<number>(data?.profile.heightCm || 178);
  const [stylePreferences, setStylePreferences] = useState<StylePreferenceId[]>(
    data?.profile.stylePreferences || []
  );
  const [firstFit, setFirstFit] = useState<FitRender | null>(null);
  const [generatingFirstFit, setGeneratingFirstFit] = useState(false);
  const revealTriggeredRef = useRef(false);

  const profile = data?.profile;
  const rankedPacks = useMemo(
    () => (data ? rankPacksByPreferences(data.packs, stylePreferences) : []),
    [data, stylePreferences]
  );
  const matchedPack = rankedPacks[0];
  const progress = getStepProgress(step);
  const readiness = profile ? derivePhotoReadiness(profile) : 'none';

  useEffect(() => {
    if (profile) {
      setHeightCm(profile.heightCm);
      if (profile.stylePreferences?.length) {
        setStylePreferences(profile.stylePreferences);
      }
    }
  }, [profile?.heightCm, profile?.stylePreferences]);

  useEffect(() => {
    if (step !== 'reveal' || !matchedPack || revealTriggeredRef.current) return;
    revealTriggeredRef.current = true;
    setGeneratingFirstFit(true);
    generateFit({
      packId: matchedPack.id,
      sizes: matchedPack.recommendedSizes,
      sceneId: 'studio-editorial',
      poseStyle: 'editorial'
    })
      .then((render) => {
        if (render) setFirstFit(render);
      })
      .finally(() => setGeneratingFirstFit(false));
  }, [step, matchedPack, generateFit]);

  if (!data || !profile || !matchedPack) {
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
      stylePreferences,
      recalculateMeasurements: true
    });
    const next = getNextOnboardingStep('preferences');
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

  const packGarments = Object.values(matchedPack.defaultItems)
    .map((id) => (id ? data.garments[id] : null))
    .filter((g): g is NonNullable<typeof g> => Boolean(g));

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <View style={styles.topBarLeft}>
          {step !== 'preferences' ? (
            <Pressable onPress={handleBack} hitSlop={8}>
              <Text style={TYPE.micro}>← BACK</Text>
            </Pressable>
          ) : (
            <Text style={TYPE.label}>PLAYGROUND</Text>
          )}
        </View>
        <Text style={TYPE.mono}>{`0${progress.current} / 0${progress.total}`}</Text>
        <View style={styles.topBarRight} />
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

        {step === 'preferences' ? (
          <View>
            <Text style={TYPE.micro}>01 · DROP PREFERENCES</Text>
            <Text style={[TYPE.display, { marginTop: SPACE.sm }]}>What do you wear?</Text>
            <Text style={[TYPE.bodyMuted, { marginTop: SPACE.sm }]}>
              Select styles for your weekly drops. You can change these anytime.
            </Text>

            <View style={styles.styleGrid}>
              {DROP_STYLE_PREFERENCES.map((opt) => {
                const active = stylePreferences.includes(opt.id);
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() =>
                      setStylePreferences((prev) => toggleStylePreference(prev, opt.id))
                    }
                    style={[styles.styleCell, active && styles.styleCellActive]}
                  >
                    <Text
                      style={[
                        TYPE.label,
                        active && { color: COLORS.inverseInk }
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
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
          </View>
        ) : null}

        {step === 'photos' ? (
          <View>
            <Text style={TYPE.micro}>02 · PHOTOS</Text>
            <Text style={[TYPE.display, { marginTop: SPACE.sm }]}>Reference photos</Text>
            <Text style={[TYPE.bodyMuted, { marginTop: SPACE.sm }]}>
              Private. Used to render garments on your frame. Replace or delete anytime.
            </Text>

            <View style={styles.photoGrid}>
              <View style={{ flex: 1 }}>
                <PhotoFrame
                  indexLabel="01"
                  title="FACE"
                  photoDataUrl={profile.facePhotoDataUrl}
                  emptyHeadline="Face photo"
                  emptyHint="Front-facing, natural light, no hat."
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
                  emptyHeadline="Full body"
                  emptyHint="Head-to-toe, relaxed stance."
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
                  ? '2 OF 2 UPLOADED'
                  : readiness === 'partial'
                    ? '1 OF 2 UPLOADED · ADD THE SECOND OR CONTINUE'
                    : 'OPTIONAL · YOU CAN UPLOAD PHOTOS LATER'}
              </Text>
            </View>
          </View>
        ) : null}

        {step === 'reveal' ? (
          <View>
            <Text style={[TYPE.micro, { color: firstFit ? COLORS.success : COLORS.inkMuted }]}>
              {generatingFirstFit
                ? '03 · GENERATING FIT'
                : firstFit
                  ? `03 · ${matchedPack.dropCode}`
                  : '03 · PREVIEW'}
            </Text>
            <Text style={[TYPE.display, { marginTop: SPACE.xs }]}>{matchedPack.title}</Text>
            <Text style={[TYPE.bodyMuted, { marginTop: SPACE.xs }]}>
              {matchedPack.subtitle}
            </Text>

            <View style={styles.revealFrame}>
              {generatingFirstFit ? (
                <View style={styles.centerState}>
                  <ActivityIndicator size="small" color={COLORS.ink} />
                  <Text style={[TYPE.micro, { marginTop: SPACE.md }]}>RENDERING...</Text>
                </View>
              ) : firstFit?.imageDataUrl ? (
                <Image
                  source={{ uri: firstFit.imageDataUrl }}
                  style={styles.revealImage}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.centerState}>
                  <Text style={TYPE.bodyMuted}>Unable to generate preview.</Text>
                </View>
              )}
            </View>

            {firstFit ? (
              <View style={styles.revealMetaStrip}>
                <Text style={TYPE.micro}>{`FIT ${firstFit.overallFitScore}%`}</Text>
                <Text style={TYPE.mono}>{`$${matchedPack.bundlePrice}`}</Text>
              </View>
            ) : null}

            <View style={{ marginTop: SPACE.lg }}>
              <Text style={TYPE.micro}>PIECES</Text>
              {packGarments.slice(0, 4).map((g) => (
                <GarmentShopRow
                  key={g.id}
                  garment={g}
                  selectedSize={matchedPack.recommendedSizes[g.slot]}
                />
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footerBar}>
        {step === 'preferences' ? (
          <View style={{ gap: SPACE.xs }}>
            <HairlineButton
              label="CONTINUE"
              onPress={handleStep1Continue}
              loading={busyAction === 'profile'}
            />
            <HairlineButton label="SKIP FOR NOW" variant="ghost" onPress={handleSkip} />
          </View>
        ) : null}

        {step === 'photos' ? (
          <View style={{ gap: SPACE.xs }}>
            <HairlineButton
              label={readiness === 'none' ? 'CONTINUE' : 'GENERATE FIT'}
              onPress={handleStep2Continue}
            />
            <HairlineButton label="SKIP FOR NOW" variant="ghost" onPress={handleSkip} />
          </View>
        ) : null}

        {step === 'reveal' ? (
          <HairlineButton
            label="ENTER"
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
  topBarRight: {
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
  styleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACE.sm,
    marginTop: SPACE.lg
  },
  styleCell: {
    width: '48.5%',
    minHeight: 54,
    paddingHorizontal: SPACE.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center'
  },
  styleCellActive: {
    backgroundColor: COLORS.ink,
    borderColor: COLORS.ink
  },
  sectionBlock: {
    marginTop: SPACE.xl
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
