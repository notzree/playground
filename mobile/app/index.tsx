import React from 'react';
import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { API_BASE_URL } from '../src/api/client';
import { HairlineButton } from '../src/components/EditorialUI';
import { deriveInitialRoute } from '../src/domain/onboarding';
import { useAppState } from '../src/state/AppStateContext';
import { COLORS, SPACE, TYPE } from '../src/theme/tokens';

export default function IndexGate() {
  const { data, loading, error, refresh } = useAppState();

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={TYPE.label}>PLAYGROUND</Text>
        <ActivityIndicator size="small" color={COLORS.ink} style={{ marginTop: SPACE.md }} />
      </SafeAreaView>
    );
  }

  if (!data) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={TYPE.micro}>CONNECTION REQUIRED</Text>
        <Text style={[TYPE.title, { textAlign: 'center', marginTop: SPACE.xs }]}>
          Start the Playground backend
        </Text>
        <Text style={[TYPE.bodyMuted, { textAlign: 'center', marginTop: SPACE.sm, maxWidth: 300 }]}>
          {error || `Could not reach ${API_BASE_URL}. Run "node server.mjs" on your host or set EXPO_PUBLIC_API_URL.`}
        </Text>
        <View style={{ marginTop: SPACE.lg, width: 220 }}>
          <HairlineButton label="RETRY CONNECTION" onPress={refresh} />
        </View>
      </SafeAreaView>
    );
  }

  return <Redirect href={deriveInitialRoute(data.profile)} />;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACE.lg
  }
});
