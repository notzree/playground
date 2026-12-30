import React, { useState } from 'react';
import { router } from 'expo-router';
import {
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  EmptyStateCard,
  ErrorBanner,
  HairlineButton,
  PhotoFrame
} from '../../src/components/EditorialUI';
import {
  DROP_STYLE_PREFERENCES,
  derivePhotoReadiness,
  derivePhotoSlots,
  formatHeightDisplay,
  toggleStylePreference
} from '../../src/domain/onboarding';
import { useAppState } from '../../src/state/AppStateContext';
import { COLORS, SPACE, TYPE } from '../../src/theme/tokens';
import { promptAndPickPhoto } from '../../src/utils/photoPicker';

export default function PhotosScreen() {
  const {
    data,
    error,
    busyAction,
    refresh,
    updateProfile,
    setReferencePhoto,
    buildStudioTwin,
    clearStudioTwin,
    addClosetAnchorPhoto,
    deleteClosetAnchor,
    clearError
  } = useAppState();

  const [refreshing, setRefreshing] = useState(false);

  if (!data) return null;

  const { profile, digitalTwin, ownedAnchors } = data;
  const slots = derivePhotoSlots(profile, digitalTwin);
  const readiness = derivePhotoReadiness(profile);

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.header}>
        <Text style={TYPE.label}>PHOTO LIBRARY</Text>
        <Text style={[TYPE.micro, { color: readiness === 'ready' ? COLORS.success : COLORS.inkMuted }]}>
          {readiness === 'ready'
            ? 'READY FOR TRY-ON'
            : readiness === 'partial'
              ? '1 OF 2 UPLOADED'
              : 'NEEDS PHOTOS'}
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.ink} />}
      >
        <ErrorBanner message={error} onDismiss={clearError} />

        <Text style={TYPE.micro}>PRIMARY TRY-ON REFERENCES</Text>
        <Text style={[TYPE.bodyMuted, { marginTop: 4, marginBottom: SPACE.md }]}>
          Manage the photos Playground uses to render weekly drops on your frame.
        </Text>

        <View style={{ gap: SPACE.lg }}>
          {slots.map((slot) => {
            if (slot.id === 'twin') {
              return (
                <PhotoFrame
                  key={slot.id}
                  indexLabel={slot.indexLabel}
                  title={slot.title}
                  photoDataUrl={slot.photoDataUrl}
                  emptyHeadline={slot.emptyHeadline}
                  emptyHint={
                    readiness === 'ready'
                      ? slot.emptyHint
                      : 'Upload both Face and Full-Body references above first to build your clean Studio Twin.'
                  }
                  ctaLabel={slot.ctaLabel}
                  loading={busyAction === 'twin'}
                  onAddOrReplace={() => {
                    if (readiness !== 'ready') return;
                    buildStudioTwin();
                  }}
                  onRemove={slot.photoDataUrl ? clearStudioTwin : undefined}
                />
              );
            }

            const slotKey = slot.id;
            return (
              <PhotoFrame
                key={slot.id}
                indexLabel={slot.indexLabel}
                title={slot.title}
                photoDataUrl={slot.photoDataUrl}
                emptyHeadline={slot.emptyHeadline}
                emptyHint={slot.emptyHint}
                ctaLabel={slot.ctaLabel}
                loading={busyAction === 'profile'}
                onAddOrReplace={() =>
                  promptAndPickPhoto((url) => {
                    setReferencePhoto(slotKey, url);
                  })
                }
                onRemove={() => setReferencePhoto(slotKey, null)}
              />
            );
          })}
        </View>

        <View style={styles.sectionDivider} />

        <View style={styles.sectionHeaderRow}>
          <View>
            <Text style={TYPE.micro}>OWNED CLOTHES ANCHORS</Text>
            <Text style={[TYPE.bodyMuted, { fontSize: 12, marginTop: 2 }]}>
              Optional photos of you in pieces you own to calibrate garment lengths.
            </Text>
          </View>
        </View>

        {ownedAnchors.length === 0 ? (
          <View style={{ marginTop: SPACE.md }}>
            <EmptyStateCard
              headline="No owned-clothes references"
              body="Optional. Add a photo of yourself in clothes you own to calibrate garment lengths."
              ctaLabel="ADD CLOSET PHOTO"
              loading={busyAction === 'anchor'}
              onPress={() =>
                promptAndPickPhoto((url) => {
                  addClosetAnchorPhoto(url);
                })
              }
            />
          </View>
        ) : (
          <View style={{ marginTop: SPACE.md, gap: SPACE.sm }}>
            {ownedAnchors.map((anchor) => (
              <View key={anchor.id} style={styles.anchorRow}>
                {anchor.photoDataUrl ? (
                  <Image
                    source={{ uri: anchor.photoDataUrl }}
                    style={styles.anchorThumb}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={styles.anchorThumb} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={TYPE.micro}>{anchor.slot}</Text>
                  <Text style={[TYPE.body, { marginTop: 2 }]}>{anchor.label}</Text>
                  {anchor.fitNote ? (
                    <Text style={[TYPE.bodyMuted, { fontSize: 12, marginTop: 2 }]} numberOfLines={2}>
                      {anchor.fitNote}
                    </Text>
                  ) : null}
                </View>
                <Pressable
                  onPress={() => deleteClosetAnchor(anchor.id)}
                  hitSlop={8}
                  style={styles.removeChip}
                >
                  <Text style={[TYPE.micro, { color: COLORS.danger }]}>REMOVE</Text>
                </Pressable>
              </View>
            ))}
            <HairlineButton
              label="+ ADD ANOTHER CLOSET PHOTO"
              variant="secondary"
              loading={busyAction === 'anchor'}
              onPress={() =>
                promptAndPickPhoto((url) => {
                  addClosetAnchorPhoto(url);
                })
              }
            />
          </View>
        )}

        <View style={styles.sectionDivider} />

        <Text style={TYPE.micro}>DROP PREFERENCES & FRAME</Text>
        <View style={styles.frameBox}>
          <View style={styles.frameRow}>
            <Text style={TYPE.body}>Height</Text>
            <View style={styles.miniStepper}>
              <Pressable
                onPress={() =>
                  updateProfile({
                    heightCm: Math.max(145, profile.heightCm - 2),
                    recalculateMeasurements: true
                  })
                }
                style={styles.miniStepBtn}
              >
                <Text style={TYPE.body}>−</Text>
              </Pressable>
              <Text style={TYPE.mono}>{formatHeightDisplay(profile.heightCm)}</Text>
              <Pressable
                onPress={() =>
                  updateProfile({
                    heightCm: Math.min(210, profile.heightCm + 2),
                    recalculateMeasurements: true
                  })
                }
                style={styles.miniStepBtn}
              >
                <Text style={TYPE.body}>+</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.styleWrap}>
            {DROP_STYLE_PREFERENCES.map((opt) => {
              const active = (profile.stylePreferences || []).includes(opt.id);
              return (
                <Pressable
                  key={opt.id}
                  onPress={() =>
                    updateProfile({
                      stylePreferences: toggleStylePreference(profile.stylePreferences || [], opt.id)
                    })
                  }
                  style={[styles.styleTagBtn, active && styles.prefBtnActive]}
                >
                  <Text style={[TYPE.micro, { color: active ? COLORS.inverseInk : COLORS.ink }]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ marginTop: SPACE.lg }}>
          <HairlineButton
            label="REPLAY ONBOARDING FLOW"
            variant="secondary"
            onPress={() => router.push('/onboarding')}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border
  },
  content: {
    padding: SPACE.md,
    paddingBottom: SPACE.xxl
  },
  sectionDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: SPACE.xl
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  anchorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    padding: SPACE.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg
  },
  anchorThumb: {
    width: 52,
    height: 68,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  removeChip: {
    paddingHorizontal: SPACE.sm,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  frameBox: {
    marginTop: SPACE.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACE.md,
    gap: SPACE.md
  },
  frameRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  miniStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm
  },
  miniStepBtn: {
    width: 32,
    height: 32,
    borderWidth: 1,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center'
  },
  styleWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACE.xs
  },
  styleTagBtn: {
    minHeight: 36,
    paddingHorizontal: SPACE.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bg
  },
  prefBtnActive: {
    backgroundColor: COLORS.ink,
    borderColor: COLORS.ink
  }
});
