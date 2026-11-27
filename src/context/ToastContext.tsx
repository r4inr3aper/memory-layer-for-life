/**
 * Toast Context & Provider
 *
 * A short message in a dark capsule under the status bar, as iOS shows "Copied". It slides
 * down into place and leaves the way it came, about 20% faster than it arrived (the user
 * has read it). A new message replaces the one showing. Toasts are uninvited, so they
 * carry no haptic and take no touches, except an action such as Undo.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { makeStyles } from '@/context/ThemeContext';
import { Elevation, Motion, Typography, continuous } from '@/constants/theme';

export interface ToastAction {
  label: string;
  onPress: () => void;
}

interface ToastContextType {
  showToast: (message: string, duration?: number, action?: ToastAction) => void;
}

const ToastContext = createContext<ToastContextType>({
  showToast: () => {},
});

// Standalone global trigger support
let globalToastHandler: ToastContextType['showToast'] | null = null;

export const showToast: ToastContextType['showToast'] = (message, duration, action) => {
  if (globalToastHandler) {
    globalToastHandler(message, duration, action);
  }
};

// Layout-animation builders live at module scope: built once, not on every render.
const TOAST_ENTER = FadeInUp.duration(Motion.duration.toastIn).easing(Motion.easeOut);
const TOAST_EXIT = FadeOutUp.duration(Motion.duration.toastOut).easing(Motion.easeOut);

interface Toast {
  id: number;
  message: string;
  action?: ToastAction;
}

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const styles = useStyles();
  const [toast, setToast] = useState<Toast | null>(null);
  const nextId = useRef(0);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();

  const triggerToast = useCallback((message: string, duration = 2000, action?: ToastAction) => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }
    nextId.current += 1;
    setToast({ id: nextId.current, message, action });
    timeoutRef.current = setTimeout(() => setToast(null), duration);
  }, []);

  // Connect global handler
  useEffect(() => {
    globalToastHandler = triggerToast;
    return () => {
      globalToastHandler = null;
    };
  }, [triggerToast]);

  useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    []
  );

  // Stable, so showing a toast does not re-render everything that reads this context.
  const contextValue = useMemo(() => ({ showToast: triggerToast }), [triggerToast]);

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <View pointerEvents="box-none" style={[styles.toastWrapper, { top: insets.top + 8 }]}>
        {toast ? (
          <Animated.View
            key={toast.id}
            entering={TOAST_ENTER}
            exiting={TOAST_EXIT}
            pointerEvents={toast.action ? 'auto' : 'none'}
            style={[styles.toastContainer, toast.action && styles.toastWithAction, continuous]}
            accessibilityLiveRegion="polite"
            accessibilityRole="alert">
            <Text style={styles.toastText} numberOfLines={3}>
              {toast.message}
            </Text>
            {toast.action ? (
              <Pressable
                hitSlop={14}
                accessibilityRole="button"
                onPress={() => {
                  toast.action?.onPress();
                  if (timeoutRef.current) clearTimeout(timeoutRef.current);
                  setToast(null);
                }}>
                <Text style={styles.toastAction}>{toast.action.label}</Text>
              </Pressable>
            ) : null}
          </Animated.View>
        ) : null}
      </View>
    </ToastContext.Provider>
  );
};

export const useToast = () => useContext(ToastContext);

const useStyles = makeStyles((Colors) => StyleSheet.create({
  toastWrapper: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 99999,
    elevation: 99999,
  },
  toastContainer: {
    maxWidth: 420,
    backgroundColor: Colors.hud,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 22,
    ...Elevation.floating,
  },
  toastWithAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  toastAction: {
    ...Typography.subheadline,
    fontWeight: '700',
    color: Colors.systemYellow,
  },
  toastText: {
    ...Typography.subheadline,
    fontWeight: '600',
    color: Colors.white,
    textAlign: 'center',
  },
}));
