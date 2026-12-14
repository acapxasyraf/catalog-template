/**
 * Listing types. A store can sell cars, laptops, clothes, food, property, services and rentals side by
 * side: each category (or listing) has a type, and the type decides
 * - the detail fields the admin form asks for ("Make", "Mileage", "RAM"…),
 * - the key facts shown on cards and at the top of the listing page,
 * - the filters on the listing page,
 * - and the structured data search engines and AI assistants read (schema.org Car, Product, Service…).
 *
 * Every value is stored as the text the owner typed, in products.attrs ({ key: text }). Fields with
 * options suggest values; `canon()` recognises them in any wording ("Auto", "Automatic", "AT"), so
 * filters group them and structured data gets the standard terms.
 */
import type { Lang } from './i18n';

export type L = Record<Lang, string>;
export type KindId = 'general' | 'vehicle' | 'electronics' | 'fashion' | 'food' | 'property' | 'service' | 'rental';

export type FieldOption = { v: string; en: string; ms: string; match?: RegExp; schema?: string };
export type Field = {
  key: string;
  label: L;
  /** Example value shown in the empty input. */
  hint?: L;
  /** number: digits, formatted with the unit; year: four digits. Other fields are free text. */
  type?: 'text' | 'number' | 'year';
  options?: FieldOption[];
  /** Unit added after plain numbers: the store's distance or area unit, or a fixed one. */
  unit?: 'distance' | 'area' | 'cc' | 'kg';
  /** Shown on cards and at the top of the listing page. */
  fact?: boolean;
  /** Offered as a filter on the listing page. */
  facet?: boolean;
  /** Specification labels that mean this field, lowercase (used to fill it from existing specs). */
  aliases?: string[];
};
export type Kind = { id: KindId; name: L; about: L; schema: string | string[]; fields: Field[]; store: string };

const o = (v: string, en: string, ms: string, match?: RegExp, schema?: string): FieldOption => ({ v, en, ms, match, schema });

const CONDITION = [
  o('new', 'New', 'Baharu', /^(new|baru|baharu|brand new)/i, 'NewCondition'),
  o('used', 'Used', 'Terpakai', /^(used|second|2nd|terpakai|pre-?owned)/i, 'UsedCondition'),
  o('refurbished', 'Refurbished', 'Diperbaharui', /^(refurb|renew|diperbaharui)/i, 'RefurbishedCondition'),
];
const brand: Field = { key: 'brand', label: { en: 'Brand', ms: 'Jenama' }, fact: true, facet: true, aliases: ['brand', 'jenama', 'make', 'manufacturer', 'buatan', 'made by', 'maker', 'dibuat oleh'] };
const model: Field = { key: 'model', label: { en: 'Model', ms: 'Model' }, fact: true, aliases: ['model'] };
const colour: Field = { key: 'colour', label: { en: 'Colour', ms: 'Warna' }, aliases: ['colour', 'color', 'warna'] };
const condition: Field = { key: 'condition', label: { en: 'Condition', ms: 'Keadaan' }, options: CONDITION, fact: true, facet: true, aliases: ['condition', 'keadaan'] };
const warranty: Field = { key: 'warranty', label: { en: 'Warranty', ms: 'Waranti' }, hint: { en: '1 year', ms: '1 tahun' }, aliases: ['warranty', 'waranti', 'jaminan', 'guarantee'] };
const PRICE_UNIT: Field = {
  key: 'priceUnit', label: { en: 'Price is', ms: 'Harga ialah' },
  options: [
    o('job', 'per job', 'setiap kerja', /^(per job|job|setiap kerja|sekali)/i, 'C62'),
    o('hour', 'per hour', 'sejam', /(hour|jam)/i, 'HUR'),
    o('day', 'per day', 'sehari', /(day|hari)/i, 'DAY'),
    o('week', 'per week', 'seminggu', /(week|minggu)/i, 'WEE'),
    o('month', 'per month', 'sebulan', /(month|bulan)/i, 'MON'),
    o('session', 'per session', 'setiap sesi', /(session|sesi)/i, 'C62'),
    o('person', 'per person', 'seorang', /(person|pax|orang)/i, 'C62'),
    o('from', 'a starting price', 'harga permulaan', /^(from|starting|bermula|dari)/i),
  ],
  aliases: ['price unit', 'rate', 'kadar'],
};

