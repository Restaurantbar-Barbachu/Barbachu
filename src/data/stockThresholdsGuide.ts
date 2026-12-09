import type { InventoryItem } from '../types';

export interface StockGuideExample {
  item: string;
  unidad: string;
  consumoDiario: string;
  minStock: number;
  maxStock: number;
  notas: string;
}

export interface StockCategoryGuideline {
  id: string;
  categoryName: string;
  keywords: string[];
  leadTimeDays: number;
  minCoverageDays: number;
  maxCoverageDays: number;
  safetyBufferPct: number;
  ruleSummary: string;
  defaultMin: number;
  defaultMax: number;
  examples: StockGuideExample[];
}

export const STOCK_THRESHOLDS_GUIDELINES: StockCategoryGuideline[] = [
  {
    id: 'carnes',
    categoryName: 'Carnes, Alitas y Proteínas',
    keywords: ['carne', 'pollo', 'ala', 'boneless', 'res', 'tocino', 'camaron', 'proteina'],
    leadTimeDays: 2,
    minCoverageDays: 2,
    maxCoverageDays: 5,
    safetyBufferPct: 25,
    ruleSummary: 'Rotación corta por frescura: mínimo para 2 días + 25% colchón; máximo para 4–5 días.',
    defaultMin: 8,
    defaultMax: 20,
    examples: [
      { item: 'Alitas frescas', unidad: 'Kg', consumoDiario: '6 Kg', minStock: 15, maxStock: 35, notas: 'Subir 30% en fin de semana' },
      { item: 'Pechuga para boneless', unidad: 'Kg', consumoDiario: '4 Kg', minStock: 10, maxStock: 24, notas: 'Compra cada 3 días' },
      { item: 'Carne para hamburguesa', unidad: 'Kg', consumoDiario: '3 Kg', minStock: 8, maxStock: 18, notas: 'Mantener cadena de frío' },
    ],
  },
  {
    id: 'perecederos',
    categoryName: 'Verduras, Limón y Perecederos',
    keywords: ['verdura', 'fruta', 'limon', 'tomate', 'cebolla', 'aguacate', 'perecedero', 'lacteo', 'queso'],
    leadTimeDays: 1,
    minCoverageDays: 2,
    maxCoverageDays: 4,
    safetyBufferPct: 20,
    ruleSummary: 'Merma rápida si se sobrecompra: mínimo 2 días de servicio; máximo 3–4 días.',
    defaultMin: 5,
    defaultMax: 12,
    examples: [
      { item: 'Limón verde (Barra/Cocina)', unidad: 'Kg', consumoDiario: '4 Kg', minStock: 10, maxStock: 20, notas: 'Indispensable para coctelería y botana' },
      { item: 'Queso amarillo / manchego', unidad: 'Kg', consumoDiario: '1.5 Kg', minStock: 4, maxStock: 8, notas: 'Revisar caducidad semanal' },
    ],
  },
  {
    id: 'cerveza',
    categoryName: 'Cerveza, Refrescos y Mezcladores',
    keywords: ['cerveza', 'refresco', 'bebida', 'agua', 'jugo', 'clamato', 'mineral', 'mixer'],
    leadTimeDays: 2,
    minCoverageDays: 3,
    maxCoverageDays: 7,
    safetyBufferPct: 30,
    ruleSummary: 'Alta demanda en viernes/sábado: mínimo 3 días + 30%; máximo 7 días (capacidad de cámara fría).',
    defaultMin: 24,
    defaultMax: 72,
    examples: [
      { item: 'Cerveza Clara / Media', unidad: 'Botella', consumoDiario: '18 Botellas', minStock: 48, maxStock: 144, notas: 'Equivalente a 2–6 cartones' },
      { item: 'Agua mineral / Refresco 355ml', unidad: 'Pza', consumoDiario: '12 Pzas', minStock: 30, maxStock: 72, notas: 'Base para cubas y micheladas' },
    ],
  },
  {
    id: 'destilados',
    categoryName: 'Destilados, Tequila y Licores',
    keywords: ['tequila', 'whisky', 'ron', 'vodka', 'mezcal', 'ginebra', 'licor', 'destilado', 'botella'],
    leadTimeDays: 3,
    minCoverageDays: 5,
    maxCoverageDays: 14,
    safetyBufferPct: 25,
    ruleSummary: 'Sin caducidad inmediata pero alto costo: mínimo 2–4 botellas por etiqueta; máximo 6–12 según rotación.',
    defaultMin: 2,
    defaultMax: 6,
    examples: [
      { item: 'Tequila Reposado (alta rotación)', unidad: 'Botella', consumoDiario: '0.6 Bot.', minStock: 3, maxStock: 8, notas: 'Nunca quedar abajo de 2 cerradas + 1 abierta' },
      { item: 'Licor digestivo / especialidad', unidad: 'Botella', consumoDiario: '0.2 Bot.', minStock: 1, maxStock: 3, notas: 'Evitar capital inmovilizado' },
    ],
  },
  {
    id: 'abarrotes',
    categoryName: 'Abarrotes, Salsas y Aceites',
    keywords: ['abarrote', 'salsa', 'aceite', 'sal', 'condimento', 'harina', 'papa', 'congelado', 'seco'],
    leadTimeDays: 3,
    minCoverageDays: 4,
    maxCoverageDays: 14,
    safetyBufferPct: 20,
    ruleSummary: 'Vida útil larga: mínimo 4–5 días de operación; máximo 14 días para aprovechar compra por volumen.',
    defaultMin: 6,
    defaultMax: 18,
    examples: [
      { item: 'Aceite vegetal para freidora', unidad: 'Lt', consumoDiario: '4 Lt', minStock: 15, maxStock: 40, notas: 'Cambio programado de freidora' },
      { item: 'Papas a la francesa congeladas', unidad: 'Kg', consumoDiario: '5 Kg', minStock: 15, maxStock: 40, notas: 'Sujeto a espacio en congelador' },
    ],
  },
  {
    id: 'desechables',
    categoryName: 'Desechables, Empaques y Limpieza',
    keywords: ['desechable', 'empaque', 'charola', 'servilleta', 'vaso', 'bolsa', 'limpieza', 'cloro', 'jabon'],
    leadTimeDays: 4,
    minCoverageDays: 5,
    maxCoverageDays: 21,
    safetyBufferPct: 25,
    ruleSummary: 'No perecederos de entrega más espaciada: mínimo 1 semana de servicio; máximo 2–3 semanas.',
    defaultMin: 10,
    defaultMax: 30,
    examples: [
      { item: 'Contenedor para llevar (alitas/hamburguesa)', unidad: 'Paquete', consumoDiario: '2 Paq.', minStock: 10, maxStock: 30, notas: 'Vital para pedidos a domicilio' },
      { item: 'Servilletas / Toalla de barra', unidad: 'Paquete', consumoDiario: '3 Paq.', minStock: 12, maxStock: 36, notas: 'Compra quincenal' },
    ],
  },
];

