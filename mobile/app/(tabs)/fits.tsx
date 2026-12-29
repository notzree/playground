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
  GarmentShopRow,
  HairlineButton
} from '../../src/components/EditorialUI';
import type { GarmentSlot } from '../../src/domain/types';
import { useAppState } from '../../src/state/AppStateContext';
import { COLORS, SPACE, TYPE } from '../../src/theme/tokens';

const SLOT_ORDER: GarmentSlot[] = ['outerwear', 'top', 'bottom', 'footwear', 'accessory'];

export default function MyFitsScreen() {
  const {
    data,
    error,
    busyAction,
    refresh,
    generateFit,
    deleteFitRender,
    clearError
  } = useAppState();

  const [refreshing, setRefreshing] = useState(false);
  const [expandedRenderId, setExpandedRenderId] = useState<string | null>(null);

  if (!data) return null;

  const firstPack = data.packs[0];

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.header}>
        <Text style={TYPE.label}>MY CURATED FITS</Text>
        <Text style={TYPE.mono}>{`${data.renders.length} SAVED`}</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.ink} />}
      >
        <ErrorBanner message={error} onDismiss={clearError} />

        {data.renders.length === 0 ? (
          <EmptyStateCard
            eyebrow="YOUR PERSONAL LOOKBOOK"
            headline="No tried-on fits yet"
            body="Every weekly fit you render on your body lands here with exact sizes and direct links to shop each piece."
            ctaLabel={firstPack ? `TRY ON ${firstPack.dropNumber}` : 'BROWSE DROP'}
            loading={Boolean(firstPack && busyAction === `tryon:${firstPack.id}`)}
            onPress={async () => {
              if (!firstPack) {
                router.push('/(tabs)');
                return;
              }
              await generateFit({
                packId: firstPack.id,
                sizes: firstPack.recommendedSizes,
                sceneId: 'studio-editorial',
                poseStyle: 'editorial'
              });
            }}
            secondaryLabel="BROWSE DROP"
            onSecondaryPress={() => router.push('/(tabs)')}
          />
        ) : (
          data.renders.map((render) => {
            const expanded = expandedRenderId === render.id;
            const garments = SLOT_ORDER.map((slot) => {
              const id = render.configuredItems?.[slot];
              return id ? data.garments[id] : null;
            }).filter((g): g is NonNullable<typeof g> => Boolean(g));
            const sizeSummary = SLOT_ORDER.filter((slot) => render.sizes?.[slot])
              .map((slot) => `${slot.toUpperCase()} ${render.sizes[slot]}`)
              .join(' · ');

            return (
              <View key={render.id} style={styles.fitCard}>
                <View style={styles.fitMeta}>
                  <Text style={TYPE.micro}>{render.packTitle}</Text>
                  <Text style={TYPE.mono}>{`${render.overallFitScore}% FIT`}</Text>
                </View>

                <View style={styles.fitFrame}>
                  <Image
                    source={{ uri: render.imageDataUrl }}
                    style={styles.fitImage}
                    resizeMode="cover"
                  />
                </View>

                <View style={styles.fitBody}>
                  <Text style={TYPE.micro}>{sizeSummary || 'STANDARD SIZING'}</Text>
                  <Text style={[TYPE.bodyMuted, { fontSize: 12, marginTop: 4 }]}>
                    {`Rendered via ${render.model} · ${new Date(render.createdAt).toLocaleDateString()}`}
                  </Text>

                  <View style={styles.fitActions}>
                    <Pressable
                      onPress={() => setExpandedRenderId(expanded ? null : render.id)}
                      style={styles.shopToggleBtn}
                    >
                      <Text style={TYPE.label}>
                        {expanded ? 'HIDE PIECES' : `SHOP ${garments.length} PIECES`}
                      </Text>
                    </Pressable>
                    <HairlineButton
                      label="DELETE"
                      variant="danger"
                      loading={busyAction === `deleteRender:${render.id}`}
                      onPress={() => deleteFitRender(render.id)}
                    />
                  </View>

                  {expanded ? (
                    <View style={{ marginTop: SPACE.sm }}>
                      {garments.map((g) => (
                        <GarmentShopRow
                          key={g.id}
                          garment={g}
                          selectedSize={render.sizes?.[g.slot]}
                        />
                      ))}
                    </View>
                  ) : null}
                </View>
              </View>
            );
          })
        )}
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
  fitCard: {
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: SPACE.xl,
    backgroundColor: COLORS.bg
  },
  fitMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border
  },
  fitFrame: {
    width: '100%',
    aspectRatio: 2 / 3,
    backgroundColor: COLORS.surface
  },
  fitImage: {
    width: '100%',
    height: '100%'
  },
  fitBody: {
    padding: SPACE.md
  },
  fitActions: {
    flexDirection: 'row',
    gap: SPACE.sm,
    marginTop: SPACE.md
  },
  shopToggleBtn: {
    flex: 1,
    minHeight: 46,
    borderWidth: 1,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bg
  }
});
