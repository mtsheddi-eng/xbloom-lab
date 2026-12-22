// Where the home greeting's sun and moon are worked out for (offline). Nothing else uses the city, and it is never read from the phone.
export interface City { key: string; ar: string; lat: number; lng: number; tz: number }
const c = (key: string, ar: string, lat: number, lng: number, tz = 3): City => ({ key, ar, lat, lng, tz });
export const CITIES: City[] = [
  c('dilam', 'الدلم', 23.9921, 47.1612), c('riyadh', 'الرياض', 24.7136, 46.6753), c('kharj', 'الخرج', 24.1500, 47.3000), c('makkah', 'مكة المكرمة', 21.3891, 39.8579), c('madinah', 'المدينة المنورة', 24.4672, 39.6111),
  c('jeddah', 'جدة', 21.4858, 39.1925), c('taif', 'الطائف', 21.2703, 40.4158), c('dammam', 'الدمام', 26.4207, 50.0888), c('ahsa', 'الأحساء', 25.3833, 49.5861), c('jubail', 'الجبيل', 27.0046, 49.6460),
  c('buraydah', 'بريدة', 26.3260, 43.9750), c('hail', 'حائل', 27.5114, 41.7208), c('tabuk', 'تبوك', 28.3835, 36.5662), c('yanbu', 'ينبع', 24.0895, 38.0618), c('abha', 'أبها', 18.2164, 42.5053),
  c('bahah', 'الباحة', 20.0129, 41.4677), c('jazan', 'جازان', 16.8892, 42.5511), c('najran', 'نجران', 17.4933, 44.1277), c('arar', 'عرعر', 30.9753, 41.0381), c('sakaka', 'سكاكا', 29.9697, 40.2064),
  c('kuwait', 'الكويت', 29.3759, 47.9774), c('doha', 'الدوحة', 25.2854, 51.5310), c('manama', 'المنامة', 26.2285, 50.5860), c('abudhabi', 'أبوظبي', 24.4539, 54.3773, 4), c('dubai', 'دبي', 25.2048, 55.2708, 4), c('muscat', 'مسقط', 23.5880, 58.3829, 4),
];
export const cityOf = (key?: string): City => CITIES.find(x => x.key === key) ?? CITIES[0];
