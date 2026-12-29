import * as ImagePicker from 'expo-image-picker';
import { Alert, Platform } from 'react-native';

export type PickSource = 'library' | 'camera';

function assetToDataUrl(asset: ImagePicker.ImagePickerAsset): string | null {
  if (asset.base64) {
    const mime = asset.mimeType || 'image/jpeg';
    return `data:${mime};base64,${asset.base64}`;
  }
  if (asset.uri?.startsWith('data:image/')) {
    return asset.uri;
  }
  return null;
}

export async function pickImageAsDataUrl(source: PickSource): Promise<string | null> {
  if (source === 'camera' && Platform.OS !== 'web') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Camera permission needed',
        'Enable camera access in Settings to take a reference photo, or choose one from your library.'
      );
      return null;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [2, 3],
      quality: 0.82,
      base64: true
    });
    if (result.canceled || !result.assets?.[0]) return null;
    return assetToDataUrl(result.assets[0]);
  }

  if (Platform.OS !== 'web') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Photo library permission needed',
        'Enable photo access in Settings to select reference photos.'
      );
      return null;
    }
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: Platform.OS !== 'web',
    aspect: [2, 3],
    quality: 0.82,
    base64: true
  });

  if (result.canceled || !result.assets?.[0]) return null;
  return assetToDataUrl(result.assets[0]);
}

export function promptAndPickPhoto(onPicked: (dataUrl: string) => void): void {
  if (Platform.OS === 'web') {
    pickImageAsDataUrl('library').then((url) => {
      if (url) onPicked(url);
    });
    return;
  }

  Alert.alert('Add Reference Photo', 'Choose a clear photo in natural lighting.', [
    {
      text: 'Take Photo',
      onPress: () => {
        pickImageAsDataUrl('camera').then((url) => {
          if (url) onPicked(url);
        });
      }
    },
    {
      text: 'Choose from Library',
      onPress: () => {
        pickImageAsDataUrl('library').then((url) => {
          if (url) onPicked(url);
        });
      }
    },
    { text: 'Cancel', style: 'cancel' }
  ]);
}
