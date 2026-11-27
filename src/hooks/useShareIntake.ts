/**
 * useShareIntake: Zoop in the system share sheet. Text or a link shared from any app opens the
 * chat with it waiting in the box; a screenshot arrives attached. Nothing is sent until the
 * user sends it: what someone shares is theirs to word.
 *
 * The native module is optional, so this does nothing on the web or in Expo Go.
 */

import { useShareIntent } from 'expo-share-intent';
import { useEffect } from 'react';
import { router } from 'expo-router';
import { openChatWithPrefill } from '@/lib/navigation';

export function useShareIntake(signedIn: boolean) {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent();

  useEffect(() => {
    if (!hasShareIntent || !signedIn) return;
    const [file] = shareIntent.files ?? [];
    if (file) {
      router.navigate({
        pathname: '/(tabs)/chat',
        params: {
          shared_file: file.path,
          shared_name: file.fileName,
          shared_type: file.mimeType,
        },
      });
    } else {
      openChatWithPrefill(shareIntent.webUrl ?? shareIntent.text ?? '');
    }
    resetShareIntent();
  }, [hasShareIntent, shareIntent, signedIn, resetShareIntent]);
}
