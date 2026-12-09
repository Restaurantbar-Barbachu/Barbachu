import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';

export function isNativeCapacitorApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeAndroidApp(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

let initialized = false;

export async function initNativeAndroidBridge(): Promise<void> {
  if (initialized || !isNativeCapacitorApp()) return;
  initialized = true;

  try {
    await StatusBar.setStyle({ style: Style.Dark });
    if (isNativeAndroidApp()) {
      await StatusBar.setBackgroundColor({ color: '#0a0a0b' });
    }
  } catch {
    // Ignore StatusBar failures on unsupported shells
  }

  try {
    await SplashScreen.hide({ fadeOutDuration: 220 });
  } catch {
    // Ignore SplashScreen failures
  }

  try {
    await CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (typeof document !== 'undefined') {
        const openDialog = document.querySelector('[role="dialog"][aria-modal="true"]');
        if (openDialog) {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return;
        }
      }
      if (canGoBack && typeof window !== 'undefined' && window.history.length > 1) {
        window.history.back();
        return;
      }
      void CapacitorApp.minimizeApp().catch(() => undefined);
    });
  } catch {
    // Ignore backButton listener failures
  }
}
