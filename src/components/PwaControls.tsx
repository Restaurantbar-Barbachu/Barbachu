import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CloudUpload, Download, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePwaStatus';
import { useDialogA11y } from '../hooks/useDialogA11y';
import {
  getQueuedOrderOpsCount,
  OFFLINE_QUEUE_EVENT,
  subscribeQueueUpdates,
} from '../lib/offlineOrderQueue';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const [queuedCount, setQueuedCount] = useState<number>(0);

  useEffect(() => {
    let active = true;
    void getQueuedOrderOpsCount().then((c) => {
      if (active) setQueuedCount(c);
    });
    const unsub = subscribeQueueUpdates((ops) => {
      if (active) setQueuedCount(ops.length);
    });
    const onQueueEvent = () => {
      void getQueuedOrderOpsCount().then((c) => {
        if (active) setQueuedCount(c);
      });
    };
    if (typeof window !== 'undefined') {
      window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueEvent);
    }
    return () => {
      active = false;
      unsub();
      if (typeof window !== 'undefined') {
        window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueEvent);
      }
    };
  }, []);

  if (isOnline && queuedCount === 0) return null;

  if (isOnline && queuedCount > 0) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="w-full bg-[#173c34]/95 border-b border-[#c8a84b]/50 px-3 py-1.5 flex items-center justify-center gap-2 text-xs font-semibold text-[#e8d090] text-center"
      >
        <CloudUpload className="w-3.5 h-3.5 text-[#c8a84b] animate-pulse shrink-0" />
        <span>
          Reconectado · Sincronizando {queuedCount} comanda{queuedCount === 1 ? '' : 's'} en cola...
        </span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full bg-[#1a160c] border-b border-[#e5a43b]/45 px-3 py-1.5 flex items-center justify-center gap-2 text-xs font-semibold text-[#eed889] text-center"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#e5a43b] shrink-0" />
      <span>
        {queuedCount > 0
          ? `Modo Offline activo · ${queuedCount} comanda${queuedCount === 1 ? '' : 's'} en cola local (IndexedDB)`
          : 'Modo Offline activo · Caché local disponible'}
      </span>
    </div>
  );
};

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useDialogA11y(showIOSGuide, () => setShowIOSGuide(false));

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Instalar App"
        className={
          compact
            ? 'min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.13] text-[#e8d090] border border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-95 whitespace-nowrap shrink-0'
            : 'w-full min-h-[44px] py-2 px-3 rounded-2xl border border-[#c8a84b]/35 bg-[#1a1b1f] text-[#e8d090] text-xs font-bold hover:bg-[#c8a84b]/15 transition-colors flex items-center justify-center gap-2 whitespace-nowrap'
        }
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        {compact ? (
          <>
            <span className="sm:hidden">Instalar</span>
            <span className="hidden sm:inline">Instalar App</span>
          </>
        ) : (
          <span>Instalar App</span>
        )}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Instalar en iOS"
          className={
            compact
              ? 'min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.13] text-[#e8d090] border border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-95 whitespace-nowrap shrink-0'
              : 'w-full min-h-[44px] py-2 px-3 rounded-2xl border border-white/15 bg-white/[0.04] text-[#e8d090] text-xs font-semibold hover:bg-white/[0.1] transition-colors flex items-center justify-center gap-2 whitespace-nowrap'
          }
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          {compact ? (
            <>
              <span className="sm:hidden">Instalar</span>
              <span className="hidden sm:inline">Instalar en iOS</span>
            </>
          ) : (
            <span>Instalar en iOS</span>
          )}
        </button>

        {showIOSGuide &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="ios-install-title"
              className="fixed inset-0 z-[100] flex items-center justify-center ios-scrim p-4 overflow-y-auto"
              onClick={() => setShowIOSGuide(false)}
            >
              <div
                className="w-full max-w-sm ios-glass-modal p-6 space-y-4 text-left my-auto max-h-[90dvh] overflow-y-auto"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 id="ios-install-title" className="font-serif text-lg font-bold text-white">
                    Instalar Barbachu en iPhone / iPad
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    aria-label="Cerrar guía de instalación"
                    className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#f0e6d3] shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <ol className="space-y-2 text-xs text-[rgba(240,230,211,0.82)] leading-relaxed list-decimal list-inside">
                  <li>
                    Toca el botón <strong className="text-white">Compartir</strong> en la barra de Safari.
                  </li>
                  <li>
                    Desliza hacia abajo y selecciona <strong className="text-[#e8d090]">Agregar a inicio</strong>.
                  </li>
                  <li>
                    Confirma en <strong className="text-white">Agregar</strong> para usar Barbachu como app independiente.
                  </li>
                </ol>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-full min-h-[44px] rounded-2xl bg-[#c8a84b] hover:bg-[#e8d090] text-[#0a0a0b] text-xs font-bold transition-colors"
                >
                  Entendido
                </button>
              </div>
            </div>,
            document.body
          )}
      </>
    );
  }

  return null;
};
