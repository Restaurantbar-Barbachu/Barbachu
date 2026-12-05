import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { RESTAURANT_MENU_SECTIONS } from '../data/restaurantMenu';
import {
  DigitalMenuOrder,
  DigitalMenuServiceType,
  MenuItemData,
  OrderItem,
  SoftProduct,
} from '../types';
import { BarbachuLogo } from './BarbachuLogo';
import {
  fsSubmitDigitalMenuOrder,
  subscribePublicMenuProducts,
} from '../lib/firestoreSync';
import { notifyServiceWorkerMenuOrder } from '../lib/pushNotifications';
import { formatMoney } from '../storage';
import { PWAInstallButton } from './PwaControls';
import { SwipeToDeleteRow } from './SwipeToDeleteRow';
import { useDialogA11y } from '../hooks/useDialogA11y';
import {
  buildSyncedMenuSections,
  buildWhatsAppOrderUrl,
  extractLiveNuevosItems,
  inferMenuItemStation,
  MENU_BASE_CHIPS,
  MENU_ITEM_TO_PRODUCT_KEY,
  parseMenuPriceToCents,
} from '../utils/menuSync';

interface MenuViewProps {
  onSwitchToPos?: () => void;
}

interface MenuCartEntry {
  item: MenuItemData;
  qty: number;
  priceCents: number;
  station: 'cocina' | 'barra';
  productKey: string;
}

const NUEVOS_CACHE_KEY = 'barbachu_menu_nuevos_cache_v1';

