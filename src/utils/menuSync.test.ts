import test from 'node:test';
import assert from 'node:assert/strict';
import { RESTAURANT_MENU_SECTIONS } from '../data/restaurantMenu';
import { SOFT_PRODUCTS } from '../data/softRestaurantCatalog';
import type { SoftProduct } from '../types';
import {
  buildSyncedMenuSections,
  buildWhatsAppOrderUrl,
  MENU_BASE_CHIPS,
  MENU_ITEM_TO_PRODUCT_KEY,
} from './menuSync';

test('buildWhatsAppOrderUrl uses direct wa.me/523314456850 URL with encoded message', () => {
  const generalUrl = buildWhatsAppOrderUrl();
  assert.ok(generalUrl.startsWith('https://wa.me/523314456850?text='));
  assert.ok(!generalUrl.includes('/api/pedir'));
  assert.ok(decodeURIComponent(generalUrl).includes('Hola, quiero hacer un pedido'));

  const itemUrl = buildWhatsAppOrderUrl({ name: 'Pacífico', price: '$35' });
  assert.ok(itemUrl.startsWith('https://wa.me/523314456850?text='));
  assert.ok(decodeURIComponent(itemUrl).includes('Hola, quiero pedir: Pacífico ($35)'));
});

test('buildSyncedMenuSections always includes sec-nuevos from initial load and matches chip IDs 1-to-1', () => {
  const initialSections = buildSyncedMenuSections(RESTAURANT_MENU_SECTIONS, []);
  const sectionIds = new Set(initialSections.map((s) => s.id));
  for (const chip of MENU_BASE_CHIPS) {
    assert.ok(sectionIds.has(chip.id), `Missing section for chip ${chip.id}`);
  }
  const nuevos = initialSections.find((s) => s.id === 'sec-nuevos');
  assert.ok(nuevos);
  assert.equal(nuevos.items.length, 0);
});

test('buildSyncedMenuSections matches strictly by product key and prevents same-name price overwrites', () => {
  const fullSeeded: SoftProduct[] = SOFT_PRODUCTS.filter((p) => p.saleEnabled).map((p) => ({ ...p }));

  // Simulate custom product "Aguachile RibEye $340" and duplicate-name Pacífico docs in Firestore
  const withCustomAndDupes: SoftProduct[] = [
    ...fullSeeded,
    {
      key: '9991',
      name: 'Aguachile RibEye',
      group: '5',
      category: 'CAMARONES',
      sourcePrice: 340,
      priceCents: 34000,
      saleEnabled: true,
    },
    {
      key: '9992',
      name: 'PACIFICO',
      group: '15',
      category: 'CERVEZA',
      sourcePrice: 999,
      priceCents: 99900,
      saleEnabled: true,
    },
  ];

  const synced = buildSyncedMenuSections(RESTAURANT_MENU_SECTIONS, withCustomAndDupes);
  const cervezaSec = synced.find((s) => s.id === 'sec-cerveza');
  const nacional355 = cervezaSec?.subcategories?.find((sub) =>
    sub.caption.includes('355ml')
  );
  const pacifico = nacional355?.items.find((i) => i.id === 'cerv-pacifico');
  assert.equal(pacifico?.price, '$35');

  const michSec = synced.find((s) => s.id === 'sec-mich');
  const michBarbachu = michSec?.items.find((i) => i.id === 'mich-barbachu');
  assert.equal(michBarbachu?.price, '$145');

  const nuevosSec = synced.find((s) => s.id === 'sec-nuevos');
  assert.ok(nuevosSec?.items.some((i) => i.name === 'Aguachile RibEye' && i.price === '$340'));
});

test('MENU_ITEM_TO_PRODUCT_KEY only references valid SOFT_PRODUCTS keys', () => {
  const validKeys = new Set(SOFT_PRODUCTS.map((p) => p.key));
  for (const [menuId, prodKey] of Object.entries(MENU_ITEM_TO_PRODUCT_KEY)) {
    assert.ok(validKeys.has(prodKey), `Menu item ${menuId} points to unknown key ${prodKey}`);
  }
});
