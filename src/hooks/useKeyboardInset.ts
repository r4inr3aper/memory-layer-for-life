/**
 * How far the keyboard reaches up from the bottom of the screen. Apps are drawn edge to edge,
 * so Android no longer resizes the window for it, and a list has to leave room itself.
 */

import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (event) => setInset(event.endCoordinates.height)
    );
    const hide = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setInset(0)
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return inset;
}
