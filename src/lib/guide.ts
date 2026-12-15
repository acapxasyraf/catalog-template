/**
 * The admin guide: the first-login tour and the help articles, in English and Malay.
 *
 * Kept here rather than in i18n-ms.json because these are long texts written for both languages
 * at once. {one}, {many}, {One} and {Many} become the store's own words (“car”, “kereta”…).
 */
import type { Lang } from './i18n';

export type L = Record<Lang, string>;

export type TourStep = {
  id: string;
  /** The admin page the step is on. The tour goes there before showing the step. */
  page: string;
  /** CSS selectors, first visible match wins. None, or none visible: the step shows in the middle. */
  target?: string[];
  /** The owner taps the highlighted link to go on (it leads to the next step's page). */
  click?: boolean;
  /** Only when the store is connected to a hub. */
  hub?: boolean;
  title: L;
  text: L;
};

export const TOUR: TourStep[] = [
  {
    id: 'welcome', page: '/admin',
    title: { en: 'Welcome to your store admin', ms: 'Selamat datang ke admin kedai anda' },
    text: {
      en: 'This short tour shows where everything is. It takes about two minutes, and you only need to do it once.',
      ms: 'Lawatan ringkas ini menunjukkan di mana semuanya berada. Ia mengambil masa kira-kira dua minit, dan anda hanya perlu melakukannya sekali.',
    },
  },
  {
    id: 'enquiries', page: '/admin', target: ['[data-tour="enquiries"]'],
    title: { en: 'Enquiries', ms: 'Pertanyaan' },
    text: {
      en: 'Every time a customer taps WhatsApp, Call, SMS or Email on one of your {many}, it is counted here, with the {many} people ask about most.',
      ms: 'Setiap kali pelanggan menekan WhatsApp, Panggil, SMS atau E-mel pada {one} anda, ia dikira di sini, bersama {many} yang paling banyak ditanya.',
    },
  },
  {
    id: 'visits', page: '/admin', target: ['[data-tour="visits"]'],
    title: { en: 'Visits', ms: 'Lawatan' },
    text: {
      en: 'How many people looked at your store each day, and your most viewed {many}. Your own visits while logged in are not counted.',
      ms: 'Berapa ramai orang melihat kedai anda setiap hari, dan {many} yang paling banyak dilihat. Lawatan anda sendiri semasa log masuk tidak dikira.',
    },
  },
  {
    id: 'nav-products', page: '/admin', target: ['[data-tour="nav-products"]'], click: true,
    title: { en: 'Your {many}', ms: '{Many} anda' },
    text: { en: 'Tap {Many} in the menu to see everything you have listed.', ms: 'Tekan {Many} dalam menu untuk melihat semua yang anda senaraikan.' },
  },
  {
    id: 'add', page: '/admin/products', target: ['.admin-actions a[href="/admin/products/new"]'],
    title: { en: 'Add a {one}', ms: 'Tambah {one}' },
    text: {
      en: 'Start here to list something new: name, price, photos and details. Photos are made smaller on your phone before they upload, so they open fast.',
      ms: 'Mula di sini untuk menyenaraikan sesuatu yang baharu: nama, harga, foto dan butiran. Foto dikecilkan dalam telefon anda sebelum dimuat naik, jadi ia cepat dibuka.',
    },
  },
  {
    id: 'list', page: '/admin/products', target: ['.ptable', '.admin-filter'],
    title: { en: 'Find and change', ms: 'Cari dan ubah' },
    text: {
      en: 'Search or filter, then tap a {one} to edit it. Tick several to show, hide, feature, change availability or delete them together.',
      ms: 'Cari atau tapis, kemudian tekan {one} untuk menyuntingnya. Tandakan beberapa untuk papar, sembunyi, tonjolkan, tukar ketersediaan atau padam sekali gus.',
    },
  },
  {
    id: 'nav-enquiries', page: '/admin/products', target: ['[data-tour="nav-enquiries"]'], click: true,
    title: { en: 'Enquiries inbox', ms: 'Peti pertanyaan' },
    text: { en: 'Tap Enquiries in the menu. The number beside it shows how many are new.', ms: 'Tekan Pertanyaan dalam menu. Nombor di sebelahnya menunjukkan berapa yang baharu.' },
  },
  {
    id: 'inbox', page: '/admin/enquiries', target: ['.inbox', '.admin-filter'],
    title: { en: 'Follow up every enquiry', ms: 'Susuli setiap pertanyaan' },
    text: {
      en: 'Each tap is listed with the {one} and the time. Mark it handled once you have replied, and keep a note of what was agreed.',
      ms: 'Setiap tekanan disenaraikan bersama {one} dan masanya. Tandakan selesai selepas anda membalas, dan simpan nota tentang apa yang dipersetujui.',
    },
  },
  {
    id: 'nav-settings', page: '/admin/enquiries', target: ['[data-tour="nav-settings"]'], click: true,
    title: { en: 'Store settings', ms: 'Tetapan kedai' },
    text: { en: 'Tap Store settings in the menu.', ms: 'Tekan Tetapan kedai dalam menu.' },
  },
  {
    id: 'contact', page: '/admin/settings', target: ['#contact'],
    title: { en: 'How customers reach you', ms: 'Cara pelanggan menghubungi anda' },
    text: {
      en: 'Check your WhatsApp number and phone here. These are the buttons customers tap on every {one}, so make sure they are right. Store name, logo and languages are on this page too.',
      ms: 'Semak nombor WhatsApp dan telefon anda di sini. Inilah butang yang pelanggan tekan pada setiap {one}, jadi pastikan ia betul. Nama kedai, logo dan bahasa juga ada di halaman ini.',
    },
  },
  {
    id: 'presets', page: '/admin/appearance', target: ['.look-presets'],
    title: { en: 'Make it look like yours', ms: 'Jadikan ia milik anda' },
    text: {
      en: 'Appearance changes the colours, fonts and layout. Pick a style to start, then change any part of it.',
      ms: 'Rupa kedai mengubah warna, fon dan susun atur. Pilih satu gaya untuk bermula, kemudian ubah mana-mana bahagiannya.',
    },
  },
  {
    id: 'preview', page: '/admin/appearance', target: ['.look-preview'],
    title: { en: 'See it before customers do', ms: 'Lihat dahulu sebelum pelanggan' },
    text: {
      en: 'The preview changes as you choose. Customers see nothing new until you press Save appearance.',
      ms: 'Pratonton berubah semasa anda memilih. Pelanggan tidak nampak apa-apa yang baharu sehingga anda tekan Simpan rupa kedai.',
    },
  },
  {
    id: 'texts', page: '/admin/texts', target: ['.texts-filter'],
    title: { en: 'Your own words', ms: 'Perkataan anda sendiri' },
    text: {
      en: 'Change any text customers see, such as buttons and headings, in English and Malay. An empty box keeps the standard text.',
      ms: 'Ubah mana-mana teks yang pelanggan lihat, seperti butang dan tajuk, dalam bahasa Inggeris dan Melayu. Kotak yang kosong mengekalkan teks asal.',
    },
  },
  {
    id: 'password', page: '/admin/account', target: ['[data-tour="password"]'],
    title: { en: 'Keep your account safe', ms: 'Jaga keselamatan akaun anda' },
    text: {
      en: 'Change your password here. If you ever forget it, use “Forgot password?” on the login page.',
      ms: 'Tukar kata laluan anda di sini. Jika anda terlupa, gunakan “Lupa kata laluan?” di halaman log masuk.',
    },
  },
  {
    id: 'support', page: '/admin/account', target: ['#support'], hub: true,
    title: { en: 'Help when you need it', ms: 'Bantuan bila diperlukan' },
    text: {
      en: 'The person who looks after your website can sign in to help you. You always see when they did, and you can switch it off here.',
      ms: 'Orang yang menjaga laman web anda boleh log masuk untuk membantu anda. Anda sentiasa nampak bila mereka berbuat demikian, dan anda boleh mematikannya di sini.',
    },
  },
  {
    id: 'activity', page: '/admin/account', target: ['[data-tour="activity"]'],
    title: { en: 'Everything that happened', ms: 'Semua yang berlaku' },
    text: { en: 'Logins, changes and enquiries are listed here, newest first.', ms: 'Log masuk, perubahan dan pertanyaan disenaraikan di sini, yang terbaru dahulu.' },
  },
  {
    id: 'guide', page: '/admin/guide', target: ['[data-tour="guide-search"]'],
    title: { en: 'The guide is always here', ms: 'Panduan sentiasa ada' },
    text: {
      en: 'Search for any task, such as “photos” or “WhatsApp”. Open it from Guide in the menu, or Help at the top of every page.',
      ms: 'Cari apa-apa tugasan, seperti “foto” atau “WhatsApp”. Bukanya dari Panduan dalam menu, atau Bantuan di bahagian atas setiap halaman.',
    },
  },
  {
    id: 'done', page: '/admin/guide',
    title: { en: 'You’re ready', ms: 'Anda sudah sedia' },
    text: {
      en: 'That’s the tour. A good first step is to check your store settings, then add or update a {one}. You can take the tour again from this guide.',
      ms: 'Itu sahaja lawatannya. Langkah pertama yang baik ialah menyemak tetapan kedai, kemudian menambah atau mengemas kini {one}. Anda boleh ikuti lawatan ini semula dari panduan ini.',
    },
  },
];

