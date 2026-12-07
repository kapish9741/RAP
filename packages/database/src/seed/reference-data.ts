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