function loadCachedNuevos(): MenuItemData[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(NUEVOS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const MenuView: React.FC<MenuViewProps> = ({ onSwitchToPos }) => {
  const [selectedItem, setSelectedItem] = useState<MenuItemData | null>(null);
  const [sheetQty, setSheetQty] = useState<number>(1);
  const [activeChip, setActiveChip] = useState<string>('espec');
  const [isBarStuck, setIsBarStuck] = useState<boolean>(false);
  const [liveProducts, setLiveProducts] = useState<SoftProduct[]>([]);
  const [cachedNuevos, setCachedNuevos] = useState<MenuItemData[]>(() => loadCachedNuevos());
  const [cartEntries, setCartEntries] = useState<MenuCartEntry[]>([]);
  const [isCartOpen, setIsCartOpen] = useState<boolean>(false);
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [orderService, setOrderService] = useState<DigitalMenuServiceType>('mesa');
  const [tableOrLocation, setTableOrLocation] = useState<string>('Mesa 1');
  const [orderNote, setOrderNote] = useState<string>('');
  const [submittingOrder, setSubmittingOrder] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedOrder, setSubmittedOrder] = useState<DigitalMenuOrder | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useDialogA11y(Boolean(selectedItem), () => setSelectedItem(null));
  useDialogA11y(isCartOpen, () => setIsCartOpen(false));

  useEffect(() => {
    if (selectedItem) setSheetQty(1);
  }, [selectedItem]);

  useEffect(() => {
    const unsub = subscribePublicMenuProducts((products) => {
      setLiveProducts(products);
      const nextNuevos = extractLiveNuevosItems(products);
      setCachedNuevos(nextNuevos);
      try {
        if (nextNuevos.length > 0) {
          window.localStorage.setItem(NUEVOS_CACHE_KEY, JSON.stringify(nextNuevos));
        } else {
          window.localStorage.removeItem(NUEVOS_CACHE_KEY);
        }
      } catch {
        // Ignore storage quota errors
      }
    });
    return unsub;
  }, []);

  const menuSections = useMemo(
    () => buildSyncedMenuSections(RESTAURANT_MENU_SECTIONS, liveProducts, cachedNuevos),
    [liveProducts, cachedNuevos]
  );

  const chips = useMemo(() => {
    const visible = MENU_BASE_CHIPS.filter((c) => menuSections.some((sec) => sec.id === c.id));
    return visible.length > 0 ? visible : MENU_BASE_CHIPS;
  }, [menuSections]);

  const getStickyHeaderOffset = () => {
    const headerHeight = headerRef.current?.getBoundingClientRect().height ?? 58;
    const navHeight = navRef.current?.getBoundingClientRect().height ?? 58;
    return Math.ceil(headerHeight + navHeight + 16);
  };

  // Update active section chip on scroll & detect sticky bar
  useEffect(() => {
    const handleScroll = () => {
      setIsBarStuck(window.scrollY > 180);

      const atBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 40;
      if (atBottom && chips.length > 0) {
        setActiveChip(chips[chips.length - 1].id);
        return;
      }

      const threshold = getStickyHeaderOffset() + 24;
      let currentId = chips[0]?.id || 'espec';
      for (const chip of chips) {
        const el = document.getElementById(chip.id);
        if (el) {
          const rect = el.getBoundingClientRect();
          if (rect.top <= threshold) {
            currentId = chip.id;
          }
        }
      }
      setActiveChip(currentId);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [chips]);

  const handleScrollToSection = (id: string) => {
    setActiveChip(id);
    const chipEl = document.getElementById(`chip-${id}`);
    const navEl = navRef.current;
    if (chipEl && navEl) {
      const targetLeft =
        chipEl.offsetLeft - navEl.clientWidth / 2 + chipEl.clientWidth / 2;
      navEl.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    }

    const el = document.getElementById(id);
    if (el) {
      const yOffset = -getStickyHeaderOffset();
      const y = el.getBoundingClientRect().top + window.scrollY + yOffset;
      window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    }
  };

  const getWhatsAppUrl = (item?: MenuItemData) => buildWhatsAppOrderUrl(item);

  const cartItemsCount = useMemo(
    () => cartEntries.reduce((sum, entry) => sum + entry.qty, 0),
    [cartEntries]
  );

  const cartTotalCents = useMemo(
    () => cartEntries.reduce((sum, entry) => sum + entry.priceCents * entry.qty, 0),
    [cartEntries]
  );

  const handleAddToCart = (item: MenuItemData, qty: number) => {
    const unitCents = parseMenuPriceToCents(item.price, item.priceCents);
    if (unitCents <= 0) return;
    const rawLiveKey = item.id.startsWith('live-') ? item.id.slice(5) : '';
    const productKey = MENU_ITEM_TO_PRODUCT_KEY[item.id] || rawLiveKey || item.id;
    const station = inferMenuItemStation(item);

    setSubmittedOrder(null);
    setSubmitError(null);
    setCartEntries((prev) => {
      const idx = prev.findIndex((e) => e.item.id === item.id);
      if (idx >= 0) {
        return prev.map((e, i) => (i === idx ? { ...e, qty: Math.min(20, e.qty + qty) } : e));
      }
      return [...prev, { item, qty: Math.max(1, qty), priceCents: unitCents, station, productKey }];
    });
    setSelectedItem(null);
    setIsCartOpen(true);
  };

  const handleUpdateCartEntryQty = (itemId: string, delta: number) => {
    setCartEntries((prev) =>
      prev
        .map((e) => (e.item.id === itemId ? { ...e, qty: e.qty + delta } : e))
        .filter((e) => e.qty > 0)
    );
  };

  const handleRemoveCartEntry = (itemId: string) => {
    setCartEntries((prev) => prev.filter((e) => e.item.id !== itemId));
  };

  const handleSubmitDigitalOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingOrder || cartEntries.length === 0) return;
    const cleanName = customerName.trim();
    if (!cleanName) {
      setSubmitError('Por favor escribe tu nombre para identificar el pedido.');
      return;
    }
    if (orderService === 'domicilio') {
      if (!customerPhone.trim()) {
        setSubmitError('Ingresa un teléfono de contacto para envío a domicilio.');
        return;
      }
      if (!tableOrLocation.trim()) {
        setSubmitError('Ingresa la dirección o referencia de entrega.');
        return;
      }
    }

    const orderItems: OrderItem[] = cartEntries.map((entry, idx) => ({
      key: entry.productKey,
      name: entry.item.name,
      priceCents: entry.priceCents,
      qty: entry.qty,
      note: '',
      lineId: `${entry.productKey}-${idx}`,
      station: entry.station,
      itemStatus: 'pending',
    }));

    const resolvedLocation =
      orderService === 'para_llevar'
        ? 'Mostrador'
        : tableOrLocation.trim() || (orderService === 'mesa' ? 'Mesa 1' : 'Domicilio');

    setSubmittingOrder(true);
    setSubmitError(null);
    try {
      const created = await fsSubmitDigitalMenuOrder({
        customerName: cleanName,
        customerPhone: customerPhone.trim() || undefined,
        service: orderService,
        tableOrLocation: resolvedLocation,
        note: orderNote.trim() || undefined,
        items: orderItems,
        totalCents: cartTotalCents,
      });
      await notifyServiceWorkerMenuOrder(created).catch(() => undefined);
      setSubmittedOrder(created);
      setCartEntries([]);
      setOrderNote('');
    } catch (err) {
      setSubmitError(
        err instanceof Error && err.message
          ? err.message
          : 'No se pudo enviar tu pedido. Intenta de nuevo o usa WhatsApp.'
      );
    } finally {
      setSubmittingOrder(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#0a0a0b] text-[#f0e6d3] selection:bg-[#c8a84b] selection:text-[#0a0a0b] pb-36">
      {/* Top Banner & Quick Switcher */}
      <header
        ref={headerRef}
        className="min-h-[calc(52px+env(safe-area-inset-top,0px))] sm:min-h-[calc(56px+env(safe-area-inset-top,0px))] bg-[#161618]/85 backdrop-blur-2xl backdrop-saturate-[180%] border-b border-white/[0.08] px-3 sm:px-4 pt-[calc(6px+env(safe-area-inset-top,0px))] pb-1.5 sm:pb-2 flex items-center justify-between gap-2 text-xs sticky top-0 z-40"
      >
        <span className="text-[#e8d090] font-semibold tracking-wide flex items-center gap-2 min-w-0 flex-1">
          <BarbachuLogo className="w-4 h-4 shrink-0" />
          <span className="truncate">
            Barbachu <span className="hidden md:inline">· Restaurante Bar</span>
          </span>
        </span>
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <PWAInstallButton compact />
          {onSwitchToPos && (
            <button
              type="button"
              onClick={onSwitchToPos}
              aria-label="Acceso Personal (POS)"
              className="min-h-[40px] px-3 sm:px-3.5 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.13] text-[#e8d090] border border-white/15 font-semibold transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-95 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">POS</span>
              <span className="hidden sm:inline">Acceso Personal (POS)</span>
            </button>
          )}
        </div>
      </header>

      <main className="max-w-[600px] mx-auto px-4 pb-10" id="main">
        {/* Hero Section */}
        <header className="hero text-center pt-8 pb-6">
          <div className="flex justify-center mb-4">
            <BarbachuLogo className="w-24 sm:w-28 h-auto drop-shadow-[0_0_24px_rgba(240,230,211,0.18)]" />
          </div>
          <h1 className="font-serif font-bold text-4xl sm:text-5xl uppercase tracking-tight text-[#f0e6d3] text-balance">
            Barbachu
          </h1>
          <p className="tag text-[#c8a84b] font-semibold text-xs tracking-widest uppercase mt-2">
            Restaurante Bar
          </p>
          <address className="addr not-italic text-sm text-[rgba(240,230,211,0.72)] mt-1.5">
            Poza Rica #4984, San Pedrito
          </address>
        </header>

        <div ref={sentinelRef} id="sentinel" aria-hidden="true"></div>

        {/* Sticky Nav Bar */}
        <nav
          ref={navRef}
          className={`bar sticky top-[calc(52px+env(safe-area-inset-top,0px))] sm:top-[calc(56px+env(safe-area-inset-top,0px))] z-30 flex gap-2 overflow-x-auto no-scrollbar transition-[background-color,box-shadow,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] -mx-4 px-4 ${
            isBarStuck
              ? 'stuck py-2 bg-[#161618]/88 backdrop-blur-2xl backdrop-saturate-[180%] shadow-[0_8px_24px_rgba(0,0,0,0.4)] border-b border-white/[0.08]'
              : 'py-1.5'
          }`}
          aria-label="Secciones del menú"
        >
          {chips.map((chip) => (
            <button
              key={chip.id}
              id={`chip-${chip.id}`}
              type="button"
              data-section-id={chip.id}
              aria-controls={chip.id}
              aria-current={activeChip === chip.id ? 'true' : undefined}
              onClick={() => handleScrollToSection(chip.id)}
              className={`chip flex-none min-h-[40px] px-4 rounded-full text-xs font-semibold tracking-wide transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-95 border whitespace-nowrap ${
                activeChip === chip.id
                  ? 'bg-[#c8a84b] text-[#0a0a0b] border-[#c8a84b] font-bold shadow-md'
                  : 'bg-[#161618]/90 text-[rgba(240,230,211,0.74)] border-white/10 hover:border-[#c8a84b]/60 hover:text-[#f0e6d3]'
              }`}
            >
              <span>{chip.label}</span>
            </button>
          ))}
        </nav>

        {/* Sections */}
        <div className="space-y-12 mt-6">
          {menuSections.map((sec) => (
            <section key={sec.id} id={sec.id} className="sec scroll-mt-[138px]">
              {sec.part && (
                <p className="part font-serif font-bold text-2xl sm:text-3xl text-[#c8a84b] mb-3 tracking-tight text-balance">
                  {sec.part}
                </p>
              )}

              {sec.id !== 'espec' && (
                <h2 className="font-serif font-bold text-xl sm:text-2xl text-[#f0e6d3] mb-1 text-balance">
                  {sec.title}
                </h2>
              )}

              {sec.note && (
                <p className="text-xs text-[rgba(240,230,211,0.74)] mb-3">{sec.note}</p>
              )}

              {/* Especialidades Horizontal Strip */}
              {sec.id === 'espec' && (
                <div className="strip flex gap-3 overflow-x-auto snap-x snap-mandatory no-scrollbar pb-2 -mx-4 px-4">
                  {sec.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedItem(item)}
                      className="card flex-none w-[224px] min-h-[168px] snap-start text-left p-4 rounded-[22px] bg-gradient-to-br from-[#c8a84b]/15 via-[#161618]/90 to-[#121215] border border-white/15 hover:border-[#c8a84b]/70 active:scale-[0.97] transition-[border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] shadow-[0_8px_24px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.08)] group"
                    >
                      <span className="c-ico text-2xl block mb-2">{item.icon}</span>
                      <strong className="c-name block font-serif font-bold text-base text-[#f0e6d3] group-hover:text-[#c8a84b] transition-colors tracking-[-0.01em] text-balance">
                        {item.name}
                      </strong>
                      <span className="c-price block font-semibold text-sm text-[#e8d090] mt-1 tabular-nums">
                        {item.price}
                      </span>
                      {item.desc && (
                        <span className="c-desc block text-xs text-[rgba(240,230,211,0.74)] mt-1.5 leading-snug">
                          {item.desc}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}

              {/* Reserved placeholder when sec-nuevos is waiting for initial Firestore sync or has no custom items */}
              {sec.id === 'sec-nuevos' && sec.items.length === 0 && (
                <div className="list mt-3 min-h-[68px] bg-[#161618]/85 backdrop-blur-xl border border-white/10 rounded-[22px] px-4 py-4 flex items-center justify-between text-xs text-[rgba(240,230,211,0.65)] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                  <span>
                    {liveProducts.length === 0
                      ? 'Cargando especiales del día...'
                      : 'Próximamente nuevos platillos de temporada.'}
                  </span>
                </div>
              )}

              {/* Standard Vertical List Items */}
              {sec.items.length > 0 && sec.id !== 'espec' && (
                <div className="list mt-3 bg-[#161618]/85 backdrop-blur-xl border border-white/10 rounded-[22px] divide-y divide-white/[0.07] overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                  {sec.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedItem(item)}
                      className="row w-full min-h-[56px] flex items-center justify-between px-4 py-3.5 text-left hover:bg-white/[0.04] active:bg-white/[0.08] active:scale-[0.99] transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]"
                    >
                      <div className="pr-4">
                        <span className="r-name block font-medium text-[15px] text-[#f0e6d3] leading-snug">
                          {item.name}
                        </span>
                        {item.sub && (
                          <span className="r-sub block text-xs text-[rgba(240,230,211,0.72)] mt-0.5">
                            {item.sub}
                          </span>
                        )}
                      </div>
                      <span className="r-price flex-none font-bold text-sm text-[#e8d090] tabular-nums">
                        {item.price}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Subcategories (Botana, Cervezas, Sin alcohol) */}
              {sec.subcategories && (
                <div className="space-y-6 mt-3">
                  {sec.subcategories.map((sub, idx) => (
                    <div key={idx}>
                      <p className="cap text-xs uppercase tracking-[0.06em] font-bold text-[rgba(240,230,211,0.74)] mb-1.5 px-1">
                        {sub.caption}
                      </p>
                      {sub.description && (
                        <p className="desc text-xs text-[rgba(240,230,211,0.72)] mb-2 px-1">
                          {sub.description}
                        </p>
                      )}
                      <div className="list bg-[#161618]/85 backdrop-blur-xl border border-white/10 rounded-[22px] divide-y divide-white/[0.07] overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                        {sub.items.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setSelectedItem(item)}
                            className="row w-full min-h-[56px] flex items-center justify-between px-4 py-3.5 text-left hover:bg-white/[0.04] active:bg-white/[0.08] active:scale-[0.99] transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]"
                          >
                            <div className="pr-4">
                              <span className="r-name block font-medium text-[15px] text-[#f0e6d3] leading-snug">
                                {item.name}
                              </span>
                              {item.sub && (
                                <span className="r-sub block text-xs text-[rgba(240,230,211,0.72)] mt-0.5">
                                  {item.sub}
                                </span>
                              )}
                            </div>
                            <span className="r-price flex-none font-bold text-sm text-[#e8d090] tabular-nums">
                              {item.price}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Michelada Flavors Editorial List */}
              {sec.id === 'sec-mich' && (
                <div className="mt-5">
                  <p className="cap text-xs uppercase tracking-[0.08em] font-bold text-[rgba(240,230,211,0.74)] mb-2 px-1">
                    Sabores disponibles
                  </p>
                  <ul className="flav flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3.5 bg-[#161618]/85 border border-[rgba(240,230,211,0.1)] rounded-[18px]">
                    {['Clamato', 'Mango', 'Durazno', 'Piña', 'Tamarindo'].map((flavor) => (
                      <li
                        key={flavor}
                        className="inline-flex items-center gap-2 text-xs font-semibold text-[#e8d090]"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-[#c8a84b]" aria-hidden="true" />
                        <span>{flavor}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          ))}
        </div>

        {/* Footer */}
        <footer className="mt-16 pt-8 border-t border-[rgba(240,230,211,0.1)] text-center text-xs text-[rgba(240,230,211,0.72)]">
          <p className="font-medium text-[#f0e6d3]">Poza Rica #4984, San Pedrito</p>
          <div className="flex items-center justify-center gap-3 mt-3">
            <a
              href="https://www.instagram.com/barbachu__oficial/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#c8a84b] hover:underline min-h-[44px] inline-flex items-center px-3 rounded-xl"
            >
              Instagram
            </a>
            <a
              href="https://www.facebook.com/share/1JYTVujzkT/?mibextid=wwXIfr"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#c8a84b] hover:underline min-h-[44px] inline-flex items-center px-3 rounded-xl"
            >
              Facebook
            </a>
          </div>
          <p className="mt-3 text-[rgba(240,230,211,0.68)]">
            Barbachu © Restaurante Bar. Todos los derechos reservados.
          </p>
        </footer>
      </main>

      {/* Floating Digital Order Cart & WhatsApp CTAs */}
      <div className="fixed right-3 sm:right-4 bottom-[calc(16px+env(safe-area-inset-bottom,0px))] z-40 flex flex-col items-end gap-2 max-w-[calc(100vw-1.5rem)]">
        {cartItemsCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setSubmittedOrder(null);
              setIsCartOpen(true);
            }}
            aria-label="Abrir tu pedido para enviar al POS"
            className="flex items-center gap-2 min-h-[48px] px-4 py-3 rounded-full bg-[#c8a84b] hover:bg-[#e8d090] text-[#0a0a0b] font-bold text-xs shadow-[0_12px_28px_rgba(0,0,0,0.55)] hover:scale-[1.03] active:scale-95 transition-transform duration-150 tabular-nums"
          >
            <ShoppingBag className="w-4 h-4 shrink-0" />
            <span>
              Tu Pedido ({cartItemsCount}) · {formatMoney(cartTotalCents)}
            </span>
          </button>
        )}
        <a
          href={getWhatsAppUrl()}
          target="_blank"
          rel="noopener noreferrer nofollow"
          aria-label="Pedir por WhatsApp"
          className="fab flex items-center gap-2 min-h-[48px] px-4 py-3 rounded-full bg-[#25d366] text-[#0a0a0b] font-bold text-xs shadow-[0_12px_28px_rgba(0,0,0,0.55)] hover:scale-[1.03] active:scale-95 transition-transform duration-150"
        >
          <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
            <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.39 1.26 4.82L2 22l5.4-1.42a9.9 9.9 0 0 0 4.64 1.18h.01c5.46 0 9.91-4.45 9.91-9.91C21.96 6.45 17.5 2 12.04 2Zm5.8 14.07c-.24.68-1.4 1.3-1.93 1.37-.5.07-1.1.1-1.77-.11a16 16 0 0 1-1.6-.59c-2.8-1.21-4.63-4.04-4.77-4.23-.14-.18-1.14-1.52-1.14-2.9s.72-2.06.97-2.34c.25-.28.55-.35.73-.35h.53c.17 0 .4-.03.62.48.24.56.8 1.95.87 2.09.07.14.12.3.02.49-.1.18-.15.3-.3.46-.14.16-.3.36-.43.48-.14.14-.3.29-.13.57.17.28.76 1.25 1.63 2.03 1.12 1 2.06 1.3 2.34 1.45.28.14.44.12.6-.07.17-.19.72-.84.91-1.13.19-.28.38-.23.63-.14.26.1 1.64.77 1.92.91.28.14.47.21.54.33.07.12.07.68-.17 1.36Z" />
          </svg>
          <span>Pedir por WhatsApp</span>
        </a>
      </div>

      {/* Apple Frosted-Glass Bottom Sheet / Modal */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {selectedItem && (
              <motion.div
                key="menu-item-sheet-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-[100] ios-scrim flex items-end sm:items-center justify-center p-0 sm:p-4"
                onClick={() => setSelectedItem(null)}
                role="dialog"
                aria-modal="true"
                aria-labelledby="menu-item-sheet-title"
              >
                <motion.div
                  key={selectedItem.id}
                  initial={{ opacity: 0, y: 48 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 36 }}
                  transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  drag="y"
                  dragConstraints={{ top: 0, bottom: 0 }}
                  dragElastic={{ top: 0, bottom: 0.45 }}
                  onDragEnd={(_event, info) => {
                    if (info.offset.y > 90 || info.velocity.y > 500) {
                      setSelectedItem(null);
                    }
                  }}
                  className="w-full sm:max-w-md ios-glass-modal rounded-b-none sm:rounded-[28px] p-6 pb-[calc(24px+env(safe-area-inset-bottom,0px))] sm:pb-6 text-left max-h-[90dvh] overflow-y-auto"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div
                    className="w-9 h-[5px] rounded-full bg-white/25 mx-auto mb-5 sm:hidden"
                    aria-hidden="true"
                  />
                  {selectedItem.icon && (
                    <span className="text-3xl block mb-2" aria-hidden="true">
                      {selectedItem.icon}
                    </span>
                  )}
                  <h2
                    id="menu-item-sheet-title"
                    className="font-serif font-bold text-2xl text-[#f0e6d3] tracking-[-0.02em] text-balance"
                  >
                    {selectedItem.name}
                  </h2>
                  <p className="font-semibold text-xl text-[#e8d090] mt-1 tabular-nums">
                    {selectedItem.price}
                  </p>
                  <p className="text-xs text-[rgba(240,230,211,0.72)] uppercase tracking-[0.06em] font-semibold mt-2">
                    {selectedItem.group}
                  </p>
                  {selectedItem.sub && (
                    <p className="text-sm text-[#f0e6d3] mt-2 leading-relaxed">
                      {selectedItem.sub}
                    </p>
                  )}
                  {selectedItem.desc && (
                    <p className="text-sm text-[rgba(240,230,211,0.75)] mt-1 leading-relaxed">
                      {selectedItem.desc}
                    </p>
                  )}

                  {parseMenuPriceToCents(selectedItem.price, selectedItem.priceCents) > 0 && (
                    <div className="mt-5 space-y-3">
                      <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-white/[0.05] border border-white/10">
                        <span className="text-xs font-semibold text-[rgba(240,230,211,0.82)]">
                          Cantidad
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSheetQty((q) => Math.max(1, q - 1))}
                            aria-label="Disminuir cantidad"
                            className="w-10 h-10 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-white flex items-center justify-center"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <span className="w-8 text-center font-mono font-bold text-white tabular-nums">
                            {sheetQty}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSheetQty((q) => Math.min(20, q + 1))}
                            aria-label="Aumentar cantidad"
                            className="w-10 h-10 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-white flex items-center justify-center"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddToCart(selectedItem, sheetQty)}
                        className="w-full min-h-[52px] rounded-2xl bg-[#c8a84b] hover:bg-[#e8d090] active:scale-[0.98] text-[#0a0a0b] font-bold text-sm flex items-center justify-center gap-2 transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] shadow-lg tabular-nums"
                      >
                        <ShoppingBag className="w-4 h-4" />
                        <span>
                          Agregar a Mi Pedido (
                          {formatMoney(
                            parseMenuPriceToCents(selectedItem.price, selectedItem.priceCents) *
                              sheetQty
                          )}
                          )
                        </span>
                      </button>
                    </div>
                  )}

                  <a
                    href={getWhatsAppUrl(selectedItem)}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="mt-3 w-full min-h-[48px] rounded-2xl bg-[#25d366] hover:bg-[#20b858] active:scale-[0.98] text-[#0a0a0b] font-bold text-sm flex items-center justify-center gap-2 transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] shadow-lg"
                  >
                    Pedir por WhatsApp
                  </a>

                  <button
                    type="button"
                    onClick={() => setSelectedItem(null)}
                    className="mt-2.5 w-full min-h-[46px] rounded-2xl text-sm font-semibold text-[rgba(240,230,211,0.78)] hover:bg-white/[0.06] active:scale-[0.98] transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]"
                  >
                    Cerrar
                  </button>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Customer Direct Order Checkout Sheet (Sends directly to POS) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isCartOpen && (
              <motion.div
                key="menu-cart-sheet-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-[105] ios-scrim flex items-end sm:items-center justify-center p-0 sm:p-4"
                onClick={() => setIsCartOpen(false)}
                role="dialog"
                aria-modal="true"
                aria-labelledby="menu-cart-sheet-title"
              >
                <motion.div
                  initial={{ opacity: 0, y: 48 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 36 }}
                  transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  className="w-full sm:max-w-lg ios-glass-modal rounded-b-none sm:rounded-[28px] p-6 pb-[calc(24px+env(safe-area-inset-bottom,0px))] sm:pb-6 text-left max-h-[92dvh] overflow-y-auto space-y-4"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
                    <div>
                      <h2
                        id="menu-cart-sheet-title"
                        className="font-serif font-bold text-xl text-[#f0e6d3]"
                      >
                        {submittedOrder ? 'Pedido Enviado al POS' : 'Tu Pedido Digital'}
                      </h2>
                      <p className="text-xs text-[rgba(240,230,211,0.72)]">
                        {submittedOrder
                          ? 'El personal recibió una alerta instantánea de tu orden.'
                          : 'Se envía directo al sistema POS y cocina de Barbachu.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsCartOpen(false)}
                      aria-label="Cerrar carrito"
                      className="w-10 h-10 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-white shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {submittedOrder ? (
                    <div className="space-y-4 text-center py-2">
                      <div className="w-14 h-14 mx-auto rounded-2xl bg-[#122822] border border-[#25d366]/45 text-[#25d366] flex items-center justify-center">
                        <CheckCircle2 className="w-7 h-7" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs uppercase tracking-widest text-[#c8a84b] font-bold">
                          Folio #{submittedOrder.id.slice(-6).toUpperCase()}
                        </p>
                        <h3 className="font-serif font-bold text-2xl text-white">
                          ¡Gracias, {submittedOrder.customerName}!
                        </h3>
                        <p className="text-xs text-[rgba(240,230,211,0.78)]">
                          {submittedOrder.service === 'mesa'
                            ? `Ubicación: ${submittedOrder.tableOrLocation}`
                            : submittedOrder.service === 'para_llevar'
                            ? 'Modalidad: Para llevar (Mostrador)'
                            : `Entrega a domicilio: ${submittedOrder.tableOrLocation}`}
                        </p>
                      </div>
                      <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 text-left space-y-1.5 text-xs">
                        {submittedOrder.items.map((it) => (
                          <div key={it.lineId || it.key} className="flex justify-between gap-2">
                            <span className="text-[#f0e6d3]">
                              {it.qty} × {it.name}
                            </span>
                            <span className="font-mono text-[#e8d090] tabular-nums">
                              {formatMoney(it.priceCents * it.qty)}
                            </span>
                          </div>
                        ))}
                        <div className="pt-2 border-t border-white/10 flex justify-between font-bold text-sm text-white tabular-nums">
                          <span>Total estimado</span>
                          <span className="text-[#25d366]">
                            {formatMoney(submittedOrder.totalCents)}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSubmittedOrder(null);
                          setIsCartOpen(false);
                        }}
                        className="w-full min-h-[48px] rounded-2xl bg-[#c8a84b] hover:bg-[#e8d090] text-[#0a0a0b] font-bold text-sm transition-colors"
                      >
                        Seguir viendo el menú
                      </button>
                    </div>
                  ) : cartEntries.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[rgba(240,230,211,0.72)]">
                      Aún no agregas platillos o bebidas a tu pedido.
                    </div>
                  ) : (
                    <form onSubmit={(e) => void handleSubmitDigitalOrder(e)} className="space-y-4">
                      <p className="sm:hidden text-[11px] text-[rgba(240,230,211,0.62)]">
                        Desliza un artículo a la izquierda para eliminarlo rápidamente.
                      </p>
                      <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                        {cartEntries.map((entry) => (
                          <SwipeToDeleteRow
                            key={entry.item.id}
                            itemName={entry.item.name}
                            onDelete={() => handleRemoveCartEntry(entry.item.id)}
                          >
                            <div className="p-3 rounded-2xl bg-[#18191d] border border-white/10 flex items-center justify-between gap-3 text-xs">
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold text-white truncate">
                                  {entry.item.name}
                                </div>
                                <div className="text-[#e8d090] font-mono tabular-nums">
                                  {formatMoney(entry.priceCents * entry.qty)}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleUpdateCartEntryQty(entry.item.id, -1)}
                                  aria-label={`Quitar uno de ${entry.item.name}`}
                                  className="w-8 h-8 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white"
                                >
                                  {entry.qty === 1 ? (
                                    <Trash2 className="w-3.5 h-3.5 text-[#e05252]" />
                                  ) : (
                                    <Minus className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <span className="w-6 text-center font-mono font-bold text-white tabular-nums">
                                  {entry.qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateCartEntryQty(entry.item.id, 1)}
                                  aria-label={`Agregar uno más de ${entry.item.name}`}
                                  className="w-8 h-8 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </SwipeToDeleteRow>
                        ))}
                      </div>

                      <div className="space-y-2.5 text-xs">
                        <div>
                          <label className="block text-[rgba(240,230,211,0.72)] font-semibold mb-1">
                            Tipo de servicio
                          </label>
                          <div className="grid grid-cols-3 gap-2">
                            {(
                              [
                                { id: 'mesa', label: 'En Mesa' },
                                { id: 'para_llevar', label: 'Para Llevar' },
                                { id: 'domicilio', label: 'Domicilio' },
                              ] as Array<{ id: DigitalMenuServiceType; label: string }>
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  setOrderService(opt.id);
                                  if (opt.id === 'mesa' && !tableOrLocation.startsWith('Mesa')) {
                                    setTableOrLocation('Mesa 1');
                                  } else if (opt.id === 'para_llevar') {
                                    setTableOrLocation('Mostrador');
                                  } else if (
                                    opt.id === 'domicilio' &&
                                    (tableOrLocation.startsWith('Mesa') || tableOrLocation === 'Mostrador')
                                  ) {
                                    setTableOrLocation('');
                                  }
                                }}
                                className={`min-h-[40px] rounded-xl border font-bold transition-colors ${
                                  orderService === opt.id
                                    ? 'bg-[#c8a84b] border-[#c8a84b] text-[#0a0a0b]'
                                    : 'bg-white/[0.05] border-white/10 text-white hover:bg-white/[0.1]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label
                              htmlFor="menu-customer-name"
                              className="block text-[rgba(240,230,211,0.72)] font-semibold mb-1"
                            >
                              Tu Nombre *
                            </label>
                            <input
                              id="menu-customer-name"
                              required
                              maxLength={80}
                              placeholder="Ej. Carlos"
                              value={customerName}
                              onChange={(e) => setCustomerName(e.target.value)}
                              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#0a0a0b]/80 border border-white/15 text-white focus:outline-none focus:border-[#c8a84b]"
                            />
                          </div>

                          {orderService === 'mesa' ? (
                            <div>
                              <label
                                htmlFor="menu-table-select"
                                className="block text-[rgba(240,230,211,0.72)] font-semibold mb-1"
                              >
                                Mesa / Barra
                              </label>
                              <select
                                id="menu-table-select"
                                value={tableOrLocation}
                                onChange={(e) => setTableOrLocation(e.target.value)}
                                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#0a0a0b]/80 border border-white/15 text-white font-semibold focus:outline-none focus:border-[#c8a84b]"
                              >
                                {[
                                  ...Array.from({ length: 8 }, (_, i) => `Mesa ${i + 1}`),
                                  'Barra Exterior',
                                  'Barra Interior',
                                ].map((loc) => (
                                  <option key={loc} value={loc}>
                                    {loc}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <div>
                              <label
                                htmlFor="menu-customer-phone"
                                className="block text-[rgba(240,230,211,0.72)] font-semibold mb-1"
                              >
                                Teléfono {orderService === 'domicilio' ? '*' : '(opcional)'}
                              </label>
                              <input
                                id="menu-customer-phone"
                                type="tel"
                                maxLength={30}
                                placeholder="33 1234 5678"
                                value={customerPhone}
                                onChange={(e) => setCustomerPhone(e.target.value)}
                                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#0a0a0b]/80 border border-white/15 text-white focus:outline-none focus:border-[#c8a84b]"
                              />
                            </div>
                          )}
                        </div>

                        {orderService === 'domicilio' && (
                          <div>
                            <label
                              htmlFor="menu-delivery-address"
                              className="block text-[rgba(240,230,211,0.72)] font-semibold mb-1"
                            >
                              Dirección y referencias *
                            </label>
                            <input
                              id="menu-delivery-address"
                              required
                              maxLength={40}
                              placeholder="Calle, número y colonia"
                              value={tableOrLocation}
                              onChange={(e) => setTableOrLocation(e.target.value)}
                              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#0a0a0b]/80 border border-white/15 text-white focus:outline-none focus:border-[#c8a84b]"
                            />
                          </div>
                        )}

                        <div>
                          <label
                            htmlFor="menu-order-note"
                            className="block text-[rgba(240,230,211,0.72)] font-semibold mb-1"
                          >
                            Indicaciones para cocina / barra (opcional)
                          </label>
                          <input
                            id="menu-order-note"
                            maxLength={250}
                            placeholder="Ej. Sin cebolla, salsa aparte, cerveza bien fría..."
                            value={orderNote}
                            onChange={(e) => setOrderNote(e.target.value)}
                            className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#0a0a0b]/80 border border-white/15 text-white focus:outline-none focus:border-[#c8a84b]"
                          />
                        </div>
                      </div>

                      {submitError && (
                        <div className="p-3 rounded-xl bg-[#e05252]/15 border border-[#e05252]/40 text-xs text-[#e05252]">
                          {submitError}
                        </div>
                      )}

                      <div className="pt-2 border-t border-white/10 space-y-2.5">
                        <div className="flex items-center justify-between text-sm font-bold text-white tabular-nums">
                          <span>Total del Pedido</span>
                          <span className="text-[#e8d090] text-lg">
                            {formatMoney(cartTotalCents)}
                          </span>
                        </div>
                        <button
                          type="submit"
                          disabled={submittingOrder}
                          className="w-full min-h-[50px] rounded-2xl bg-[#c8a84b] hover:bg-[#e8d090] text-[#0a0a0b] font-bold text-sm transition-colors disabled:opacity-60"
                        >
                          {submittingOrder ? 'Enviando pedido al POS...' : 'Enviar Pedido al POS'}
                        </button>
                      </div>
                    </form>
                  )}
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};
