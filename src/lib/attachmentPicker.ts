/**
 * Chat Attachment Picker
 *
 * Lets the user pick images and PDFs, checks them against the backend's limits, and reads
 * the accepted ones as base64 for `SendMessageBody.attachments`.
 */

import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { File as FsFile } from 'expo-file-system';
import { Platform } from 'react-native';
import type { AttachmentInput } from '@/lib/api/types';
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS, selectAttachments } from '@/lib/attachments';

/** A file attached to the message being written, ready to send. */
export interface PendingAttachment extends AttachmentInput {
  /** Local key for the chip; never sent. */
  id: string;
  size: number;
}

export interface PickAttachmentsResult {
  attachments: PendingAttachment[];
  /** User-facing reasons for files that were left out. */
  errors: string[];
}

let nextAttachmentId = 0;

/**
 * A file another app shared with Zoop, as an attachment. Rejects with a message for the user
 * when it is a kind of file the chat cannot take.
 */
export async function attachmentFromUri(
  uri: string,
  name?: string,
  mimeType?: string
): Promise<PendingAttachment> {
  const file = { uri, name: name || 'Shared file', mimeType: mimeType ?? null };
  const { accepted, rejected } = selectAttachments([file], 0);
  if (!accepted[0]) {
    throw new Error(rejected[0] ?? "That file can't be attached.");
  }
  const data = await readNativeBase64(uri);
  const size = base64ByteLength(data);
  if (size > MAX_ATTACHMENT_BYTES) {
    throw new Error(`${file.name} is larger than 5 MB.`);
  }
  nextAttachmentId += 1;
  return {
    id: `attachment-${nextAttachmentId}`,
    name: file.name,
    media_type: accepted[0].mediaType,
    data,
    size,
  };
}

export type AttachmentSource = 'photos' | 'camera' | 'files';

const PHOTO_QUALITY = 0.8;

/** Opens the chosen picker. Resolves with nothing picked when the user cancels. */
export function pickAttachments(
  alreadyAttached: number,
  source: AttachmentSource = 'files'
): Promise<PickAttachmentsResult> {
  return source === 'files' ? pickFiles(alreadyAttached) : pickPhotos(alreadyAttached, source);
}

async function pickPhotos(
  alreadyAttached: number,
  source: 'photos' | 'camera'
): Promise<PickAttachmentsResult> {
  if (source === 'camera') {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync();
    if (!granted) {
      return { attachments: [], errors: ['Zoop needs the camera. Turn it on in Settings.'] };
    }
  }
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: PHOTO_QUALITY,
    base64: true,
  };
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync({
          ...options,
          allowsMultipleSelection: true,
          selectionLimit: Math.max(1, MAX_ATTACHMENTS - alreadyAttached),
        });
  if (result.canceled) return { attachments: [], errors: [] };

  const assets = result.assets.map((asset, index) => ({
    asset,
    file: {
      name: asset.fileName ?? `Photo ${index + 1}.jpg`,
      size: asset.fileSize ?? (asset.base64 ? base64ByteLength(asset.base64) : undefined),
      mimeType: asset.mimeType ?? 'image/jpeg',
    },
  }));
  const { accepted, rejected } = selectAttachments(
    assets.map((item) => item.file),
    alreadyAttached
  );
  const errors = [...rejected];
  const attachments: PendingAttachment[] = [];
  for (const { file, mediaType } of accepted) {
    const data = assets.find((item) => item.file === file)?.asset.base64;
    if (!data) {
      errors.push(`${file.name} could not be read.`);
      continue;
    }
    nextAttachmentId += 1;
    attachments.push({
      id: `attachment-${nextAttachmentId}`,
      name: file.name,
      media_type: mediaType,
      data,
      size: file.size ?? base64ByteLength(data),
    });
  }
  return { attachments, errors };
}

async function pickFiles(alreadyAttached: number): Promise<PickAttachmentsResult> {
  const result = await DocumentPicker.getDocumentAsync({
    // `image/*` rather than the exact types, so a HEIC photo gets a clear message
    // instead of being silently unselectable.
    type: ['image/*', 'application/pdf'],
    multiple: true,
    copyToCacheDirectory: true,
    base64: false,
  });
  if (result.canceled) {
    return { attachments: [], errors: [] };
  }

  const files = result.assets.map((asset) => ({ ...asset, size: asset.size ?? fileSize(asset) }));
  const { accepted, rejected } = selectAttachments(files, alreadyAttached);
  const errors = [...rejected];
  const attachments: PendingAttachment[] = [];

  for (const { file, mediaType } of accepted) {
    try {
      const data = await readBase64(file);
      const size = file.size ?? base64ByteLength(data);
      if (size > MAX_ATTACHMENT_BYTES) {
        errors.push(`${file.name} is larger than 5 MB.`);
        continue;
      }
      nextAttachmentId += 1;
      attachments.push({
        id: `attachment-${nextAttachmentId}`,
        name: file.name,
        media_type: mediaType,
        data,
        size,
      });
    } catch (error) {
      console.warn('[attachments] Could not read a picked file:', error);
      errors.push(`${file.name} could not be read.`);
    }
  }

  return { attachments, errors };
}

function fileSize(asset: DocumentPicker.DocumentPickerAsset): number | undefined {
  if (Platform.OS === 'web') {
    return asset.file?.size;
  }
  try {
    return new FsFile(asset.uri).size;
  } catch {
    return undefined;
  }
}

/** The file's bytes as base64, without a `data:` prefix. */
export async function readBase64(asset: DocumentPicker.DocumentPickerAsset): Promise<string> {
  if (Platform.OS === 'web') {
    if (!asset.file) {
      throw new Error('The browser did not provide the file');
    }
    const dataUrl = await readAsDataUrl(asset.file);
    return dataUrl.slice(dataUrl.indexOf(',') + 1);
  }
  return readNativeBase64(asset.uri);
}

/**
 * Reads a picked file as base64 on a phone. `File.base64()` is one native call that can be
 * rejected for a file the picker handed over (an unusual path, or a native module older than
 * the package), so each fallback reads the same bytes another way before giving up.
 */
async function readNativeBase64(uri: string): Promise<string> {
  const failures: unknown[] = [];
  try {
    return await new FsFile(uri).base64();
  } catch (error) {
    failures.push(error);
  }
  try {
    return bytesToBase64(await new FsFile(uri).bytes());
  } catch (error) {
    failures.push(error);
  }
  try {
    const response = await fetch(uri);
    return bytesToBase64(new Uint8Array(await response.arrayBuffer()));
  } catch (error) {
    failures.push(error);
  }
  console.warn('[files] Could not read the picked file:', failures);
  throw new Error('Could not read that file. Pick it again, or choose a different file.');
}

const BASE64_CHUNK = 0x8000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + BASE64_CHUNK));
  }
  return btoa(binary);
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}

function base64ByteLength(data: string): number {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return Math.floor((data.length * 3) / 4) - padding;
}
