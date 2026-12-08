// Reference data every environment needs. Codes are stable identifiers used in code and tests.

export const skillSeeds = [
  { code: 'TYRE_REPAIR', nameEn: 'Tyre puncture and replacement', nameHi: 'टायर पंक्चर और बदलना' },
  {
    code: 'BATTERY',
    nameEn: 'Battery jump-start and replacement',
    nameHi: 'बैटरी जंप-स्टार्ट और बदलना',
  },
  { code: 'MINOR_MECHANICAL', nameEn: 'Minor mechanical repair', nameHi: 'छोटी मैकेनिकल मरम्मत' },
  { code: 'TOWING', nameEn: 'Towing', nameHi: 'टोइंग' },
  { code: 'FUEL_DELIVERY', nameEn: 'Emergency fuel delivery', nameHi: 'आपातकालीन ईंधन डिलीवरी' },
  { code: 'LOCKOUT', nameEn: 'Lockout assistance', nameHi: 'लॉकआउट सहायता' },
  { code: 'DIAGNOSTICS', nameEn: 'Basic diagnostics', nameHi: 'बुनियादी जांच' },
] as const;

export const equipmentSeeds = [
  { code: 'PUNCTURE_KIT', nameEn: 'Puncture repair kit', nameHi: 'पंक्चर रिपेयर किट' },
  { code: 'AIR_COMPRESSOR', nameEn: 'Portable air compressor', nameHi: 'पोर्टेबल एयर कंप्रेसर' },
  { code: 'JUMP_STARTER', nameEn: 'Jump starter / jumper cables', nameHi: 'जंप स्टार्टर / जंपर केबल' },
  { code: 'SPARE_BATTERY', nameEn: 'Spare batteries', nameHi: 'अतिरिक्त बैटरी' },
  { code: 'TOOLKIT', nameEn: 'General toolkit', nameHi: 'सामान्य टूलकिट' },
  { code: 'TOW_EQUIPMENT', nameEn: 'Tow truck or tow dolly', nameHi: 'टो ट्रक या टो डॉली' },
  { code: 'FUEL_CAN', nameEn: 'Approved fuel can', nameHi: 'मान्य ईंधन कैन' },
  { code: 'LOCKOUT_KIT', nameEn: 'Lockout kit', nameHi: 'लॉकआउट किट' },
  { code: 'OBD_SCANNER', nameEn: 'OBD diagnostic scanner', nameHi: 'OBD डायग्नोस्टिक स्कैनर' },
] as const;

interface CategorySeed {
  code: string;
  nameEn: string;
  nameHi: string;
  descriptionEn: string;
  descriptionHi: string;
  isRoadsideCompletable: boolean;
  requiresTowing: boolean;
  vehicleTypes: Array<'BIKE' | 'CAR'>;
  skills: string[];
  equipment: string[];
  sortOrder: number;
}

