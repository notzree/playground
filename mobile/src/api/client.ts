import { Platform } from 'react-native';
import type {
  BootstrapPayload,
  DigitalTwin,
  FitRender,
  GarmentSlot,
  OwnedAnchor,
  PackSocial,
  UserProfile,
  WeeklyPack
} from '../domain/types';

function resolveBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (Platform.OS === 'android') return 'http://10.0.2.2:3000';
  return 'http://localhost:3000';
}

export const API_BASE_URL = resolveBaseUrl();

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers || {})
    }
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = typeof payload?.error === 'string' ? payload.error : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return payload as T;
}

export const api = {
  bootstrap(): Promise<BootstrapPayload> {
    return requestJson<BootstrapPayload>('/api/bootstrap');
  },

  updateProfile(patch: Partial<UserProfile> & { recalculateMeasurements?: boolean }): Promise<{
    profile: UserProfile;
    packs: WeeklyPack[];
  }> {
    return requestJson('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(patch)
    });
  },

  buildCanonicalTwin(): Promise<{
    digitalTwin: DigitalTwin;
    profile?: UserProfile;
    packs?: WeeklyPack[];
    durationMs: number;
  }> {
    return requestJson('/api/twin/canonical', {
      method: 'POST',
      body: JSON.stringify({})
    });
  },

  clearDigitalTwin(): Promise<{ ok: boolean; digitalTwin: DigitalTwin }> {
    return requestJson('/api/twin', { method: 'DELETE' });
  },

  generateTryOn(params: {
    packId: string;
    configuredItems?: Partial<Record<GarmentSlot, string>>;
    sizes?: Partial<Record<GarmentSlot, string>>;
    sceneId?: string;
    poseStyle?: 'editorial' | 'fitcheck';
  }): Promise<{
    render: FitRender;
    fallbackReason: string | null;
  }> {
    return requestJson('/api/tryon/generate', {
      method: 'POST',
      body: JSON.stringify(params)
    });
  },

  deleteRender(renderId: string): Promise<{ ok: boolean; renders: FitRender[] }> {
    return requestJson(`/api/renders/${encodeURIComponent(renderId)}`, {
      method: 'DELETE'
    });
  },

  addOwnedAnchorFromPhoto(photoDataUrl: string): Promise<{
    anchor: OwnedAnchor;
    ownedAnchors: OwnedAnchor[];
  }> {
    return requestJson('/api/anchors/infer-from-photo', {
      method: 'POST',
      body: JSON.stringify({ photoDataUrl })
    });
  },

  addOwnedAnchorManual(payload: {
    label: string;
    slot: 'outerwear' | 'top' | 'bottom';
    photoDataUrl: string;
    fitNote?: string;
  }): Promise<{
    anchor: OwnedAnchor;
    ownedAnchors: OwnedAnchor[];
  }> {
    return requestJson('/api/anchors', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  deleteOwnedAnchor(anchorId: string): Promise<{ ok: boolean; ownedAnchors: OwnedAnchor[] }> {
    return requestJson(`/api/anchors/${encodeURIComponent(anchorId)}`, {
      method: 'DELETE'
    });
  },

  votePack(packId: string, action: 'save' | 'cop' | 'drop'): Promise<{ social: PackSocial }> {
    return requestJson(`/api/packs/${encodeURIComponent(packId)}/vote`, {
      method: 'POST',
      body: JSON.stringify({ action })
    });
  }
};