/** A salesperson's first-login tour (template 1.8): all on their overview. */
export const SALES_TOUR: TourStep[] = [
  {
    id: 'sales-welcome', page: '/admin',
    title: { en: 'Welcome to the sales team', ms: 'Selamat datang ke pasukan jualan' },
    text: {
      en: 'Here you find your own link and the stock you can share with buyers. Three quick steps.',
      ms: 'Di sini anda dapati pautan anda sendiri dan stok yang boleh anda kongsi dengan pembeli. Tiga langkah ringkas.',
    },
  },
  {
    id: 'sales-link', page: '/admin', target: ['[data-tour="rep-link"]'],
    title: { en: 'Your link', ms: 'Pautan anda' },
    text: {
      en: 'Buyers who open your link reach you on WhatsApp and by phone for 30 days, and their enquiries count as yours. Share it, or let a buyer scan the QR code.',
      ms: 'Pembeli yang membuka pautan anda akan menghubungi anda melalui WhatsApp dan telefon selama 30 hari, dan pertanyaan mereka dikira sebagai milik anda. Kongsikannya, atau biar pembeli mengimbas kod QR.',
    },
  },
  {
    id: 'sales-share', page: '/admin', target: ['[data-tour="rep-stock"]'],
    title: { en: 'Share a {one}', ms: 'Kongsi {one}' },
    text: {
      en: 'Share opens WhatsApp with the {one}, its price and your link, ready to send. Stock in the menu has everything you can see.',
      ms: 'Kongsi membuka WhatsApp dengan {one} itu, harganya dan pautan anda, sedia untuk dihantar. Stok dalam menu ada semua yang boleh anda lihat.',
    },
  },
  {
    id: 'sales-done', page: '/admin',
    title: { en: 'You’re ready', ms: 'Anda sudah sedia' },
    text: {
      en: 'Buyers who contact you are listed under Leads, where you can keep notes. Help is under Guide in the menu.',
      ms: 'Pembeli yang menghubungi anda disenaraikan di bawah Prospek, di mana anda boleh menyimpan nota. Bantuan ada di bawah Panduan dalam menu.',
    },
  },
];

/** The steps this admin shows: the support step only when it is connected to a hub; salespeople get their own. */
export const tourSteps = (hub: boolean, sales = false) => (sales ? SALES_TOUR : TOUR.filter((st) => hub || !st.hub));

/** Puts the store's own words into a guide text. */
export const fill = (text: string, w: Record<string, string>) => text.replace(/\{(one|many|One|Many)\}/g, (_, k: string) => w[k] ?? k);