export const KINDS: Kind[] = [
  {
    id: 'general', schema: 'Product', store: 'Store',
    name: { en: 'General products', ms: 'Produk umum' },
    about: { en: 'Things you sell: homeware, gifts, parts, anything.', ms: 'Barangan yang anda jual: perkakas rumah, hadiah, alat ganti, apa sahaja.' },
    fields: [
      brand, model, condition, colour,
      { key: 'material', label: { en: 'Material', ms: 'Bahan' }, aliases: ['material', 'bahan'] },
      { key: 'size', label: { en: 'Size', ms: 'Saiz' }, hint: { en: '30 × 20 × 10 cm', ms: '30 × 20 × 10 cm' }, aliases: ['size', 'saiz', 'dimensions', 'ukuran'] },
      { key: 'weight', label: { en: 'Weight', ms: 'Berat' }, type: 'number', unit: 'kg', aliases: ['weight', 'berat'] },
      warranty,
      { key: 'gtin', label: { en: 'Barcode (GTIN, EAN or UPC)', ms: 'Kod bar (GTIN, EAN atau UPC)' }, aliases: ['gtin', 'ean', 'upc', 'barcode', 'kod bar'] },
    ],
  },
  {
    id: 'vehicle', schema: ['Product', 'Car'], store: 'AutoDealer',
    name: { en: 'Cars and vehicles', ms: 'Kereta dan kenderaan' },
    about: { en: 'Cars, motorcycles, lorries: make, model, year, mileage and more.', ms: 'Kereta, motosikal, lori: buatan, model, tahun, jarak perjalanan dan lain-lain.' },
    fields: [
      { key: 'make', label: { en: 'Make', ms: 'Buatan' }, hint: { en: 'Toyota', ms: 'Toyota' }, fact: false, facet: true, aliases: ['make', 'brand', 'jenama', 'buatan', 'manufacturer'] },
      { key: 'model', label: { en: 'Model', ms: 'Model' }, hint: { en: 'Vios', ms: 'Vios' }, aliases: ['model'] },
      { key: 'variant', label: { en: 'Variant', ms: 'Varian' }, hint: { en: '1.5 G', ms: '1.5 G' }, aliases: ['variant', 'varian', 'trim', 'grade'] },
      { key: 'year', label: { en: 'Year', ms: 'Tahun' }, type: 'year', fact: true, facet: true, aliases: ['year', 'tahun', 'year made', 'manufactured', 'tahun dibuat', 'model year'] },
      { key: 'mileage', label: { en: 'Mileage', ms: 'Jarak perjalanan' }, type: 'number', unit: 'distance', fact: true, aliases: ['mileage', 'odometer', 'jarak perjalanan', 'jarak', 'km'] },
      {
        key: 'transmission', label: { en: 'Transmission', ms: 'Transmisi' }, fact: true, facet: true, aliases: ['transmission', 'transmisi', 'gearbox', 'gear'],
        options: [
          o('auto', 'Automatic', 'Automatik', /^(auto|at\b|automatik|cvt|dct|dsg|tiptronic)/i, 'AutomaticTransmission'),
          o('manual', 'Manual', 'Manual', /^(manual|mt\b)/i, 'ManualTransmission'),
        ],
      },
      {
        key: 'fuel', label: { en: 'Fuel', ms: 'Bahan api' }, fact: true, facet: true, aliases: ['fuel', 'fuel type', 'bahan api', 'minyak', 'enjin jenis'],
        options: [
          o('petrol', 'Petrol', 'Petrol', /^(petrol|gasoline|ron|minyak petrol)/i),
          o('diesel', 'Diesel', 'Diesel', /^diesel/i),
          o('hybrid', 'Hybrid', 'Hibrid', /^(hybrid|hibrid|hev|phev|plug)/i),
          o('electric', 'Electric', 'Elektrik', /^(electric|elektrik|ev\b|bev)/i),
        ],
      },
      { key: 'engine', label: { en: 'Engine', ms: 'Enjin' }, hint: { en: '1.5L or 1496 cc', ms: '1.5L atau 1496 cc' }, aliases: ['engine', 'enjin', 'engine capacity', 'kapasiti enjin', 'cc', 'displacement'] },
      {
        key: 'body', label: { en: 'Body type', ms: 'Jenis badan' }, facet: true, aliases: ['body', 'body type', 'jenis badan', 'type'],
        options: [
          o('sedan', 'Sedan', 'Sedan', /^sedan|saloon/i), o('hatchback', 'Hatchback', 'Hatchback', /^hatch/i), o('suv', 'SUV', 'SUV', /^(suv|crossover)/i),
          o('mpv', 'MPV', 'MPV', /^(mpv|minivan)/i), o('pickup', 'Pickup', 'Pikap', /^(pick|pikap|4x4)/i), o('coupe', 'Coupe', 'Kupe', /^(coupe|kupe)/i),
          o('convertible', 'Convertible', 'Boleh tukar', /^(convertible|cabrio|roadster)/i), o('wagon', 'Wagon', 'Wagon', /^(wagon|estate)/i),
          o('van', 'Van', 'Van', /^van/i), o('lorry', 'Lorry or truck', 'Lori', /^(lorry|lori|truck|trak)/i), o('motorcycle', 'Motorcycle', 'Motosikal', /^(motor|bike|scooter|skuter)/i),
        ],
      },
      { key: 'colour', label: { en: 'Colour', ms: 'Warna' }, aliases: ['colour', 'color', 'warna', 'exterior colour'] },
      {
        key: 'condition', label: { en: 'Condition', ms: 'Keadaan' }, fact: true, facet: true, aliases: ['condition', 'keadaan', 'status'],
        options: [
          o('new', 'New', 'Baharu', /^(new|baru|baharu|brand new)/i, 'NewCondition'),
          o('recond', 'Recond (imported, used)', 'Recond (import, terpakai)', /^(recon|reco?nd|import|japan|uk spec)/i, 'UsedCondition'),
          o('used', 'Used', 'Terpakai', /^(used|second|2nd|terpakai|pre-?owned)/i, 'UsedCondition'),
        ],
      },
      { key: 'seats', label: { en: 'Seats', ms: 'Tempat duduk' }, type: 'number', aliases: ['seats', 'seating', 'tempat duduk', 'seater'] },
      {
        key: 'drive', label: { en: 'Drive', ms: 'Pacuan' }, aliases: ['drive', 'drivetrain', 'pacuan', 'wheel drive'],
        options: [
          o('fwd', 'Front-wheel drive', 'Pacuan roda hadapan', /^(fwd|front)/i, 'FrontWheelDriveConfiguration'),
          o('rwd', 'Rear-wheel drive', 'Pacuan roda belakang', /^(rwd|rear)/i, 'RearWheelDriveConfiguration'),
          o('awd', 'All-wheel drive', 'Pacuan semua roda', /^(awd|all|4matic|quattro|xdrive)/i, 'AllWheelDriveConfiguration'),
          o('4wd', 'Four-wheel drive', 'Pacuan empat roda', /^(4wd|4x4|four)/i, 'FourWheelDriveConfiguration'),
        ],
      },
      { key: 'owners', label: { en: 'Previous owners', ms: 'Pemilik terdahulu' }, type: 'number', aliases: ['owners', 'previous owners', 'pemilik', 'owner'] },
    ],
  },
  {
    id: 'electronics', schema: 'Product', store: 'ElectronicsStore',
    name: { en: 'Laptops, phones and electronics', ms: 'Komputer riba, telefon dan elektronik' },
    about: { en: 'Brand, model, processor, memory, storage, screen and condition.', ms: 'Jenama, model, pemproses, memori, storan, skrin dan keadaan.' },
    fields: [
      brand, model,
      { key: 'processor', label: { en: 'Processor', ms: 'Pemproses' }, hint: { en: 'Intel Core i5-1235U', ms: 'Intel Core i5-1235U' }, fact: true, aliases: ['processor', 'pemproses', 'cpu', 'chip', 'chipset'] },
      { key: 'ram', label: { en: 'Memory (RAM)', ms: 'Memori (RAM)' }, hint: { en: '16 GB', ms: '16 GB' }, fact: true, facet: true, aliases: ['ram', 'memory', 'memori'] },
      { key: 'storage', label: { en: 'Storage', ms: 'Storan' }, hint: { en: '512 GB SSD', ms: '512 GB SSD' }, fact: true, facet: true, aliases: ['storage', 'storan', 'ssd', 'hdd', 'rom', 'capacity'] },
      { key: 'screen', label: { en: 'Screen', ms: 'Skrin' }, hint: { en: '14 inch, 1920 × 1080', ms: '14 inci, 1920 × 1080' }, aliases: ['screen', 'skrin', 'display', 'screen size', 'paparan'] },
      { key: 'graphics', label: { en: 'Graphics', ms: 'Grafik' }, aliases: ['graphics', 'gpu', 'grafik', 'graphic card'] },
      { key: 'os', label: { en: 'Operating system', ms: 'Sistem pengendalian' }, aliases: ['os', 'operating system', 'sistem pengendalian', 'software'] },
      { key: 'battery', label: { en: 'Battery', ms: 'Bateri' }, hint: { en: '90 % health', ms: 'Kesihatan 90 %' }, aliases: ['battery', 'bateri', 'battery health'] },
      condition, colour, warranty,
      { key: 'gtin', label: { en: 'Barcode (GTIN, EAN or UPC)', ms: 'Kod bar (GTIN, EAN atau UPC)' }, aliases: ['gtin', 'ean', 'upc', 'barcode'] },
    ],
  },
  {
    id: 'fashion', schema: 'Product', store: 'ClothingStore',
    name: { en: 'Clothing and accessories', ms: 'Pakaian dan aksesori' },
    about: { en: 'Brand, size, colour, material and who it is for.', ms: 'Jenama, saiz, warna, bahan dan untuk siapa.' },
    fields: [
      brand,
      { key: 'size', label: { en: 'Size', ms: 'Saiz' }, hint: { en: 'S, M, L or 42', ms: 'S, M, L atau 42' }, fact: true, aliases: ['size', 'sizes', 'saiz'] },
      colour,
      { key: 'material', label: { en: 'Material', ms: 'Bahan' }, hint: { en: 'Cotton', ms: 'Kapas' }, fact: true, aliases: ['material', 'fabric', 'bahan', 'kain'] },
      {
        key: 'gender', label: { en: 'For', ms: 'Untuk' }, facet: true, aliases: ['gender', 'for', 'untuk', 'jantina'],
        options: [
          o('women', 'Women', 'Wanita', /^(women|woman|ladies|female|wanita|perempuan)/i, 'female'),
          o('men', 'Men', 'Lelaki', /^(men|man|male|lelaki)/i, 'male'),
          o('unisex', 'Everyone', 'Semua', /^(unisex|all|everyone|semua)/i, 'unisex'),
          o('kids', 'Children', 'Kanak-kanak', /^(kid|child|baby|kanak|bayi)/i),
        ],
      },
      { ...condition, fact: false },
      { key: 'care', label: { en: 'Care', ms: 'Penjagaan' }, hint: { en: 'Machine wash cold', ms: 'Basuh mesin air sejuk' }, aliases: ['care', 'washing', 'penjagaan'] },
    ],
  },
  {
    id: 'food', schema: 'Product', store: 'FoodEstablishment',
    name: { en: 'Food and drinks', ms: 'Makanan dan minuman' },
    about: { en: 'Cakes, meals, frozen food, groceries: portion, halal status, ingredients.', ms: 'Kek, hidangan, makanan sejuk beku, barangan runcit: saiz hidangan, status halal, bahan.' },
    fields: [
      {
        key: 'halal', label: { en: 'Halal', ms: 'Halal' }, fact: true, facet: true, aliases: ['halal', 'halal status', 'status halal'],
        options: [
          o('certified', 'Halal certified', 'Disahkan halal', /^(certified|jakim|disahkan|sijil)/i, 'HalalDiet'),
          o('muslim', 'Muslim-owned, halal ingredients', 'Milik Muslim, bahan halal', /^(muslim|halal ingredient|bahan halal)/i, 'HalalDiet'),
          o('no', 'Not halal', 'Tidak halal', /^(no|not|non|tidak)/i),
        ],
      },
      { key: 'portion', label: { en: 'Portion or size', ms: 'Saiz hidangan' }, hint: { en: 'Serves 4, or 1 kg', ms: 'Untuk 4 orang, atau 1 kg' }, fact: true, aliases: ['portion', 'serves', 'serving', 'size', 'saiz', 'hidangan', 'weight', 'berat'] },
      { key: 'ingredients', label: { en: 'Ingredients', ms: 'Bahan-bahan' }, aliases: ['ingredients', 'bahan', 'bahan-bahan'] },
      { key: 'allergens', label: { en: 'Contains', ms: 'Mengandungi' }, hint: { en: 'Nuts, milk, egg', ms: 'Kacang, susu, telur' }, aliases: ['allergens', 'allergy', 'contains', 'alahan', 'mengandungi'] },
      { key: 'diet', label: { en: 'Suitable for', ms: 'Sesuai untuk' }, hint: { en: 'Vegetarian', ms: 'Vegetarian' }, aliases: ['diet', 'suitable for', 'vegetarian', 'vegan'] },
      { key: 'keeps', label: { en: 'Keeps for', ms: 'Tahan selama' }, hint: { en: '3 days in the fridge', ms: '3 hari dalam peti sejuk' }, aliases: ['shelf life', 'keeps', 'best before', 'tahan', 'storage'] },
      { key: 'order', label: { en: 'Order ahead', ms: 'Tempah awal' }, hint: { en: '2 days before', ms: '2 hari sebelum' }, aliases: ['order', 'pre-order', 'tempahan', 'tempah'] },
    ],
  },
  {
    id: 'property', schema: 'Product', store: 'RealEstateAgent',
    name: { en: 'Property', ms: 'Hartanah' },
    about: { en: 'Houses, apartments, shops and land, for sale or for rent.', ms: 'Rumah, pangsapuri, kedai dan tanah, untuk dijual atau disewa.' },
    fields: [
      {
        key: 'listing', label: { en: 'For', ms: 'Untuk' }, fact: true, facet: true, aliases: ['listing', 'for', 'untuk', 'sale or rent', 'jual atau sewa'],
        options: [o('sale', 'Sale', 'Dijual', /^(sale|sell|jual|dijual)/i), o('rent', 'Rent', 'Disewa', /^(rent|lease|sewa|disewa)/i)],
      },
      {
        key: 'propertyType', label: { en: 'Property type', ms: 'Jenis hartanah' }, fact: true, facet: true, aliases: ['property type', 'type', 'jenis', 'jenis hartanah'],
        options: [
          o('terrace', 'Terrace house', 'Rumah teres', /^(terrace|teres|link)/i, 'House'), o('semid', 'Semi-detached', 'Berkembar', /^(semi|berkembar)/i, 'House'),
          o('bungalow', 'Bungalow', 'Banglo', /^(bungalow|banglo|detached)/i, 'House'), o('house', 'House', 'Rumah', /^(house|rumah)/i, 'House'),
          o('condo', 'Condominium', 'Kondominium', /^(condo|kondo)/i, 'Apartment'), o('apartment', 'Apartment or flat', 'Pangsapuri', /^(apartment|flat|pangsapuri|serviced)/i, 'Apartment'),
          o('townhouse', 'Townhouse', 'Rumah bandar', /^(town)/i, 'House'), o('room', 'Room', 'Bilik', /^(room|bilik)/i, 'Room'),
          o('shop', 'Shop or office', 'Kedai atau pejabat', /^(shop|office|kedai|pejabat|commercial)/i), o('land', 'Land', 'Tanah', /^(land|tanah|lot)/i),
          o('factory', 'Factory or warehouse', 'Kilang atau gudang', /^(factory|warehouse|kilang|gudang)/i),
        ],
      },
      { key: 'location', label: { en: 'Location', ms: 'Lokasi' }, hint: { en: 'Kota Bharu, Kelantan', ms: 'Kota Bharu, Kelantan' }, fact: true, facet: true, aliases: ['location', 'lokasi', 'area', 'kawasan', 'address', 'alamat'] },
      { key: 'builtUp', label: { en: 'Built-up area', ms: 'Keluasan binaan' }, type: 'number', unit: 'area', fact: true, aliases: ['built-up', 'built up', 'built-up area', 'floor area', 'keluasan', 'keluasan binaan', 'size'] },
      { key: 'land', label: { en: 'Land area', ms: 'Keluasan tanah' }, type: 'number', unit: 'area', aliases: ['land', 'land area', 'land size', 'keluasan tanah'] },
      { key: 'bedrooms', label: { en: 'Bedrooms', ms: 'Bilik tidur' }, type: 'number', fact: true, facet: true, aliases: ['bedrooms', 'bedroom', 'rooms', 'bilik tidur', 'bilik'] },
      { key: 'bathrooms', label: { en: 'Bathrooms', ms: 'Bilik air' }, type: 'number', fact: true, aliases: ['bathrooms', 'bathroom', 'bilik air', 'bilik mandi'] },
      {
        key: 'tenure', label: { en: 'Tenure', ms: 'Pegangan' }, facet: true, aliases: ['tenure', 'pegangan', 'title'],
        options: [o('freehold', 'Freehold', 'Pegangan bebas', /^(free|bebas)/i), o('leasehold', 'Leasehold', 'Pajakan', /^(lease|pajak)/i), o('malay', 'Malay reserve', 'Rizab Melayu', /(malay|melayu|bumi)/i)],
      },
      {
        key: 'furnishing', label: { en: 'Furnishing', ms: 'Perabot' }, aliases: ['furnishing', 'furnished', 'perabot'],
        options: [o('full', 'Fully furnished', 'Berperabot penuh', /^(full|penuh)/i), o('partial', 'Partly furnished', 'Separa berperabot', /^(part|semi|separa)/i), o('none', 'Unfurnished', 'Tanpa perabot', /^(un|no|tanpa|kosong)/i)],
      },
      { ...PRICE_UNIT, label: { en: 'Price is', ms: 'Harga ialah' } },
    ],
  },
  {
    id: 'service', schema: 'Service', store: 'ProfessionalService',
    name: { en: 'Services', ms: 'Perkhidmatan' },
    about: { en: 'Repairs, cleaning, beauty, lessons, events: what you do, where and for how much.', ms: 'Pembaikan, pembersihan, kecantikan, kelas, majlis: apa yang anda buat, di mana dan berapa harganya.' },
    fields: [
      { key: 'serviceType', label: { en: 'Type of service', ms: 'Jenis perkhidmatan' }, hint: { en: 'Aircond servicing', ms: 'Servis penghawa dingin' }, aliases: ['service', 'type', 'jenis', 'service type'] },
      { ...PRICE_UNIT, fact: true },
      { key: 'area', label: { en: 'Area covered', ms: 'Kawasan liputan' }, hint: { en: 'Kota Bharu and nearby', ms: 'Kota Bharu dan sekitar' }, fact: true, facet: true, aliases: ['area', 'area covered', 'coverage', 'kawasan', 'location', 'lokasi'] },
      { key: 'duration', label: { en: 'Takes about', ms: 'Mengambil masa' }, hint: { en: '2 hours', ms: '2 jam' }, fact: true, aliases: ['duration', 'time', 'tempoh', 'masa'] },
      { key: 'includes', label: { en: 'Includes', ms: 'Termasuk' }, aliases: ['includes', 'included', 'termasuk', 'inclusive'] },
      { key: 'booking', label: { en: 'How to book', ms: 'Cara menempah' }, hint: { en: 'Appointment only', ms: 'Temu janji sahaja' }, aliases: ['booking', 'appointment', 'tempahan', 'temu janji'] },
      { key: 'warranty', label: { en: 'Guarantee', ms: 'Jaminan' }, aliases: ['warranty', 'guarantee', 'jaminan', 'waranti'] },
    ],
  },
  {
    id: 'rental', schema: 'Product', store: 'Store',
    name: { en: 'Rentals', ms: 'Sewaan' },
    about: { en: 'Cars, equipment, venues or costumes you rent out by the hour, day or month.', ms: 'Kereta, peralatan, dewan atau pakaian yang anda sewakan mengikut jam, hari atau bulan.' },
    fields: [
      { ...PRICE_UNIT, fact: true, options: PRICE_UNIT.options!.filter((x) => x.v !== 'job' && x.v !== 'person') },
      { key: 'minimum', label: { en: 'Minimum rental', ms: 'Sewa minimum' }, hint: { en: '2 days', ms: '2 hari' }, fact: true, aliases: ['minimum', 'min', 'minimum rental', 'sewa minimum'] },
      { key: 'deposit', label: { en: 'Deposit', ms: 'Deposit' }, hint: { en: 'RM 200, refundable', ms: 'RM 200, dikembalikan' }, fact: true, aliases: ['deposit', 'cagaran'] },
      { key: 'includes', label: { en: 'Includes', ms: 'Termasuk' }, aliases: ['includes', 'included', 'termasuk'] },
      { key: 'area', label: { en: 'Pick-up or delivery', ms: 'Ambil atau hantar' }, hint: { en: 'Delivery around Kota Bharu', ms: 'Hantar sekitar Kota Bharu' }, aliases: ['pickup', 'pick-up', 'delivery', 'area', 'lokasi', 'location'] },
      brand, model, condition,
    ],
  },
];

