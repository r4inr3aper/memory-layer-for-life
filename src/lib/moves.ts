/**
 * What playing a Move does.
 */

import { router } from 'expo-router';

import { showToast } from '@/context/ToastContext';
import type { Move } from '@/lib/api/types';
import { openChatWithPrefill, openChatWithSkill } from '@/lib/navigation';

const ENJOY_LINES = ['Enjoy it.', 'Have fun with that.', 'Tell me how it goes.'];

/** Some moves need nothing from the app: they are simply something to go and do. */
export function playMove(move: Move) {
  if (move.seconds !== null) {
    router.push({
      pathname: '/pause',
      params: { seconds: String(move.seconds), title: move.title, detail: move.detail },
    });
  } else if (move.skill !== null) {
    openChatWithSkill(move.skill);
  } else if (move.prompt !== null) {
    openChatWithPrefill(move.prompt);
  } else {
    showToast(ENJOY_LINES[move.title.length % ENJOY_LINES.length]);
  }
}
