import React, { useMemo, useState } from 'react';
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
  GarmentShopRow,
  HairlineButton
} from '../../src/components/EditorialUI';
import {
  deriveDropOnboardingNudge,
  formatDropCountdown,
  formatHeightDisplay,
  rankPacksByPreferences
} from '../../src/domain/onboarding';
import type { GarmentSlot, WeeklyPack } from '../../src/domain/types';
import { useAppState } from '../../src/state/AppStateContext';
import { COLORS, SPACE, TYPE } from '../../src/theme/tokens';

const SLOT_ORDER: GarmentSlot[] = ['outerwear', 'top', 'bottom', 'footwear', 'accessory'];

export default function DropScreen() {
  const {
    data,
    error,
    busyAction,
    refresh,
    generateFit,
    toggleSavePack,
    clearError
  } = useAppState();

  const [refreshing, setRefreshing] = useState(false);
  const [expandedPackId, setExpandedPackId] = useState<string | null>(null);
  const [sizeOverrides, setSizeOverrides] = useState<
    Record<string, Partial<Record<GarmentSlot, string>>>
  >({});

  const latestRenderByPack = useMemo(() => {
    const map = new Map<string, (NonNullable<typeof data>['renders'])[number]>();
    for (const r of data?.renders || []) {
      if (!map.has(r.packId)) map.set(r.packId, r);
    }
    return map;
  }, [data?.renders]);

  if (!data) return null;

  const nudge = deriveDropOnboardingNudge(data.profile);
  const countdown = formatDropCountdown(data.dropEndsAt);
  const orderedPacks = rankPacksByPreferences(
    data.packs,
    data.profile.stylePreferences || []
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  const getPackSizes = (pack: WeeklyPack): Partial<Record<GarmentSlot, string>> => ({
    ...pack.recommendedSizes,
    ...(sizeOverrides[pack.id] || {})
  });

  const handleSelectSize = (packId: string, slot: GarmentSlot, size: string) => {
    setSizeOverrides((prev) => ({
      ...prev,
      [packId]: {
        ...(prev[packId] || {}),
        [slot]: size
      }
    }));
  };

  const handleTryOn = async (pack: WeeklyPack) => {
    const render = await generateFit({
      packId: pack.id,
      sizes: getPackSizes(pack),
      sceneId: pack.defaultScene || 'studio-editorial',
      poseStyle: 'editorial'
    });
    if (render) {
      setExpandedPackId(pack.id);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={TYPE.label}>PLAYGROUND</Text>
          <Text style={[TYPE.micro, { marginTop: 2 }]}>
            {formatHeightDisplay(data.profile.heightCm)}
          </Text>
        </View>
        <View style={styles.countdownBadge}>
          <Text style={TYPE.mono}>{countdown}</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.ink} />}
      >
        <ErrorBanner message={error} onDismiss={clearError} />

        {nudge ? (
          <View style={{ marginBottom: SPACE.lg }}>
            <EmptyStateCard
              eyebrow={nudge.eyebrow}
              headline={nudge.headline}
              body={nudge.body}
              ctaLabel={nudge.ctaLabel}
              onPress={() => router.push('/(tabs)/photos')}
            />
          </View>
        ) : null}

        <View style={styles.sectionHeading}>
          <Text style={TYPE.micro}>WEEKLY CURATED FULL FITS</Text>
          <Text style={TYPE.micro}>{`${data.packs.length} LOOKS`}</Text>
        </View>

        {orderedPacks.map((pack) => {
          const sizes = getPackSizes(pack);
          const render = latestRenderByPack.get(pack.id);
          const isBusy = busyAction === `tryon:${pack.id}`;
          const expanded = expandedPackId === pack.id;
          const garments = SLOT_ORDER.map((slot) => {
            const id = pack.defaultItems[slot];
            return id ? data.garments[id] : null;
          }).filter((g): g is NonNullable<typeof g> => Boolean(g));
          const tagLine = (pack.vibeTags || []).slice(0, 2).join(' · ');

          return (
            <View key={pack.id} style={styles.packCard}>
              <View style={styles.packMetaBar}>
                <Text style={[TYPE.micro, { flexShrink: 1 }]} numberOfLines={1}>
                  {tagLine ? `${pack.dropCode} · ${tagLine}` : pack.dropCode}
                </Text>
                <Text style={TYPE.mono}>{`${pack.overallFitScore}% FIT`}</Text>
              </View>

              <View style={styles.lookVisual}>
                {render?.imageDataUrl ? (
                  <Image
                    source={{ uri: render.imageDataUrl }}
                    style={styles.lookImage}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={styles.lookEditorialPlate}>
                    <Text style={TYPE.micro}>{pack.weekLabel}</Text>
                    <View style={styles.swatchPalette}>
                      {garments.map((g) => (
                        <View
                          key={g.id}
                          style={[
                            styles.paletteBlock,
                            { backgroundColor: g.swatch || COLORS.surfaceAlt }
                          ]}
                        />
                      ))}
                    </View>
                    <Text style={[TYPE.title, { textAlign: 'center', marginTop: SPACE.md }]}>
                      {pack.title}
                    </Text>
                    <Text
                      style={[
                        TYPE.bodyMuted,
                        { textAlign: 'center', marginTop: SPACE.xs, maxWidth: 260 }
                      ]}
                    >
                      {pack.subtitle}
                    </Text>
                  </View>
                )}
              </View>

              <View style={styles.packBody}>
                <View style={styles.packTitleRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={TYPE.title}>{pack.title}</Text>
                    <Text style={[TYPE.bodyMuted, { marginTop: 4 }]}>{pack.subtitle}</Text>
                  </View>
                </View>

                <View style={styles.priceStrip}>
                  <Text style={TYPE.micro}>{`${garments.length} PIECES`}</Text>
                  <Text style={TYPE.mono}>
                    {`FULL FIT $${pack.bundlePrice} (SAVE ${pack.bundleDiscountPct}%)`}
                  </Text>
                </View>

                <View style={styles.packActions}>
                  <HairlineButton
                    label={render ? 'RE-RENDER FIT' : 'TRY ON THIS FIT'}
                    onPress={() => handleTryOn(pack)}
                    loading={isBusy}
                    style={{ flex: 1 }}
                  />
                  <HairlineButton
                    label={pack.social.saved ? 'SAVED' : 'SAVE'}
                    onPress={() => toggleSavePack(pack.id)}
                    variant="secondary"
                  />
                </View>

                <Pressable
                  onPress={() => setExpandedPackId(expanded ? null : pack.id)}
                  style={styles.expandToggle}
                >
                  <Text style={TYPE.label}>
                    {expanded ? 'HIDE PIECES & SIZING' : 'VIEW PIECES, SIZES & SHOP'}
                  </Text>
                  <Text style={TYPE.mono}>{expanded ? '−' : '+'}</Text>
                </Pressable>

                {expanded ? (
                  <View style={styles.garmentList}>
                    {garments.map((g) => (
                      <GarmentShopRow
                        key={g.id}
                        garment={g}
                        selectedSize={sizes[g.slot]}
                        availableSizes={g.isFootwear ? data.shoeSizes : data.sizes}
                        onSelectSize={(sz) => handleSelectSize(pack.id, g.slot, sz)}
                      />
                    ))}
                  </View>
                ) : null}
              </View>
            </View>
          );
        })}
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
  countdownBadge: {
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 6,
    backgroundColor: COLORS.surface
  },
  content: {
    padding: SPACE.md,
    paddingBottom: SPACE.xxl
  },
  sectionHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACE.md
  },
  packCard: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    marginBottom: SPACE.xl
  },
  packMetaBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border
  },
  lookVisual: {
    width: '100%',
    aspectRatio: 2 / 3,
    backgroundColor: COLORS.surface,
    overflow: 'hidden'
  },
  lookImage: {
    width: '100%',
    height: '100%'
  },
  lookEditorialPlate: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACE.xl
  },
  swatchPalette: {
    flexDirection: 'row',
    gap: SPACE.sm,
    marginTop: SPACE.md
  },
  paletteBlock: {
    width: 34,
    height: 68,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  packBody: {
    padding: SPACE.md
  },
  packTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between'
  },
  priceStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: SPACE.md,
    paddingVertical: SPACE.sm,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.border
  },
  packActions: {
    flexDirection: 'row',
    gap: SPACE.sm,
    marginTop: SPACE.md
  },
  expandToggle: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: SPACE.md,
    marginTop: SPACE.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border
  },
  garmentList: {
    marginTop: SPACE.xs
  }
});