export const KIND_IDS = KINDS.map((k) => k.id);
export const isKind = (v: unknown): v is KindId => typeof v === 'string' && (KIND_IDS as string[]).includes(v);
export const kindById = (id: string | null | undefined): Kind => KINDS.find((k) => k.id === id) ?? KINDS[0];

/** The type a listing uses: its own, else its category's, else the store's usual one. */
export function kindOf(p: { kind?: string | null; category_kind?: string | null }, storeDefault: string): Kind {
  return kindById(isKind(p.kind) ? p.kind : isKind(p.category_kind) ? p.category_kind : storeDefault);
}

/** The usual type for a store, guessed from what it calls its items (template 1.6 and older). */
export function kindForWording(itemSingular: string): KindId {
  const w = itemSingular.toLowerCase();
  if (/^(car|vehicle|motor|kereta|kenderaan|lorry|bike)/.test(w)) return 'vehicle';
  if (/^(propert|house|home|unit|hartanah|rumah)/.test(w)) return 'property';
  if (/^(service|perkhidmatan|package|pakej)/.test(w)) return 'service';
  if (/^(laptop|phone|gadget|device|computer|komputer|telefon)/.test(w)) return 'electronics';
  if (/^(rental|sewa)/.test(w)) return 'rental';
  return 'general';
}

