/**
 * Custom Agent Photo
 *
 * Lets the user pick a photo from the phone's file manager for the assistant's avatar.
 * The backend stores only an icon key (no image field), so the photo lives on this device:
 * the picked file is copied into the app's document folder (the picker's cache copy can be
 * purged) and its address is remembered per signed-in user.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import { File as FsFile, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

/** Large enough for any phone photo, small enough to keep the header snappy. */
export const MAX_AVATAR_BYTES = 10 * 1024 * 1024;

const STORAGE_PREFIX = 'zoop.agentPhoto.';

/**
 * Opens the file manager for one image and resolves with the address of a copy kept by the
 * app, or null when the user cancels. Rejects with a message that can be shown.
 */
export async function pickAvatarImage(): Promise<string | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'image/*',
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (result.canceled || result.assets.length === 0) {
    return null;
  }
  const asset = result.assets[0];
  if (asset.mimeType && !asset.mimeType.startsWith('image/')) {
    throw new Error(`${asset.name} is not an image.`);
  }
  if (asset.size !== undefined && asset.size > MAX_AVATAR_BYTES) {
    throw new Error(`${asset.name} is larger than 10 MB.`);
  }
  if (Platform.OS === 'web') {
    return asset.uri;
  }
  const extension = asset.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const kept = new FsFile(Paths.document, `agent-photo-${Date.now()}.${extension}`);
  new FsFile(asset.uri).copy(kept);
  return kept.uri;
}

export async function loadAvatarPhoto(userId: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(STORAGE_PREFIX + userId);
  } catch {
    return null;
  }
}

/** Remembers the photo for this user (or forgets it with null) and deletes the old file. */
export async function saveAvatarPhoto(
  userId: string,
  uri: string | null,
  previousUri: string | null
): Promise<void> {
  if (uri) {
    await AsyncStorage.setItem(STORAGE_PREFIX + userId, uri);
  } else {
    await AsyncStorage.removeItem(STORAGE_PREFIX + userId);
  }
  if (previousUri && previousUri !== uri && Platform.OS !== 'web') {
    try {
      new FsFile(previousUri).delete();
    } catch {
      // Already gone; nothing to clean up.
    }
  }
}