export type Block = { p: L } | { steps: L[] } | { tip: L };
/** for: who sees the article (default the owner); team: only when the sales team is on. */
export type Article = { id: string; title: L; summary: L; body: Block[]; for?: 'owner' | 'sales'; team?: boolean; reviews?: boolean; assistant?: boolean };

export const ARTICLES: Article[] = [
  {
    id: 'start',
    title: { en: 'Getting started', ms: 'Bermula' },
    summary: { en: 'What each part of the admin is for, and what to do first.', ms: 'Fungsi setiap bahagian admin, dan apa yang perlu dibuat dahulu.' },
    body: [
      { p: { en: 'Your store has two sides: the store customers see, and this admin where you manage it. Changes you save here show in the store straight away.', ms: 'Kedai anda ada dua bahagian: kedai yang pelanggan lihat, dan admin ini tempat anda menguruskannya. Perubahan yang anda simpan di sini terus dipaparkan di kedai.' } },
      { steps: [
        { en: 'Store settings: check your store name, logo, WhatsApp number and phone.', ms: 'Tetapan kedai: semak nama kedai, logo, nombor WhatsApp dan telefon anda.' },
        { en: 'Appearance: choose a style, colours and fonts.', ms: 'Rupa kedai: pilih gaya, warna dan fon.' },
        { en: '{Many}: add your {many} with good photos and a clear price.', ms: '{Many}: tambah {many} anda dengan foto yang baik dan harga yang jelas.' },
        { en: 'Open your store (View store in the menu) and try it the way a customer would.', ms: 'Buka kedai anda (Lihat kedai dalam menu) dan cuba seperti seorang pelanggan.' },
      ] },
      { tip: { en: 'On your phone, open the admin in your browser and use “Add to Home Screen” to keep it one tap away.', ms: 'Dalam telefon, buka admin dalam pelayar dan gunakan “Tambah ke Skrin Utama” supaya ia hanya satu tekan sahaja.' } },
    ],
  },
  {
    id: 'listings',
    title: { en: 'Adding and editing {many}', ms: 'Menambah dan menyunting {many}' },
    summary: { en: 'Name, price, photos, details, and showing or hiding a {one}.', ms: 'Nama, harga, foto, butiran, dan memapar atau menyembunyikan {one}.' },
    body: [
      { steps: [
        { en: 'Go to {Many} and tap Add {one}.', ms: 'Pergi ke {Many} dan tekan Tambah {one}.' },
        { en: 'Write the name and a short summary. The summary shows under the name and in search results.', ms: 'Tulis nama dan ringkasan pendek. Ringkasan dipaparkan di bawah nama dan dalam hasil carian.' },
        { en: 'Enter the price. Leave it empty to show “price on request”. “Was” shows an old price crossed out.', ms: 'Masukkan harga. Biarkan kosong untuk memaparkan “harga atas permintaan”. “Harga asal” memaparkan harga lama yang dipotong.' },
        { en: 'Add photos. The first photo is the main one; tap Main photo on another to change it.', ms: 'Tambah foto. Foto pertama ialah foto utama; tekan Foto utama pada foto lain untuk menukarnya.' },
        { en: 'Fill in the Details: the fields follow the type of listing (make, year and mileage for a car; processor and RAM for a laptop). Anything else goes in Other specifications, one per line, written as “Label: value”.', ms: 'Isi Butiran: medannya mengikut jenis senarai (buatan, tahun dan jarak perjalanan untuk kereta; pemproses dan RAM untuk komputer riba). Apa-apa yang lain masuk dalam Spesifikasi lain, satu setiap baris, ditulis sebagai “Label: nilai”.' },
        { en: 'Add the questions buyers ask, with your answers. They show on the {one} and help people find you through Google and AI assistants.', ms: 'Tambah soalan yang pembeli tanya, berserta jawapan anda. Ia dipaparkan pada {one} dan membantu orang menemui anda melalui Google dan pembantu AI.' },
        { en: 'Tick Show in store when it is ready, and Feature on home page to put it at the top. Then save.', ms: 'Tandakan Papar di kedai apabila ia sudah sedia, dan Tonjolkan di halaman utama untuk meletakkannya di atas. Kemudian simpan.' },
      ] },
      { p: { en: 'To list something similar, open a {one} and tap Duplicate. You get a hidden copy with the same details and photos; change what differs, then show it.', ms: 'Untuk menyenaraikan sesuatu yang serupa, buka {one} dan tekan Salin. Anda mendapat salinan tersembunyi dengan butiran dan foto yang sama; ubah apa yang berbeza, kemudian paparkannya.' } },
      { p: { en: 'Location: where the {one} is. Leave it on “Same as the store” if it is at your shop; otherwise choose the state and type the town. A street address and a map link are optional, and the address only shows if you fill it in. Buyers see the place with an Open in Maps button, and when your {many} are in more than one place they can filter by state and town. Set many at once with Set location… on {Many}, or with the state and town columns in a CSV.', ms: 'Lokasi: di mana {one} itu berada. Biarkan pada “Sama seperti kedai” jika ia berada di kedai anda; jika tidak, pilih negeri dan taip bandar. Alamat jalan dan pautan peta adalah pilihan, dan alamat hanya dipaparkan jika anda mengisinya. Pembeli melihat lokasi dengan butang Buka di Peta, dan apabila {many} anda berada di lebih daripada satu tempat mereka boleh menapis mengikut negeri dan bandar. Tetapkan banyak sekali gus dengan Tetapkan lokasi… di {Many}, atau dengan lajur state dan town dalam CSV.' } },
      { tip: { en: 'Sold or no longer available? Change its availability instead of deleting it, so the link people shared still works.', ms: 'Sudah dijual atau tiada lagi? Tukar ketersediaannya dan jangan padam, supaya pautan yang dikongsi orang masih berfungsi.' } },
    ],
  },
  {
    id: 'options',
    title: { en: 'Options such as size or colour', ms: 'Pilihan seperti saiz atau warna' },
    summary: { en: 'One {one} in several versions, each with its own price, stock and photo.', ms: 'Satu {one} dalam beberapa versi, setiap satu dengan harga, stok dan foto sendiri.' },
    body: [
      { steps: [
        { en: 'In the {one} form, tick “This {one} comes in options”.', ms: 'Dalam borang {one}, tandakan “{One} ini ada beberapa pilihan”.' },
        { en: 'Name the option (for example Size) and list its values separated by commas (Small, Medium, Large). Add a second option if needed.', ms: 'Namakan pilihan (contohnya Saiz) dan senaraikan nilainya dipisahkan dengan koma (Kecil, Sederhana, Besar). Tambah pilihan kedua jika perlu.' },
        { en: 'Tap Create every combination, then set the price, stock and photo of each.', ms: 'Tekan Cipta semua gabungan, kemudian tetapkan harga, stok dan foto bagi setiap satu.' },
      ] },
      { p: { en: 'Customers pick an option on the {one} page; the price, photo and the message they send change with it.', ms: 'Pelanggan memilih pilihan di halaman {one}; harga, foto dan mesej yang mereka hantar berubah mengikutnya.' } },
    ],
  },
  {
    id: 'bulk',
    title: { en: 'Changing many {many} at once', ms: 'Mengubah banyak {many} sekali gus' },
    summary: { en: 'Tick and change together, or use a spreadsheet.', ms: 'Tanda dan ubah bersama, atau guna hamparan.' },
    body: [
      { p: { en: 'In {Many}, tick the {many} you want, choose an action (show, hide, feature, availability, category or delete) and tap Apply. To change everything matching a search, choose “Apply to all matching”.', ms: 'Dalam {Many}, tandakan {many} yang anda mahu, pilih tindakan (papar, sembunyi, tonjolkan, ketersediaan, kategori atau padam) dan tekan Guna. Untuk mengubah semua yang sepadan dengan carian, pilih “Guna pada semua yang sepadan”.' } },
      { steps: [
        { en: 'Tap Export to download all {many} as a spreadsheet (CSV).', ms: 'Tekan Eksport untuk memuat turun semua {many} sebagai hamparan (CSV).' },
        { en: 'Edit it in Excel or Google Sheets. Keep the first row as it is.', ms: 'Suntingnya dalam Excel atau Google Sheets. Kekalkan baris pertama seperti asal.' },
        { en: 'Tap Import and upload it. You see what will be added and updated before anything is saved.', ms: 'Tekan Import dan muat naiknya. Anda nampak apa yang akan ditambah dan dikemas kini sebelum apa-apa disimpan.' },
      ] },
    ],
  },
  {
    id: 'enquiries',
    title: { en: 'Enquiries', ms: 'Pertanyaan' },
    summary: { en: 'Who tapped WhatsApp, Call, SMS or Email, and following them up.', ms: 'Siapa yang menekan WhatsApp, Panggil, SMS atau E-mel, dan menyusulinya.' },
    body: [
      { p: { en: 'Each tap on a contact button is listed with the {one}, the option chosen and the time. The conversation itself happens in WhatsApp, your phone or email; the inbox is your list of who to follow up.', ms: 'Setiap tekanan pada butang hubungi disenaraikan bersama {one}, pilihan yang dipilih dan masanya. Perbualan berlaku dalam WhatsApp, telefon atau e-mel anda; peti ini ialah senarai siapa yang perlu disusuli.' } },
      { steps: [
        { en: 'Open Enquiries. New ones are at the top.', ms: 'Buka Pertanyaan. Yang baharu berada di atas.' },
        { en: 'After replying, tap Mark handled. Add a note if something was agreed.', ms: 'Selepas membalas, tekan Tandakan selesai. Tambah nota jika ada sesuatu yang dipersetujui.' },
        { en: 'Use the filters to see one method or period, and export them to a spreadsheet if needed.', ms: 'Gunakan penapis untuk melihat satu kaedah atau tempoh, dan eksport ke hamparan jika perlu.' },
      ] },
      { tip: { en: 'The Overview shows which {many} get the most enquiries: a good sign of what to feature.', ms: 'Ringkasan menunjukkan {many} yang paling banyak ditanya: petunjuk baik tentang apa yang patut ditonjolkan.' } },
    ],
  },
  {
    id: 'visits',
    title: { en: 'Visits and the Overview', ms: 'Lawatan dan Ringkasan' },
    summary: { en: 'Page views, visitors and your most viewed {many}.', ms: 'Paparan halaman, pelawat dan {many} yang paling banyak dilihat.' },
    body: [
      { p: { en: 'The Overview counts each page a customer opens and how many different people visited each day, for the last 30 days. Hover over or tap a bar to see that day.', ms: 'Ringkasan mengira setiap halaman yang dibuka pelanggan dan berapa ramai orang berbeza melawat setiap hari, untuk 30 hari lepas. Halakan atau tekan pada bar untuk melihat hari itu.' } },
      { p: { en: 'Visits are counted without cookies and without keeping anyone’s address. Search engine robots and your own visits while logged in are not counted.', ms: 'Lawatan dikira tanpa kuki dan tanpa menyimpan alamat sesiapa. Robot enjin carian dan lawatan anda sendiri semasa log masuk tidak dikira.' } },
    ],
  },
  {
    id: 'settings',
    title: { en: 'Store settings', ms: 'Tetapan kedai' },
    summary: { en: 'Name, logo, contact numbers, message, languages and photos.', ms: 'Nama, logo, nombor hubungan, mesej, bahasa dan foto.' },
    body: [
      { steps: [
        { en: 'Store details: name, tagline, home page headline, about text, address and opening hours.', ms: 'Butiran kedai: nama, slogan, tajuk halaman utama, teks tentang kedai, alamat dan waktu buka.' },
        { en: 'Branding: upload your logo. The app icons are made from it.', ms: 'Jenama: muat naik logo anda. Ikon aplikasi dibuat daripadanya.' },
        { en: 'Contact: WhatsApp number, phone and email, which buttons to show, and the message customers start with.', ms: 'Hubungi: nombor WhatsApp, telefon dan e-mel, butang mana yang dipaparkan, dan mesej permulaan pelanggan.' },
        { en: 'Language: the main language of the store, the BM / EN switch, and the admin area language.', ms: 'Bahasa: bahasa utama kedai, suis BM / EN, dan bahasa ruang admin.' },
        { en: 'What you sell: the word for your items (such as “car”) and the availability labels.', ms: 'Apa yang anda jual: perkataan untuk barangan anda (seperti “kereta”) dan label ketersediaan.' },
        { en: 'Photos: put your name or logo on new photos as a watermark.', ms: 'Foto: letakkan nama atau logo anda pada foto baharu sebagai tera air.' },
      ] },
      { tip: { en: 'Write the WhatsApp number with the country code, for example 60123456789.', ms: 'Tulis nombor WhatsApp dengan kod negara, contohnya 60123456789.' } },
    ],
  },
  {
    id: 'appearance',
    title: { en: 'Appearance', ms: 'Rupa kedai' },
    summary: { en: 'Styles, colours, fonts, layout and the home page.', ms: 'Gaya, warna, fon, susun atur dan halaman utama.' },
    body: [
      { steps: [
        { en: 'Pick a style to start from. It sets everything below at once.', ms: 'Pilih satu gaya sebagai permulaan. Ia menetapkan semua di bawah sekali gus.' },
        { en: 'Change any part: colour, fonts, corners, background, how many {many} per row, photo shape, and the top of the home page.', ms: 'Ubah mana-mana bahagian: warna, fon, bucu, latar belakang, berapa {many} sebaris, bentuk foto, dan bahagian atas halaman utama.' },
        { en: 'Move the home page sections up or down, or switch them off.', ms: 'Alihkan bahagian halaman utama ke atas atau ke bawah, atau matikannya.' },
        { en: 'Check the preview on a phone and a computer, then tap Save appearance.', ms: 'Semak pratonton pada telefon dan komputer, kemudian tekan Simpan rupa kedai.' },
      ] },
      { tip: { en: 'If the preview warns that text is hard to read on your colour, choose a darker or lighter shade.', ms: 'Jika pratonton memberi amaran bahawa teks sukar dibaca pada warna anda, pilih warna yang lebih gelap atau cerah.' } },
    ],
  },
  {
    id: 'texts',
    title: { en: 'Changing the store’s words', ms: 'Mengubah perkataan kedai' },
    summary: { en: 'Buttons, headings and messages in your own words.', ms: 'Butang, tajuk dan mesej dalam perkataan anda sendiri.' },
    body: [
      { steps: [
        { en: 'Open Texts and search for the words you want to change, or filter by where they appear.', ms: 'Buka Teks dan cari perkataan yang anda mahu ubah, atau tapis mengikut tempat ia dipaparkan.' },
        { en: 'Type your wording in English, Malay or both, then save.', ms: 'Taip perkataan anda dalam bahasa Inggeris, Melayu atau kedua-duanya, kemudian simpan.' },
      ] },
      { p: { en: 'Words in braces, such as {count}, are filled in by the store and must stay. An empty box keeps the standard text.', ms: 'Perkataan dalam kurungan, seperti {count}, diisi oleh kedai dan mesti dikekalkan. Kotak yang kosong mengekalkan teks asal.' } },
    ],
  },
  {
    id: 'categories',
    title: { en: 'Categories', ms: 'Kategori' },
    summary: { en: 'Group your {many} so customers find them faster.', ms: 'Kumpulkan {many} anda supaya pelanggan lebih cepat menemuinya.' },
    body: [
      { p: { en: 'Add categories in Categories, then choose one in each {one}’s form. Categories appear as buttons on the store’s listing page. Lower order numbers come first. Deleting a category keeps its {many}.', ms: 'Tambah kategori dalam Kategori, kemudian pilih satu dalam borang setiap {one}. Kategori dipaparkan sebagai butang di halaman senarai kedai. Nombor susunan yang lebih kecil dipaparkan dahulu. Memadam kategori tidak memadam {many} di dalamnya.' } },
      { p: { en: 'Each category has a type: cars, electronics, fashion, food, property, services, rentals or general products. The type decides the detail fields of its {many}, the filters customers get on its page (make, year, transmission for cars) and how search engines read them. “Usual type” follows Store settings → What you sell, so a store that sells one kind of thing needs to set nothing.', ms: 'Setiap kategori ada jenis: kereta, elektronik, fesyen, makanan, hartanah, perkhidmatan, sewaan atau produk umum. Jenis itu menentukan butiran {many} di dalamnya, penapis yang pelanggan dapat di halamannya (buatan, tahun, transmisi untuk kereta) dan cara enjin carian membacanya. “Jenis biasa” mengikut Tetapan kedai → Apa yang anda jual, jadi kedai yang menjual satu jenis barang tidak perlu menetapkan apa-apa.' } },
      { tip: { en: 'Write a short introduction for each category (open “Add an introduction”). It shows at the top of the category page and is often what Google shows under its link.', ms: 'Tulis pengenalan pendek untuk setiap kategori (buka “Tambah pengenalan”). Ia dipaparkan di atas halaman kategori dan selalunya itulah yang Google paparkan di bawah pautannya.' } },
    ],
  },
  {
    id: 'seo',
    title: { en: 'Search & AI', ms: 'Carian & AI' },
    summary: { en: 'Being found on Google, Bing, Google Maps and AI assistants such as ChatGPT.', ms: 'Ditemui di Google, Bing, Google Maps dan pembantu AI seperti ChatGPT.' },
    body: [
      { p: { en: 'Your store already tells search engines and AI assistants the price, availability and details of every {one}, in the standard format they read. Search & AI adds the business itself: where you are, when you open, and the questions customers ask.', ms: 'Kedai anda sudah memberitahu enjin carian dan pembantu AI harga, ketersediaan dan butiran setiap {one}, dalam format standard yang mereka baca. Carian & AI menambah maklumat perniagaan itu sendiri: di mana anda berada, bila anda dibuka, dan soalan yang pelanggan tanya.' } },
      { steps: [
        { en: 'Fill in your address with town, state and postcode, and your opening hours for each day.', ms: 'Isi alamat anda dengan bandar, negeri dan poskod, dan waktu operasi setiap hari.' },
        { en: 'Write the questions customers often ask, each with its answer: delivery, payment, warranty, viewing.', ms: 'Tulis soalan yang selalu pelanggan tanya, setiap satu dengan jawapannya: penghantaran, bayaran, waranti, tinjauan.' },
        { en: 'Choose whether AI assistants may use your pages. “Allow all” gets you found most.', ms: 'Pilih sama ada pembantu AI boleh menggunakan halaman anda. “Benarkan semua” paling mudah ditemui.' },
        { en: 'Add your store to Google Search Console and Bing Webmaster Tools, paste their verification codes, then give them your sitemap address from the same page.', ms: 'Tambah kedai anda ke Google Search Console dan Bing Webmaster Tools, tampal kod pengesahan mereka, kemudian berikan alamat peta laman anda dari halaman yang sama.' },
      ] },
      { p: { en: 'For each {one}, the Search readiness box in its form shows what is missing. A clear summary, the detail fields, three or more photos and a few questions and answers make the biggest difference.', ms: 'Untuk setiap {one}, kotak Kesediaan carian dalam borangnya menunjukkan apa yang tiada. Ringkasan yang jelas, butiran, tiga foto atau lebih dan beberapa soalan dan jawapan memberi kesan paling besar.' } },
      { tip: { en: 'For Google Maps, also claim your free Google Business Profile with the same name, address and phone number as here.', ms: 'Untuk Google Maps, tuntut juga Profil Perniagaan Google percuma anda dengan nama, alamat dan nombor telefon yang sama seperti di sini.' } },
    ],
  },
  {
    id: 'team', team: true,
    title: { en: 'Sales team', ms: 'Pasukan jualan' },
    summary: { en: 'Salespeople with their own login and link, and who brought each lead.', ms: 'Jurujual dengan log masuk dan pautan sendiri, dan siapa yang membawa setiap prospek.' },
    body: [
      { p: { en: 'Add each salesperson in Sales team with their name, WhatsApp number and login email. They get a link to set their password: send it to them on WhatsApp from the same page.', ms: 'Tambah setiap jurujual dalam Pasukan jualan dengan nama, nombor WhatsApp dan e-mel log masuk mereka. Mereka mendapat pautan untuk menetapkan kata laluan: hantarkannya melalui WhatsApp dari halaman yang sama.' } },
      { steps: [
        { en: 'Choose what each one can see and do: {many} hidden from the store, the lowest price, private notes, their own leads or everyone’s, and adding or editing {many}.', ms: 'Pilih apa yang setiap seorang boleh lihat dan buat: {many} yang disembunyikan dari kedai, harga terendah, nota peribadi, prospek mereka sendiri atau semua, dan menambah atau menyunting {many}.' },
        { en: 'Each salesperson has a personal link, with a QR code on their overview. Buyers who open it reach that salesperson on WhatsApp and by phone for 30 days, and their enquiries carry the salesperson’s name.', ms: 'Setiap jurujual ada pautan peribadi, dengan kod QR di halaman ringkasan mereka. Pembeli yang membukanya akan menghubungi jurujual itu melalui WhatsApp dan telefon selama 30 hari, dan pertanyaan mereka membawa nama jurujual itu.' },
        { en: 'See who brought what on the Overview (Leads by salesperson) and in Enquiries, which you can filter by salesperson.', ms: 'Lihat siapa membawa apa di Ringkasan (Prospek mengikut jurujual) dan dalam Pertanyaan, yang boleh ditapis mengikut jurujual.' },
      ] },
      { p: { en: 'Lowest price and Private note on each {one} are only for you and the salespeople you allow. Buyers, search engines and AI assistants never see them. {Many} a salesperson adds stay hidden until you show them.', ms: 'Harga terendah dan Nota peribadi pada setiap {one} hanya untuk anda dan jurujual yang anda benarkan. Pembeli, enjin carian dan pembantu AI tidak pernah melihatnya. {Many} yang ditambah oleh jurujual kekal tersembunyi sehingga anda memaparkannya.' } },
      { tip: { en: 'When someone leaves, switch them off: they are signed out at once and their link goes to your own number. Their past leads keep their name.', ms: 'Apabila seseorang berhenti, matikan mereka: mereka dilog keluar serta-merta dan pautan mereka pergi ke nombor anda sendiri. Prospek lama mereka kekal dengan nama mereka.' } },
    ],
  },
  {
    id: 'reviews', reviews: true,
    title: { en: 'Reviews', ms: 'Ulasan' },
    summary: { en: 'Ask buyers for a review, choose what the site shows, and read their private notes.', ms: 'Minta ulasan daripada pembeli, pilih apa yang dipaparkan di laman, dan baca nota peribadi mereka.' },
    body: [
      { p: { en: 'After a sale, tap Ask for a review on the enquiry, on the {one}, or on the Reviews page. You get a link that works once, for 60 days: send it to the buyer on WhatsApp. It is shown only then, so send or copy it before you leave the page.', ms: 'Selepas jualan, tekan Minta ulasan pada pertanyaan, pada {one} itu, atau di halaman Ulasan. Anda mendapat pautan yang boleh digunakan sekali, selama 60 hari: hantarkannya kepada pembeli melalui WhatsApp. Ia hanya dipaparkan ketika itu, jadi hantar atau salin sebelum meninggalkan halaman.' } },
      { steps: [
        { en: 'The buyer gives 1 to 5 stars, a comment and the name to show, and can add a private note that only you see.', ms: 'Pembeli memberi 1 hingga 5 bintang, ulasan dan nama untuk dipaparkan, dan boleh menambah nota peribadi yang hanya anda nampak.' },
        { en: 'Every review comes to Reviews first, under Waiting. Show it on the site, keep it hidden, reply in public, or delete it.', ms: 'Setiap ulasan masuk ke Ulasan dahulu, di bawah Menunggu. Paparkannya di laman, simpan tersembunyi, balas secara umum, atau padamkannya.' },
        { en: 'Shown reviews appear on the reviews page, in the Reviews section of your home page, with the average on the About page, and under the {one} they are about.', ms: 'Ulasan yang dipaparkan muncul di halaman ulasan, dalam bahagian Ulasan di halaman utama, dengan purata di halaman Tentang, dan di bawah {one} yang berkaitan.' },
      ] },
      { p: { en: 'Review settings, at the bottom of the page: show reviews on the site, show reviews from links straight away, show the star average, and let anyone write a review (marked “Unverified” and always waiting for you).', ms: 'Tetapan ulasan, di bawah halaman: paparkan ulasan di laman, paparkan ulasan daripada pautan serta-merta, paparkan purata bintang, dan benarkan sesiapa menulis ulasan (bertanda “Tidak disahkan” dan sentiasa menunggu anda).' } },
      { tip: { en: 'A link made from a salesperson’s lead, or by the salesperson, credits them: you see who brought each review, and they see their own reviews that are on the site.', ms: 'Pautan yang dibuat daripada prospek jurujual, atau oleh jurujual itu, dikreditkan kepadanya: anda nampak siapa yang membawa setiap ulasan, dan mereka nampak ulasan mereka sendiri yang ada di laman.' } },
    ],
  },
  {
    id: 'assistant', assistant: true,
    title: { en: 'AI assistant', ms: 'Pembantu AI' },
    summary: { en: 'Run your {many} by talking to Claude or ChatGPT.', ms: 'Urus {many} anda dengan berbual dengan Claude atau ChatGPT.' },
    body: [
      { p: { en: 'Connect an AI app you already use to your store once. Then ask it in your own words: find {many}, add one, change a price, mark it sold, show or hide it, or tell you what buyers looked at and asked about this week.', ms: 'Sambungkan aplikasi AI yang anda sudah guna ke kedai anda sekali sahaja. Kemudian minta dengan ayat anda sendiri: cari {many}, tambah satu, ubah harga, tandakan terjual, papar atau sembunyikan, atau beritahu apa yang pembeli lihat dan tanya minggu ini.' } },
      { steps: [
        { en: 'Open AI assistant in the menu and copy the connection address.', ms: 'Buka Pembantu AI dalam menu dan salin alamat sambungan.' },
        { en: 'In Claude: Settings → Connectors → Add custom connector. In ChatGPT: Settings → Connectors (or Apps, with developer mode). Paste the address.', ms: 'Dalam Claude: Tetapan → Penyambung → Tambah penyambung tersuai. Dalam ChatGPT: Tetapan → Penyambung (atau Aplikasi, dengan mod pembangun). Tampal alamat itu.' },
        { en: 'The app opens your store: log in with your own login and press Allow.', ms: 'Aplikasi membuka kedai anda: log masuk dengan akaun anda sendiri dan tekan Benarkan.' },
      ] },
      { p: { en: 'New {many} from the assistant start hidden until you show them. It asks you before deleting anything. Every change it makes is in Account → Activity, marked with the app’s name.', ms: '{Many} baharu daripada pembantu bermula tersembunyi sehingga anda memaparkannya. Ia bertanya dahulu sebelum memadam apa-apa. Setiap perubahan yang dibuatnya ada dalam Akaun → Aktiviti, bertanda nama aplikasi itu.' } },
      { tip: { en: 'Lost a phone or stopped using an app? Press Disconnect next to it on the AI assistant page: it stops working at once. Salespeople can connect only if you switch on “May connect an AI assistant” for them on the Sales team page.', ms: 'Telefon hilang atau tidak lagi guna sesuatu aplikasi? Tekan Putuskan di sebelahnya di halaman Pembantu AI: ia berhenti berfungsi serta-merta. Jurujual hanya boleh menyambung jika anda menghidupkan “Boleh menyambung pembantu AI” untuk mereka di halaman Pasukan jualan.' } },
    ],
  },
  {
    id: 'sales-link', for: 'sales',
    title: { en: 'Your link and sharing', ms: 'Pautan anda dan perkongsian' },
    summary: { en: 'How buyers reach you, and sharing {many} on WhatsApp.', ms: 'Cara pembeli menghubungi anda, dan berkongsi {many} di WhatsApp.' },
    body: [
      { p: { en: 'Your overview shows your personal link. Buyers who open it, or any {one} you share, reach you on WhatsApp and by phone for 30 days, and every enquiry they make counts as yours.', ms: 'Halaman ringkasan anda memaparkan pautan peribadi anda. Pembeli yang membukanya, atau mana-mana {one} yang anda kongsi, akan menghubungi anda melalui WhatsApp dan telefon selama 30 hari, dan setiap pertanyaan mereka dikira sebagai milik anda.' } },
      { steps: [
        { en: 'In Stock, find the {one} and tap Share. WhatsApp opens with its name, price and your link; pick the buyer and send.', ms: 'Dalam Stok, cari {one} itu dan tekan Kongsi. WhatsApp dibuka dengan nama, harga dan pautan anda; pilih pembeli dan hantar.' },
        { en: 'To give your link in person, open “Show QR code” on your overview and let the buyer scan it.', ms: 'Untuk memberi pautan anda secara bersemuka, buka “Tunjuk kod QR” di halaman ringkasan anda dan biar pembeli mengimbasnya.' },
        { en: 'Copy link copies your link to that {one}, for Facebook, Instagram or any message.', ms: 'Salin pautan menyalin pautan anda ke {one} itu, untuk Facebook, Instagram atau apa-apa mesej.' },
      ] },
      { p: { en: 'If the owner uses reviews, Ask for a review on a {one} or a lead makes a one-time link for your buyer, credited to you. Your overview shows your reviews that are on the site.', ms: 'Jika pemilik menggunakan ulasan, Minta ulasan pada {one} atau prospek membuat pautan sekali guna untuk pembeli anda, dikreditkan kepada anda. Halaman ringkasan anda memaparkan ulasan anda yang ada di laman.' } },
      { tip: { en: '{Many} marked “Not on the site” are hidden from buyers. You can see them, but they cannot be shared until the owner shows them.', ms: '{Many} bertanda “Tiada di laman” disembunyikan daripada pembeli. Anda boleh melihatnya, tetapi ia tidak boleh dikongsi sehingga pemilik memaparkannya.' } },
    ],
  },
  {
    id: 'sales-leads', for: 'sales',
    title: { en: 'Leads and your password', ms: 'Prospek dan kata laluan anda' },
    summary: { en: 'Buyers who contacted you, notes, and a forgotten password.', ms: 'Pembeli yang menghubungi anda, nota, dan kata laluan yang terlupa.' },
    body: [
      { p: { en: 'Leads lists every tap on WhatsApp, Call, SMS or Email by buyers who came through your link, or everyone’s if the owner allows it. The chat itself happens in WhatsApp or on the phone.', ms: 'Prospek menyenaraikan setiap tekanan pada WhatsApp, Panggil, SMS atau E-mel oleh pembeli yang datang melalui pautan anda, atau semua jika pemilik membenarkannya. Perbualan itu sendiri berlaku dalam WhatsApp atau di telefon.' } },
      { steps: [
        { en: 'Add a note to remember who it was and what they asked.', ms: 'Tambah nota untuk mengingati siapa mereka dan apa yang mereka tanya.' },
        { en: 'Mark handled once you have replied, so the list shows what is still new.', ms: 'Tandakan selesai setelah anda membalas, supaya senarai menunjukkan apa yang masih baharu.' },
      ] },
      { tip: { en: 'Forgot your password? Tap “Forgot password?” on the login page and your store owner sends you a new link.', ms: 'Terlupa kata laluan? Tekan “Lupa kata laluan?” di halaman log masuk dan pemilik kedai akan menghantar pautan baharu kepada anda.' } },
    ],
  },
  {
    id: 'usage',
    title: { en: 'Usage and free limits', ms: 'Penggunaan dan had percuma' },
    summary: { en: 'How close the store is to the free allowance.', ms: 'Sejauh mana kedai menghampiri had percuma.' },
    body: [
      { p: { en: 'Your store runs within a free allowance for photos, data and visits. Usage shows how much is used. From 80 % every admin page shows a warning; near the photo limit, new photo uploads pause so nothing is charged. The store itself keeps working.', ms: 'Kedai anda berjalan dalam had percuma untuk foto, data dan lawatan. Penggunaan menunjukkan berapa banyak yang digunakan. Mulai 80 % setiap halaman admin memaparkan amaran; apabila hampir had foto, muat naik foto baharu dihentikan sementara supaya tiada caj. Kedai itu sendiri terus berfungsi.' } },
      { tip: { en: 'Deleting {many} you no longer need also removes their photos and frees space.', ms: 'Memadam {many} yang tidak diperlukan lagi turut membuang fotonya dan mengosongkan ruang.' } },
    ],
  },
  {
    id: 'account',
    title: { en: 'Password, support and activity', ms: 'Kata laluan, sokongan dan aktiviti' },
    summary: { en: 'Changing or resetting your password, support access, and the activity list.', ms: 'Menukar atau menetapkan semula kata laluan, akses sokongan, dan senarai aktiviti.' },
    body: [
      { steps: [
        { en: 'To change your password, go to Account, enter the current one and a new one of at least 8 characters.', ms: 'Untuk menukar kata laluan, pergi ke Akaun, masukkan kata laluan semasa dan yang baharu sekurang-kurangnya 8 aksara.' },
        { en: 'Forgot it? Tap “Forgot password?” on the login page. The person who looks after your website sends you a link that works once, for one day.', ms: 'Terlupa? Tekan “Lupa kata laluan?” di halaman log masuk. Orang yang menjaga laman web anda akan menghantar pautan yang boleh digunakan sekali, untuk sehari.' },
      ] },
      { p: { en: 'Support access lets the person who looks after your website sign in to help you. A banner shows while they are signed in, and every visit and change is listed under Activity. Switch it off in Account at any time.', ms: 'Akses sokongan membolehkan orang yang menjaga laman web anda log masuk untuk membantu. Satu sepanduk dipaparkan semasa mereka log masuk, dan setiap lawatan serta perubahan disenaraikan di bawah Aktiviti. Matikannya dalam Akaun pada bila-bila masa.' } },
      { tip: { en: 'Nobody will ever ask for your password. Never send it by WhatsApp.', ms: 'Tiada sesiapa akan meminta kata laluan anda. Jangan sekali-kali menghantarnya melalui WhatsApp.' } },
    ],
  },
];

