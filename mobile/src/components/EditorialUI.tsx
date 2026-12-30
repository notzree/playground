import React from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle
} from 'react-native';
import { COLORS, RADIUS, SPACE, TYPE } from '../theme/tokens';
import type { Garment } from '../domain/types';

export function HairlineButton({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  style
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
}) {
  const isDisabled = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.buttonBase,
        variant === 'primary' && styles.buttonPrimary,
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'ghost' && styles.buttonGhost,
        variant === 'danger' && styles.buttonDanger,
        pressed && !isDisabled && styles.buttonPressed,
        isDisabled && styles.buttonDisabled,
        style
      ]}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={variant === 'primary' ? COLORS.inverseInk : COLORS.ink}
        />
      ) : (
        <Text
          style={[
            styles.buttonText,
            variant === 'primary' && styles.buttonTextPrimary,
            variant === 'danger' && styles.buttonTextDanger
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function EmptyStateCard({
  eyebrow,
  headline,
  body,
  ctaLabel,
  onPress,
  secondaryLabel,
  onSecondaryPress,
  loading = false
}: {
  eyebrow?: string;
  headline: string;
  body: string;
  ctaLabel: string;
  onPress: () => void;
  secondaryLabel?: string;
  onSecondaryPress?: () => void;
  loading?: boolean;
}) {
  return (
    <View style={styles.emptyCard}>
      {eyebrow ? <Text style={TYPE.micro}>{eyebrow}</Text> : null}
      <Text style={[TYPE.title, { marginTop: eyebrow ? SPACE.xs : 0 }]}>{headline}</Text>
      <Text style={[TYPE.bodyMuted, { marginTop: SPACE.sm }]}>{body}</Text>
      <View style={styles.emptyActions}>
        <HairlineButton label={ctaLabel} onPress={onPress} loading={loading} style={{ flex: 1 }} />
        {secondaryLabel && onSecondaryPress ? (
          <HairlineButton
            label={secondaryLabel}
            onPress={onSecondaryPress}
            variant="secondary"
            style={{ flex: 1 }}
          />
        ) : null}
      </View>
    </View>
  );
}

export function PhotoFrame({
  indexLabel,
  title,
  photoDataUrl,
  emptyHeadline,
  emptyHint,
  ctaLabel,
  onAddOrReplace,
  onRemove,
  loading = false,
  aspectRatio = 2 / 3
}: {
  indexLabel: string;
  title: string;
  photoDataUrl: string | null;
  emptyHeadline: string;
  emptyHint: string;
  ctaLabel: string;
  onAddOrReplace: () => void;
  onRemove?: () => void;
  loading?: boolean;
  aspectRatio?: number;
}) {
  return (
    <View style={styles.photoCard}>
      <View style={styles.photoCardHeader}>
        <Text style={[TYPE.micro, { flexShrink: 1 }]} numberOfLines={1}>
          {`${indexLabel} / ${title}`}
        </Text>
        {photoDataUrl ? (
          <Text style={[TYPE.micro, { color: COLORS.success, marginLeft: SPACE.xs }]}>ADDED</Text>
        ) : null}
      </View>

      <Pressable
        onPress={onAddOrReplace}
        disabled={loading}
        style={[styles.photoCanvas, { aspectRatio }]}
      >
        {photoDataUrl ? (
          <Image source={{ uri: photoDataUrl }} style={styles.photoImage} resizeMode="cover" />
        ) : (
          <View style={styles.photoPlaceholder}>
            <View style={styles.silhouetteOutline}>
              <Text style={styles.plusMark}>+</Text>
            </View>
            <Text style={[TYPE.label, { textAlign: 'center', marginTop: SPACE.md }]}>
              {emptyHeadline}
            </Text>
            <Text style={[TYPE.bodyMuted, { textAlign: 'center', marginTop: SPACE.xs, fontSize: 12 }]}>
              {emptyHint}
            </Text>
          </View>
        )}
        {loading ? (
          <View style={styles.photoBusyOverlay}>
            <ActivityIndicator size="small" color={COLORS.ink} />
          </View>
        ) : null}
      </Pressable>

      <View style={styles.photoFooter}>
        <HairlineButton
          label={photoDataUrl ? 'REPLACE' : ctaLabel}
          onPress={onAddOrReplace}
          variant={photoDataUrl ? 'secondary' : 'primary'}
          loading={loading}
          style={{ flex: 1 }}
        />
        {photoDataUrl && onRemove ? (
          <HairlineButton
            label="REMOVE"
            onPress={onRemove}
            variant="danger"
            disabled={loading}
          />
        ) : null}
      </View>
    </View>
  );
}

export function GarmentShopRow({
  garment,
  selectedSize,
  availableSizes,
  onSelectSize
}: {
  garment: Garment;
  selectedSize?: string;
  availableSizes?: string[];
  onSelectSize?: (size: string) => void;
}) {
  const openShop = () => {
    const query = encodeURIComponent(`${garment.brand} ${garment.name}`);
    const url =
      garment.buyUrl && !garment.buyUrl.includes('example.com')
        ? garment.buyUrl
        : `https://www.ssense.com/en-us/men?q=${query}`;
    Linking.openURL(url).catch(() => {});
  };

  return (
    <View style={styles.garmentRow}>
      <View style={[styles.swatchBox, { backgroundColor: garment.swatch || COLORS.surfaceAlt }]} />
      <View style={{ flex: 1 }}>
        <View style={styles.garmentTopLine}>
          <Text style={TYPE.micro}>{`${garment.slot} · ${garment.brand}`}</Text>
          <Text style={TYPE.mono}>{`$${garment.price}`}</Text>
        </View>
        <Text style={[TYPE.body, { marginTop: 2 }]}>{garment.name}</Text>
        <Text style={[TYPE.bodyMuted, { fontSize: 12, marginTop: 2 }]} numberOfLines={2}>
          {`${garment.color} · ${garment.fabric}`}
        </Text>

        <View style={styles.garmentBottomLine}>
          {availableSizes && availableSizes.length > 0 && onSelectSize && !garment.isAccessory ? (
            <View style={styles.sizeStrip}>
              {availableSizes.map((sz) => {
                const active = sz === selectedSize;
                return (
                  <Pressable
                    key={sz}
                    onPress={() => onSelectSize(sz)}
                    style={[styles.sizeCell, active && styles.sizeCellActive]}
                  >
                    <Text style={[styles.sizeCellText, active && styles.sizeCellTextActive]}>
                      {sz}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <Text style={TYPE.micro}>{selectedSize ? `SIZE ${selectedSize}` : 'ONE SIZE'}</Text>
          )}

          <Pressable onPress={openShop} style={styles.shopLinkBtn}>
            <Text style={styles.shopLinkText}>SHOP ↗</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function ErrorBanner({ message, onDismiss }: { message: string | null; onDismiss: () => void }) {
  if (!message) return null;
  return (
    <View style={styles.errorBanner}>
      <Text style={[TYPE.bodyMuted, { color: COLORS.danger, flex: 1, fontSize: 12 }]}>{message}</Text>
      <Pressable onPress={onDismiss} hitSlop={8}>
        <Text style={[TYPE.micro, { color: COLORS.danger }]}>DISMISS</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  buttonBase: {
    minHeight: 46,
    paddingHorizontal: SPACE.md,
    borderRadius: RADIUS.none,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent'
  },
  buttonPrimary: {
    backgroundColor: COLORS.inverseBg,
    borderColor: COLORS.inverseBg
  },
  buttonSecondary: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.borderStrong
  },
  buttonGhost: {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    minHeight: 36,
    paddingHorizontal: SPACE.sm
  },
  buttonDanger: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.border,
    paddingHorizontal: SPACE.md
  },
  buttonPressed: {
    opacity: 0.72
  },
  buttonDisabled: {
    opacity: 0.4
  },
  buttonText: {
    ...TYPE.label,
    color: COLORS.ink
  },
  buttonTextPrimary: {
    color: COLORS.inverseInk
  },
  buttonTextDanger: {
    color: COLORS.danger
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACE.lg
  },
  emptyActions: {
    flexDirection: 'row',
    gap: SPACE.sm,
    marginTop: SPACE.md
  },
  photoCard: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  photoCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border
  },
  photoCanvas: {
    width: '100%',
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
    position: 'relative'
  },
  photoImage: {
    width: '100%',
    height: '100%'
  },
  photoPlaceholder: {
    flex: 1,
    padding: SPACE.lg,
    alignItems: 'center',
    justifyContent: 'center'
  },
  silhouetteOutline: {
    width: 44,
    height: 44,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center'
  },
  plusMark: {
    fontSize: 22,
    fontWeight: '300',
    color: COLORS.ink
  },
  photoBusyOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(255,255,255,0.72)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  photoFooter: {
    flexDirection: 'row',
    gap: SPACE.sm,
    padding: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border
  },
  garmentRow: {
    flexDirection: 'row',
    gap: SPACE.md,
    paddingVertical: SPACE.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border
  },
  swatchBox: {
    width: 36,
    height: 48,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  garmentTopLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm
  },
  garmentBottomLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: SPACE.sm,
    gap: SPACE.sm,
    flexWrap: 'wrap'
  },
  sizeStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4
  },
  sizeCell: {
    minWidth: 28,
    height: 26,
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bg
  },
  sizeCellActive: {
    borderColor: COLORS.ink,
    backgroundColor: COLORS.ink
  },
  sizeCellText: {
    fontSize: 10,
    letterSpacing: 0.8,
    fontWeight: '500',
    color: COLORS.ink
  },
  sizeCellTextActive: {
    color: COLORS.inverseInk
  },
  shopLinkBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: COLORS.ink
  },
  shopLinkText: {
    ...TYPE.micro,
    color: COLORS.ink
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.danger,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    marginBottom: SPACE.md
  }
});
