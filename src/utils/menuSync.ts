import { SOFT_PRODUCTS } from '../data/softRestaurantCatalog';
import type { MenuItemData, MenuSectionData, SoftProduct } from '../types';

export const WHATSAPP_ORDER_NUMBER = '523314456850';

export const MENU_BASE_CHIPS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'espec', label: 'Especialidades' },
  { id: 'sec-platillos', label: 'Platillos' },
  { id: 'sec-hambur', label: 'Hamburguesas' },
  { id: 'sec-extras', label: 'Extras' },
  { id: 'sec-botana', label: 'Botana' },
  { id: 'sec-cecina', label: 'Cecina' },
  { id: 'sec-mich', label: 'Micheladas' },
  { id: 'sec-cerveza', label: 'Cerveza' },
  { id: 'sec-na', label: 'Sin alcohol' },
  { id: 'sec-nuevos', label: 'Nuevos' },
];

/**
 * 1-to-1 mapping from public MenuItemData.id to SoftProduct.key.
 * Ensures Firestore price updates and availability match by stable product key
 * rather than normalized name (preventing same-name products such as multiple
 * "PACIFICO" SKUs or "BARBACHU" wings vs "MICHELADA BARBACHU" from colliding).
 */
export const MENU_ITEM_TO_PRODUCT_KEY: Readonly<Record<string, string>> = {
  'esp-elote': '1420',
  'esp-salchicha': '726',
  'esp-alas': '707',
  'esp-boneles': '722',
  'plat-camarones-cajun': '509',
  'plat-ribeye': '603',
  'plat-newyork': '602',
  'plat-pechuga': '604',
  'ham-res': '801',
  'ham-pollo': '809',
  'ext-papa-dorada': '723',
  'ext-papa-salchicha': '724',
  'ext-papa-gajo': '717',
  'ext-papa-francesa': '716',
  'ext-dedos-queso': '714',
  'ext-aros-cebolla': '715',
  'ext-salchichas': '725',
  'bot-chica': '709',
  'bot-grande': '710',
  'cec-chica': '711',
  'cec-grande': '712',
  'mich-sencilla': '1701',
  'mich-barbachu': '225',
  'cerv-corona-extra': '102',
  'cerv-corona-ambar': '101',
  'cerv-victoria': '1513',
  'cerv-pacifico': '1514',
  'cerv-modelo-esp': '106',
  'cerv-modelo-negra': '107',
  'cerv-coronita-extra': '108',
  'cerv-coronita-ambar': '109',
  'cerv-cubeta-355': '112',
  'cerv-cubeta-210': '113',
  'prep-rusa-cerveza': '114',
  'prep-lim-vodka': '120',
  'prep-new-mix': '115',
  'prep-jack': '116',
  'na-rusa': '301',
  'na-pepsi': '308',
  'na-boing': '320',
  'na-agua': '305',
  'na-limonada': '119',
  'na-lim-frutos': '303',
  'na-corona-cero': '1516',
  'na-clamato-chico': '128',
  'na-clamato-grande': '727',
};

const DEFAULT_PRODUCT_KEYS = new Set(SOFT_PRODUCTS.map((p) => p.key));

export function formatMenuPrice(priceCents: number): string {
  const pesos = priceCents / 100;
  return Number.isInteger(pesos) ? `$${pesos}` : `$${pesos.toFixed(2)}`;
}

export function parseMenuPriceToCents(priceStr: string, priceCents?: number): number {
  if (typeof priceCents === 'number' && Number.isFinite(priceCents) && priceCents > 0) {
    return Math.round(priceCents);
  }
  const match = String(priceStr || '').replace(/,/g, '').match(/(\d+(?:\.\d{1,2})?)/);
  if (!match) return 0;
  const parsed = Number.parseFloat(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : 0;
}

export function inferMenuItemStation(item: Pick<MenuItemData, 'group' | 'name'>): 'cocina' | 'barra' {
  const text = `${item.group || ''} ${item.name || ''}`.toLowerCase();
  if (
    /cerveza|michelada|bebida|sin alcohol|refresco|agua|limonada|clamato|copa|preparado|vodka|jack|mega|cubeta/.test(
      text
    )
  ) {
    return 'barra';
  }
  return 'cocina';
}

export function buildWhatsAppOrderUrl(item?: Pick<MenuItemData, 'name' | 'price'> | null): string {
  const msg = item
    ? `Hola, quiero pedir: ${item.name} (${item.price})`
    : 'Hola, quiero hacer un pedido';
  return `https://wa.me/${WHATSAPP_ORDER_NUMBER}?text=${encodeURIComponent(msg)}`;
}

export function extractLiveNuevosItems(liveProducts: SoftProduct[]): MenuItemData[] {
  return liveProducts
    .filter((p) => p.saleEnabled && p.category !== 'MODIFICADORES' && !DEFAULT_PRODUCT_KEYS.has(p.key))
    .map((p) => ({
      id: `live-${p.key}`,
      name: p.name,
      price: formatMenuPrice(p.priceCents),
      priceCents: p.priceCents,
      group: p.category || 'Especiales',
      sub: p.category,
    }));
}

export function buildSyncedMenuSections(
  baseSections: MenuSectionData[],
  liveProducts: SoftProduct[],
  cachedNuevosItems: MenuItemData[] = []
): MenuSectionData[] {
  const hasLiveSnapshot = liveProducts.length > 0;
  const hasSeededCatalogInSnapshot =
    hasLiveSnapshot && liveProducts.some((p) => DEFAULT_PRODUCT_KEYS.has(p.key));

  // Index strictly by product key so duplicate product names never overwrite each other.
  const byKey = new Map<string, SoftProduct>();
  for (const prod of liveProducts) {
    const cleanKey = String(prod.key || '').trim();
    if (cleanKey && !byKey.has(cleanKey)) {
      byKey.set(cleanKey, prod);
    }
  }

  const mapItem = (item: MenuItemData): MenuItemData | null => {
    if (!hasLiveSnapshot) return item;

    const productKey = MENU_ITEM_TO_PRODUCT_KEY[item.id];
    if (!productKey) {
      // Static-only menu item without a 1-to-1 catalog key: preserve as-is, never guess by name.
      return item;
    }

    const match = byKey.get(productKey);
    if (match) {
      return {
        ...item,
        price: match.priceCents > 0 ? formatMenuPrice(match.priceCents) : item.price,
        priceCents: match.priceCents > 0 ? match.priceCents : item.priceCents,
      };
    }

    if (hasSeededCatalogInSnapshot && DEFAULT_PRODUCT_KEYS.has(productKey)) {
      return null;
    }

    return item;
  };

  const updatedSections: MenuSectionData[] = hasLiveSnapshot
    ? baseSections
        .map((sec) => {
          const items = sec.items.map(mapItem).filter((x): x is MenuItemData => x !== null);
          const subcategories = sec.subcategories
            ?.map((sub) => ({
              ...sub,
              items: sub.items.map(mapItem).filter((x): x is MenuItemData => x !== null),
            }))
            .filter((sub) => sub.items.length > 0);
          return {
            ...sec,
            items,
            subcategories,
          };
        })
        .filter((sec) => sec.items.length > 0 || (sec.subcategories?.length ?? 0) > 0)
    : [...baseSections];

  const nuevosItems = hasLiveSnapshot ? extractLiveNuevosItems(liveProducts) : cachedNuevosItems;

  updatedSections.push({
    id: 'sec-nuevos',
    title: 'Nuevos en Carta',
    part: 'Especiales del Día',
    items: nuevosItems,
  });

  return updatedSections;
}