export function suggestStockThresholds(category: string): {
  minStock: number;
  maxStock: number;
  guideline: StockCategoryGuideline;
} {
  const normalized = category
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const matched =
    STOCK_THRESHOLDS_GUIDELINES.find((g) =>
      g.keywords.some((kw) => normalized.includes(kw))
    ) || STOCK_THRESHOLDS_GUIDELINES[4]; // Fallback to abarrotes / general balanced tier

  return {
    minStock: matched.defaultMin,
    maxStock: matched.defaultMax,
    guideline: matched,
  };
}

export function computeSuggestedReorderQty(item: Pick<InventoryItem, 'stock' | 'minStock' | 'maxStock'>): number {
  const stock = Math.max(0, Number(item.stock) || 0);
  const minStock = Math.max(0, Number(item.minStock) || 0);
  const maxStock = Math.max(0, Number(item.maxStock) || 0);
  if (minStock <= 0 && maxStock <= 0) return 0;

  const target = maxStock > minStock ? maxStock : Math.max(minStock * 2, minStock + 1);
  if (stock > minStock) return 0;
  return Math.max(0, Math.round((target - stock) * 100) / 100);
}

export function buildStockGuideCsvData(): {
  headers: string[];
  rows: Array<Array<string | number>>;
} {
  const headers = [
    'Categoria',
    'Ejemplo_Insumo',
    'Unidad',
    'Consumo_Diario_Est',
    'Stock_Minimo_Sugerido',
    'Stock_Maximo_Sugerido',
    'Dias_Entrega_Proveedor',
    'Regla_Operativa',
  ];
  const rows: Array<Array<string | number>> = [];
  for (const g of STOCK_THRESHOLDS_GUIDELINES) {
    for (const ex of g.examples) {
      rows.push([
        g.categoryName,
        ex.item,
        ex.unidad,
        ex.consumoDiario,
        ex.minStock,
        ex.maxStock,
        g.leadTimeDays,
        `${g.ruleSummary} (${ex.notas})`,
      ]);
    }
  }
  return { headers, rows };
}
