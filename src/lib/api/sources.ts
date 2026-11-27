/**
 * Memory Sources API: photos and PDFs, and connected apps (Google
 * Calendar) whose items become memories.
 */

import { apiRequest } from '@/lib/api/client';
import type { ChatImportView, FileMemoryResult, SourceApp } from '@/lib/api/types';

/** Reads a photo or PDF (one of today's prompts); memories follow in the background. */
export function memoryFromFile(
  fileName: string,
  mediaType: string,
  dataBase64: string
): Promise<FileMemoryResult> {
  return apiRequest<FileMemoryResult>('/me/memories/from-file', {
    method: 'POST',
    body: { file_name: fileName, media_type: mediaType, data_base64: dataBase64 },
  });
}

export function listSources(signal?: AbortSignal): Promise<SourceApp[]> {
  return apiRequest<SourceApp[]>('/me/sources', { signal });
}

/** Turning a source on syncs it at once; a failure comes back as an `ApiError`. */
export function setSourceEnabled(app: string, enabled: boolean): Promise<SourceApp> {
  return apiRequest<SourceApp>(`/me/sources/${encodeURIComponent(app)}`, {
    method: 'PATCH',
    body: { enabled },
  });
}

export function syncSource(app: string): Promise<SourceApp> {
  return apiRequest<SourceApp>(`/me/sources/${encodeURIComponent(app)}/sync`, {
    method: 'POST',
  });
}

/** Reads the export and says what is in it. Nothing is processed until it is started. */
export function previewWhatsAppImport(fileName: string, dataBase64: string): Promise<ChatImportView> {
  return apiRequest<ChatImportView>('/me/imports/whatsapp', {
    method: 'POST',
    body: { file_name: fileName, data_base64: dataBase64 },
    timeoutMs: 60_000,
  });
}

export function startImport(id: string, me: string, maxConversations: number): Promise<ChatImportView> {
  return apiRequest<ChatImportView>(`/me/imports/${encodeURIComponent(id)}/start`, {
    method: 'POST',
    body: { me, max_conversations: maxConversations },
    timeoutMs: 120_000,
  });
}

export function listImports(signal?: AbortSignal): Promise<ChatImportView[]> {
  return apiRequest<ChatImportView[]>('/me/imports', { signal });
}