export const parseAttrs = (json: string | null | undefined): Record<string, string> => {
  try {
    const v = JSON.parse(json || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'string' && x.trim()).map(([k, x]) => [k, (x as string).trim()])) : {};
  } catch {
    return {};
  }
};

/** The option a value means, if any ("AT" → Automatic). */
export function canon(f: Field, value: string): FieldOption | null {
  if (!f.options || !value) return null;
  const v = value.trim();
  return f.options.find((x) => x.v === v.toLowerCase() || x.en.toLowerCase() === v.toLowerCase() || x.ms.toLowerCase() === v.toLowerCase())
    ?? f.options.find((x) => x.match?.test(v))
    ?? null;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The field a specification label stands for. */
export function fieldForLabel(kind: Kind, label: string): Field | null {
  const l = norm(label);
  if (!l) return null;
  return kind.fields.find((f) => norm(f.label.en) === l || norm(f.label.ms) === l || f.key.toLowerCase() === l || (f.aliases ?? []).includes(l)) ?? null;
}

/**
 * Splits free specification lines into the type's fields and what is left. Used to fill the fields
 * of listings written before types existed ("Year: 2021" becomes the Year field), without losing text.
 */
export function splitSpecs(kind: Kind, attrs: Record<string, string>, specs: [string, string][]) {
  const out = { ...attrs };
  const rest: [string, string][] = [];
  for (const [k, v] of specs) {
    const f = fieldForLabel(kind, k);
    if (f && v && !out[f.key]) out[f.key] = v;
    else rest.push([k, v]);
  }
  return { attrs: out, specs: rest };
}

/** Units for the store's country: miles in the US and UK, square feet where property is sold in it. */
export const DISTANCE_MILES = ['US', 'GB', 'LR', 'MM'];
export const AREA_SQFT = ['MY', 'SG', 'US', 'GB', 'IN', 'PK', 'BD', 'HK', 'CA', 'LK', 'BN'];

export type UnitPrefs = { distanceUnit: 'km' | 'mi'; areaUnit: 'sqft' | 'm2' };
const UNIT_TEXT: Record<string, string> = { km: 'km', mi: 'mi', sqft: 'sq ft', m2: 'm²', cc: 'cc', kg: 'kg' };

/** Number in a value ("36,100 km" → 36100), or null. */
export function numberIn(value: string): number | null {
  const m = value.replace(/(\d)[,\s](?=\d{3}\b)/g, '$1').match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

export function unitOf(f: Field, u: UnitPrefs): string {
  if (f.unit === 'distance') return u.distanceUnit;
  if (f.unit === 'area') return u.areaUnit;
  return f.unit ?? '';
}

/** A value as shown to people: option labels in the page language, plain numbers with their unit. */
export function display(f: Field, value: string, lang: Lang, u: UnitPrefs, locale: string): string {
  // A suggested value typed as offered ("Automatic") shows in the page language; other wording stays as written.
  const opt = canon(f, value);
  if (opt && [norm(opt.en), norm(opt.ms), opt.v].includes(norm(value))) return opt[lang];
  if ((f.type === 'number') && /^\s*[\d.,\s]+\s*$/.test(value)) {
    const n = numberIn(value);
    const unit = unitOf(f, u);
    if (n !== null) return `${n.toLocaleString(locale)}${unit ? ` ${UNIT_TEXT[unit] ?? unit}` : ''}`;
  }
  return value;
}

export type Fact = { key: string; label: string; value: string };

/** The listing's filled fields in form order, ready to show. */
export function facts(kind: Kind, attrs: Record<string, string>, lang: Lang, u: UnitPrefs, locale: string, onlyKey = false): Fact[] {
  return kind.fields
    .filter((f) => attrs[f.key] && (!onlyKey || f.fact) && f.key !== 'priceUnit')
    .map((f) => ({ key: f.key, label: f.label[lang], value: display(f, attrs[f.key], lang, u, locale) }));
}

/** Words after the price: "/ month", "per job"; or "from" before it. */
export function priceUnit(kind: Kind, attrs: Record<string, string>, lang: Lang): { before: string; after: string } {
  const f = kind.fields.find((x) => x.key === 'priceUnit');
  const opt = f && attrs.priceUnit ? canon(f, attrs.priceUnit) : null;
  if (!opt) return { before: '', after: '' };
  if (opt.v === 'from') return { before: lang === 'ms' ? 'Dari' : 'From', after: '' };
  return { before: '', after: opt[lang] };
}

/**
 * Filter values of a listing: the same thing however it was typed ("Auto", "AT", "Automatik" → "auto";
 * "toyota " → "toyota"; "2,021" → "2021"). Stored in products.facets so filters are plain SQL.
 */
export function facetValues(kind: Kind, attrs: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of kind.fields) {
    const v = attrs[f.key];
    if (!f.facet || !v) continue;
    const opt = canon(f, v);
    if (opt) out[f.key] = opt.v;
    else if (f.type === 'year') { const m = /\b(19|20)\d\d\b/.exec(v); if (m) out[f.key] = m[0]; }
    else if (f.type === 'number') { const n = numberIn(v); if (n !== null) out[f.key] = String(Math.round(n)); }
    else { const k = norm(v).slice(0, 60); if (k) out[f.key] = k; }
  }
  return out;
}

/** The label of a detail key in any type (for moving details a new type lacks back into specifications). */
export function anyFieldLabel(key: string, lang: Lang): string {
  for (const k of KINDS) { const f = k.fields.find((x) => x.key === key); if (f) return f.label[lang]; }
  return key;
}

/**
 * A listing brought in line with its type: matching specification lines become detail fields, details
 * the type has no field for go back to the specifications (nothing is lost), and filter values are set.
 */
export function conform(kind: Kind, attrs: Record<string, string>, specs: [string, string][], lang: Lang) {
  const keep: Record<string, string> = {};
  const moved: [string, string][] = [];
  for (const [k, v] of Object.entries(attrs)) {
    if (kind.fields.some((f) => f.key === k)) keep[k] = v;
    else moved.push([anyFieldLabel(k, lang), v]);
  }
  const split = splitSpecs(kind, keep, [...specs, ...moved]);
  return { attrs: split.attrs, specs: split.specs, facets: facetValues(kind, split.attrs) };
}