export const categorySeeds: CategorySeed[] = [
  {
    code: 'TYRE',
    nameEn: 'Flat tyre',
    nameHi: 'टायर पंक्चर',
    descriptionEn: 'Puncture repair or spare wheel change at your location.',
    descriptionHi: 'आपकी जगह पर पंक्चर ठीक करना या स्टेपनी बदलना।',
    isRoadsideCompletable: true,
    requiresTowing: false,
    vehicleTypes: ['BIKE', 'CAR'],
    skills: ['TYRE_REPAIR'],
    equipment: ['PUNCTURE_KIT'],
    sortOrder: 1,
  },
  {
    code: 'BATTERY',
    nameEn: 'Battery / won’t start',
    nameHi: 'बैटरी / गाड़ी स्टार्ट नहीं हो रही',
    descriptionEn: 'Jump-start, or a replacement battery quoted on site.',
    descriptionHi: 'जंप-स्टार्ट, या मौके पर नई बैटरी का कोटेशन।',
    isRoadsideCompletable: true,
    requiresTowing: false,
    vehicleTypes: ['BIKE', 'CAR'],
    skills: ['BATTERY'],
    equipment: ['JUMP_STARTER'],
    sortOrder: 2,
  },
  {
    code: 'MINOR_MECHANICAL',
    nameEn: 'Breakdown / mechanical',
    nameHi: 'ब्रेकडाउन / मैकेनिकल खराबी',
    descriptionEn: 'Chain, clutch cable, plugs, belts and other small repairs.',
    descriptionHi: 'चेन, क्लच वायर, प्लग, बेल्ट और अन्य छोटी मरम्मत।',
    isRoadsideCompletable: true,
    requiresTowing: false,
    vehicleTypes: ['BIKE', 'CAR'],
    skills: ['MINOR_MECHANICAL'],
    equipment: ['TOOLKIT'],
    sortOrder: 3,
  },
  {
    code: 'FUEL',
    nameEn: 'Out of fuel',
    nameHi: 'ईंधन खत्म',
    descriptionEn: 'Emergency fuel delivered; fuel itself is billed at pump price.',
    descriptionHi: 'आपातकालीन ईंधन डिलीवरी; ईंधन पंप की कीमत पर अलग से।',
    isRoadsideCompletable: true,
    requiresTowing: false,
    vehicleTypes: ['BIKE', 'CAR'],
    skills: ['FUEL_DELIVERY'],
    equipment: ['FUEL_CAN'],
    sortOrder: 4,
  },
  {
    code: 'LOCKOUT',
    nameEn: 'Locked out',
    nameHi: 'चाबी अंदर बंद',
    descriptionEn: 'Opening a locked vehicle; proof of ownership required.',
    descriptionHi: 'बंद गाड़ी खोलना; मालिकाना सबूत ज़रूरी।',
    isRoadsideCompletable: true,
    requiresTowing: false,
    vehicleTypes: ['BIKE', 'CAR'],
    skills: ['LOCKOUT'],
    equipment: ['LOCKOUT_KIT'],
    sortOrder: 5,
  },
  {
    code: 'DIAGNOSTICS',
    nameEn: 'Not sure what’s wrong',
    nameHi: 'पता नहीं क्या खराबी है',
    descriptionEn: 'A mechanic checks the problem and quotes before any repair.',
    descriptionHi: 'मैकेनिक जांच कर किसी भी मरम्मत से पहले कोटेशन देगा।',
    isRoadsideCompletable: true,
    requiresTowing: false,
    vehicleTypes: ['BIKE', 'CAR'],
    skills: ['DIAGNOSTICS'],
    equipment: [],
    sortOrder: 6,
  },
  {
    code: 'TOWING',
    nameEn: 'Towing to a garage',
    nameHi: 'गैराज तक टोइंग',
    descriptionEn: 'Your vehicle is loaded and taken to a garage you choose.',
    descriptionHi: 'आपकी गाड़ी लोड करके आपके चुने गैराज तक ले जाई जाएगी।',
    isRoadsideCompletable: false,
    requiresTowing: true,
    vehicleTypes: ['BIKE', 'CAR'],
    skills: ['TOWING'],
    equipment: ['TOW_EQUIPMENT'],
    sortOrder: 7,
  },
];

/** Pilot prices for Sonipat in paise (₹1 = 100). Night: 22:00–06:00 IST, +25%. */
export const pricingSeeds: Record<
  string,
  Record<
    'BIKE' | 'CAR',
    { base: number; visit: number; perKm?: number; includedKm?: number; cancel: number }
  >
> = {
  TYRE: {
    BIKE: { base: 15000, visit: 10000, cancel: 5000 },
    CAR: { base: 30000, visit: 15000, cancel: 10000 },
  },
  BATTERY: {
    BIKE: { base: 20000, visit: 10000, cancel: 5000 },
    CAR: { base: 40000, visit: 20000, cancel: 10000 },
  },
  MINOR_MECHANICAL: {
    BIKE: { base: 25000, visit: 15000, cancel: 5000 },
    CAR: { base: 50000, visit: 25000, cancel: 10000 },
  },
  FUEL: {
    BIKE: { base: 15000, visit: 10000, cancel: 5000 },
    CAR: { base: 20000, visit: 10000, cancel: 10000 },
  },
  LOCKOUT: {
    BIKE: { base: 25000, visit: 15000, cancel: 5000 },
    CAR: { base: 50000, visit: 25000, cancel: 10000 },
  },
  DIAGNOSTICS: {
    BIKE: { base: 15000, visit: 10000, cancel: 5000 },
    CAR: { base: 30000, visit: 20000, cancel: 10000 },
  },
  TOWING: {
    BIKE: { base: 60000, visit: 30000, perKm: 4000, includedKm: 5, cancel: 15000 },
    CAR: { base: 120000, visit: 50000, perKm: 6000, includedKm: 5, cancel: 30000 },
  },
};
