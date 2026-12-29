import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
import { api } from '../api/client';
import type {
  BootstrapPayload,
  FitRender,
  GarmentSlot,
  UserProfile
} from '../domain/types';

interface AppContextValue {
  data: BootstrapPayload | null;
  loading: boolean;
  error: string | null;
  busyAction: string | null;
  refresh: () => Promise<void>;
  updateProfile: (patch: Partial<UserProfile> & { recalculateMeasurements?: boolean }) => Promise<void>;
  setReferencePhoto: (slot: 'face' | 'body', dataUrl: string | null) => Promise<void>;
  buildStudioTwin: () => Promise<void>;
  clearStudioTwin: () => Promise<void>;
  generateFit: (params: {
    packId: string;
    sizes?: Partial<Record<GarmentSlot, string>>;
    sceneId?: string;
    poseStyle?: 'editorial' | 'fitcheck';
  }) => Promise<FitRender | null>;
  deleteFitRender: (renderId: string) => Promise<void>;
  addClosetAnchorPhoto: (photoDataUrl: string) => Promise<void>;
  deleteClosetAnchor: (anchorId: string) => Promise<void>;
  toggleSavePack: (packId: string) => Promise<void>;
  completeOnboarding: () => Promise<void>;
  clearError: () => void;
}

const AppStateContext = createContext<AppContextValue | null>(null);

function triggerLightHaptic() {
  if (Platform.OS === 'web') return;
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

function triggerSuccessHaptic() {
  if (Platform.OS === 'web') return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const payload = await api.bootstrap();
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to Playground server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const updateProfile = useCallback(
    async (patch: Partial<UserProfile> & { recalculateMeasurements?: boolean }) => {
      setError(null);
      setBusyAction('profile');
      try {
        const res = await api.updateProfile(patch);
        setData((prev) => (prev ? { ...prev, profile: res.profile, packs: res.packs } : prev));
        triggerLightHaptic();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to update profile.');
        throw err;
      } finally {
        setBusyAction(null);
      }
    },
    []
  );

  const setReferencePhoto = useCallback(
    async (slot: 'face' | 'body', dataUrl: string | null) => {
      const patch =
        slot === 'face'
          ? { facePhotoDataUrl: dataUrl }
          : { bodyPhotoDataUrl: dataUrl, photoDataUrl: dataUrl };
      await updateProfile(patch);
    },
    [updateProfile]
  );

  const buildStudioTwin = useCallback(async () => {
    setError(null);
    setBusyAction('twin');
    try {
      const res = await api.buildCanonicalTwin();
      setData((prev) =>
        prev
          ? {
              ...prev,
              digitalTwin: res.digitalTwin,
              profile: res.profile || prev.profile,
              packs: res.packs || prev.packs
            }
          : prev
      );
      triggerSuccessHaptic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to build Studio Twin.');
      throw err;
    } finally {
      setBusyAction(null);
    }
  }, []);

  const clearStudioTwin = useCallback(async () => {
    setError(null);
    setBusyAction('twin');
    try {
      const res = await api.clearDigitalTwin();
      setData((prev) => (prev ? { ...prev, digitalTwin: res.digitalTwin } : prev));
      triggerLightHaptic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset Studio Twin.');
    } finally {
      setBusyAction(null);
    }
  }, []);

  const generateFit = useCallback(
    async (params: {
      packId: string;
      sizes?: Partial<Record<GarmentSlot, string>>;
      sceneId?: string;
      poseStyle?: 'editorial' | 'fitcheck';
    }): Promise<FitRender | null> => {
      setError(null);
      setBusyAction(`tryon:${params.packId}`);
      try {
        const res = await api.generateTryOn(params);
        setData((prev) =>
          prev
            ? {
                ...prev,
                renders: [res.render, ...prev.renders.filter((r) => r.id !== res.render.id)]
              }
            : prev
        );
        triggerSuccessHaptic();
        return res.render;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Try-on generation failed.');
        return null;
      } finally {
        setBusyAction(null);
      }
    },
    []
  );

  const deleteFitRender = useCallback(async (renderId: string) => {
    setError(null);
    setBusyAction(`deleteRender:${renderId}`);
    try {
      const res = await api.deleteRender(renderId);
      setData((prev) => (prev ? { ...prev, renders: res.renders } : prev));
      triggerLightHaptic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete fit.');
    } finally {
      setBusyAction(null);
    }
  }, []);

  const addClosetAnchorPhoto = useCallback(async (photoDataUrl: string) => {
    setError(null);
    setBusyAction('anchor');
    try {
      const res = await api.addOwnedAnchorFromPhoto(photoDataUrl);
      setData((prev) => (prev ? { ...prev, ownedAnchors: res.ownedAnchors } : prev));
      triggerSuccessHaptic();
    } catch {
      try {
        const fallback = await api.addOwnedAnchorManual({
          label: 'Owned Reference Fit',
          slot: 'top',
          photoDataUrl
        });
        setData((prev) => (prev ? { ...prev, ownedAnchors: fallback.ownedAnchors } : prev));
        triggerSuccessHaptic();
      } catch (innerErr) {
        setError(innerErr instanceof Error ? innerErr.message : 'Failed to save photo.');
      }
    } finally {
      setBusyAction(null);
    }
  }, []);

  const deleteClosetAnchor = useCallback(async (anchorId: string) => {
    setError(null);
    setBusyAction(`deleteAnchor:${anchorId}`);
    try {
      const res = await api.deleteOwnedAnchor(anchorId);
      setData((prev) => (prev ? { ...prev, ownedAnchors: res.ownedAnchors } : prev));
      triggerLightHaptic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete photo.');
    } finally {
      setBusyAction(null);
    }
  }, []);

  const toggleSavePack = useCallback(async (packId: string) => {
    try {
      const res = await api.votePack(packId, 'save');
      setData((prev) =>
        prev
          ? {
              ...prev,
              packs: prev.packs.map((p) => (p.id === packId ? { ...p, social: res.social } : p))
            }
          : prev
      );
      triggerLightHaptic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save fit.');
    }
  }, []);

  const completeOnboarding = useCallback(async () => {
    await updateProfile({ onboardingCompleted: true });
  }, [updateProfile]);

  return (
    <AppStateContext.Provider
      value={{
        data,
        loading,
        error,
        busyAction,
        refresh,
        updateProfile,
        setReferencePhoto,
        buildStudioTwin,
        clearStudioTwin,
        generateFit,
        deleteFitRender,
        addClosetAnchorPhoto,
        deleteClosetAnchor,
        toggleSavePack,
        completeOnboarding,
        clearError: () => setError(null)
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState(): AppContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used inside AppStateProvider.');
  }
  return ctx;
}
