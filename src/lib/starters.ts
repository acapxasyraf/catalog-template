import type { KindId } from './kinds';

/**
 * What a store created from the hub starts with, by its usual type of listing (template 1.10):
 * a few categories in both languages, a look, and what the store calls its items.
 */
export type Starter = {
  categories: { slug: string; en: string; ms: string }[];
  preset: string;
  words: { singular: string; plural: string; singularMs: string; pluralMs: string };
};

const c = (slug: string, en: string, ms: string) => ({ slug, en, ms });

export const STARTERS: Record<KindId, Starter> = {
  vehicle: {
    categories: [c('sedan', 'Sedans', 'Sedan'), c('suv-mpv', 'SUVs and MPVs', 'SUV dan MPV'), c('hatchback', 'Hatchbacks', 'Hatchback'), c('motorcycles', 'Motorcycles', 'Motosikal')],
    preset: 'showroom',
    words: { singular: 'car', plural: 'cars', singularMs: 'kereta', pluralMs: 'kereta' },
  },
  property: {
    categories: [c('for-sale', 'For sale', 'Untuk dijual'), c('for-rent', 'For rent', 'Untuk disewa'), c('land', 'Land', 'Tanah')],
    preset: 'classic',
    words: { singular: 'property', plural: 'properties', singularMs: 'hartanah', pluralMs: 'hartanah' },
  },
  general: {
    categories: [c('new-arrivals', 'New arrivals', 'Baru tiba'), c('best-sellers', 'Best sellers', 'Paling laris'), c('sale', 'On sale', 'Jualan murah')],
    preset: 'clean',
    words: { singular: 'product', plural: 'products', singularMs: 'produk', pluralMs: 'produk' },
  },
  electronics: {
    categories: [c('phones', 'Phones', 'Telefon'), c('laptops', 'Laptops', 'Komputer riba'), c('accessories', 'Accessories', 'Aksesori')],
    preset: 'bold',
    words: { singular: 'product', plural: 'products', singularMs: 'produk', pluralMs: 'produk' },
  },
  fashion: {
    categories: [c('women', 'Women', 'Wanita'), c('men', 'Men', 'Lelaki'), c('kids', 'Kids', 'Kanak-kanak')],
    preset: 'boutique',
    words: { singular: 'item', plural: 'items', singularMs: 'barang', pluralMs: 'barang' },
  },
  food: {
    categories: [c('cakes', 'Cakes', 'Kek'), c('cookies', 'Cookies', 'Biskut'), c('set-meals', 'Set meals', 'Set hidangan')],
    preset: 'friendly',
    words: { singular: 'item', plural: 'items', singularMs: 'menu', pluralMs: 'menu' },
  },
  service: {
    categories: [c('services', 'Services', 'Perkhidmatan'), c('packages', 'Packages', 'Pakej')],
    preset: 'clean',
    words: { singular: 'service', plural: 'services', singularMs: 'perkhidmatan', pluralMs: 'perkhidmatan' },
  },
  rental: {
    categories: [c('daily', 'Daily rental', 'Sewa harian'), c('monthly', 'Monthly rental', 'Sewa bulanan')],
    preset: 'bold',
    words: { singular: 'rental', plural: 'rentals', singularMs: 'sewaan', pluralMs: 'sewaan' },
  },
};