/** The article the Help link on each admin page opens. */
export const HELP_FOR: Record<string, string> = {
  dashboard: 'visits', products: 'listings', enquiries: 'enquiries', categories: 'categories', settings: 'settings',
  appearance: 'appearance', texts: 'texts', usage: 'usage', account: 'account', guide: 'start', seo: 'seo', team: 'team', reviews: 'reviews', assistant: 'assistant',
};

/** The Help link for a salesperson. */
export const SALES_HELP: Record<string, string> = { assistant: 'assistant', dashboard: 'sales-link', stock: 'sales-link', products: 'sales-link', enquiries: 'sales-leads', account: 'sales-leads', guide: 'sales-link' };

/** The articles this admin shows: a salesperson's own, or the owner's (Sales team only while it is on). */
export const articlesFor = (s: { admin?: { sales?: { perms: { assistant: boolean } }; team: boolean; reviews: boolean; assistant: boolean } }) =>
  s.admin?.sales
    ? ARTICLES.filter((a) => a.for === 'sales' || (a.assistant && s.admin?.assistant && s.admin.sales?.perms.assistant))
    : ARTICLES.filter((a) => a.for !== 'sales' && (!a.team || s.admin?.team) && (!a.reviews || s.admin?.reviews) && (!a.assistant || s.admin?.assistant));
