import { useState, useEffect, useCallback } from 'react';
import { Settings, BookOpen, Instagram, Facebook, Send, MapPin } from 'lucide-react';

// ─── Prayer Time Calculator ───────────────────────────────────────────────────
function toRad(d: number) { return d * Math.PI / 180; }
function toDeg(r: number) { return r * 180 / Math.PI; }
function fixAngle(a: number) { return a - 360 * Math.floor(a / 360); }
function fixHour(a: number) { return a - 24 * Math.floor(a / 24); }

function julianDate(year: number, month: number, day: number) {
  if (month <= 2) { year--; month += 12; }
  const A = Math.floor(year / 100);
  const B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (year + 4716)) + Math.floor(30.6001 * (month + 1)) + day + B - 1524.5;
}

function sunPosition(jd: number) {
  const D = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * D);
  const q = fixAngle(280.459 + 0.98564736 * D);
  const L = fixAngle(q + 1.9150 * Math.sin(toRad(g)) + 0.020 * Math.sin(toRad(2 * g)));
  const e = 23.439 - 0.00000036 * D;
  const RA = toDeg(Math.atan2(Math.cos(toRad(e)) * Math.sin(toRad(L)), Math.cos(toRad(L)))) / 15;
  const dec = toDeg(Math.asin(Math.sin(toRad(e)) * Math.sin(toRad(L))));
  const EqT = q / 15 - fixHour(RA);
  return { dec, EqT };
}

function computeTimes(lat: number, lng: number, date: Date, method: CalcMethod) {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const tz = -date.getTimezoneOffset() / 60;
  const jd = julianDate(year, month, day);

  function midDay(t: number) {
    const { EqT } = sunPosition(jd + t);
    return fixHour(12 - EqT);
  }

  function timeForAngle(angle: number, t: number, isRise: boolean) {
    const { dec } = sunPosition(jd + t);
    const noon = midDay(t);
    const cosH = (-Math.sin(toRad(angle)) - Math.sin(toRad(lat)) * Math.sin(toRad(dec)))
      / (Math.cos(toRad(lat)) * Math.cos(toRad(dec)));
    if (Math.abs(cosH) > 1) return NaN;
    const H = toDeg(Math.acos(cosH)) / 15;
    return noon + (isRise ? -H : H);
  }

  function asrTime(shadowFactor: number, t: number) {
    const { dec } = sunPosition(jd + t);
    const angle = -toDeg(Math.atan(1 / (shadowFactor + Math.tan(toRad(Math.abs(lat - dec))))));
    return timeForAngle(angle, t, false);
  }

  const fajrAngle = method === 'umm_al_qura' ? 18.5 : method === 'egypt' ? 19.5 : 18;
  const ishaAngle = method === 'umm_al_qura' ? 90 : method === 'egypt' ? 17.5 : 17;

  // Iterative refinement for higher accuracy
  let fajr = timeForAngle(fajrAngle, 5 / 24, true);
  let sunrise = timeForAngle(0.833, 6 / 24, true);
  let dhuhr = midDay(12 / 24);
  let asr = asrTime(1, 13 / 24);
  let maghrib = timeForAngle(0.833, 18 / 24, false);
  let isha = method === 'umm_al_qura' ? maghrib + 1.5 : timeForAngle(ishaAngle, 18 / 24, false);

  fajr = timeForAngle(fajrAngle, fajr / 24, true);
  sunrise = timeForAngle(0.833, sunrise / 24, true);
  dhuhr = midDay(dhuhr / 24);
  asr = asrTime(1, asr / 24);
  maghrib = timeForAngle(0.833, maghrib / 24, false);
  isha = method === 'umm_al_qura' ? maghrib + 1.5 : timeForAngle(ishaAngle, isha / 24, false);

  const adjust = (t: number) => fixHour(t + tz - lng / 15);

  return {
    fajr: adjust(fajr),
    sunrise: adjust(sunrise),
    dhuhr: adjust(dhuhr),
    asr: adjust(asr),
    maghrib: adjust(maghrib),
    isha: adjust(isha),
  };
}

function decimalToTime(decimal: number): string {
  if (isNaN(decimal)) return '--:--';
  const h = Math.floor(decimal) % 24;
  const m = Math.round((decimal - Math.floor(decimal)) * 60);
  const hh = m === 60 ? (h + 1) % 24 : h;
  const mm = m === 60 ? 0 : m;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

// ─── Types ────────────────────────────────────────────────────────────────────
type Screen = 'home' | 'adhkar' | 'tasbih' | 'settings';
type CalcMethod = 'mwl' | 'umm_al_qura' | 'egypt';

interface LocationData {
  lat: number;
  lng: number;
  city: string;
  isFallback?: boolean;
}

interface PrayerTimes {
  fajr: number; sunrise: number; dhuhr: number; asr: number; maghrib: number; isha: number;
}

interface Dhikr {
  id: number;
  title?: string;
  text: string;
  note?: string;
  count: number;
  maxCount: number;
  countLabel: string;
  source: string;
}

const presetCities: LocationData[] = [
  { city: 'القليوبية (القناطر الخيرية)', lat: 30.1931, lng: 31.1372 },
  { city: 'القاهرة', lat: 30.0444, lng: 31.2357 },
  { city: 'الجيزة', lat: 30.0131, lng: 31.2089 },
  { city: 'الإسكندرية', lat: 31.2001, lng: 29.9187 },
  { city: 'المنصورة', lat: 31.0409, lng: 31.3785 },
  { city: 'طنطا', lat: 30.7865, lng: 31.0004 },
  { city: 'أسيوط', lat: 27.1783, lng: 31.1859 },
  { city: 'أسوان', lat: 24.0889, lng: 32.8998 },
  { city: 'مكة المكرمة', lat: 21.3891, lng: 39.8579 },
  { city: 'المدينة المنورة', lat: 24.5247, lng: 39.5692 },
];

// ─── Adhkar data ──────────────────────────────────────────────────────────────
const muslim591Source = `١٣٥ - (٥٩١) حَدَّثَنَا دَاوُدُ بْنُ رُشَيْدٍ ، حَدَّثَنَا الْوَلِيدُ ، عَنِ الْأَوْزَاعِيِّ ، عَنْ أَبِي عَمَّارٍ - اسْمُهُ شَدَّادُ بْنُ عَبْدِ اللهِ -، عَنْ أَبِي أَسْمَاءَ ، عَنْ ثَوْبَانَ قَالَ: « كَانَ رَسُولُ اللهِ ﷺ إِذَا انْصَرَفَ مِنْ صَلَاتِهِ اسْتَغْفَرَ ثَلَاثًا، وَقَالَ: اللَّهُمَّ أَنْتَ السَّلَامُ، وَمِنْكَ السَّلَامُ، تَبَارَكْتَ ذَا الْجَلَالِ وَالْإِكْرَامِ. قَالَ الْوَلِيدُ: فَقُلْتُ لِلْأَوْزَاعِيِّ: كَيْفَ الْاِسْتِغْفَارُ؟ قَالَ: تَقُولُ: أَسْتَغْفِرُ اللهَ، أَسْتَغْفِرُ اللهَ ».
ج2 - ص94 - كتاب صحيح مسلم ط التركية - باب استحباب الذكر بعد الصلاة وبيان صفته - المكتبة الشاملة`;

const muslim597Source = `١٤٦ - (٥٩٧) حَدَّثَنِي عَبْدُ الْحَمِيدِ بْنُ بَيَانٍ الْوَاسِطِيُّ ، أَخْبَرَنَا خَالِدُ بْنُ عَبْدِ اللهِ ، عَنْ سُهَيْلٍ ، عَنْ أَبِي عُبَيْدٍ الْمَذْحِجِيِّ - قَالَ مُسْلِمٌ : أَبُو عُبَيْدٍ مَوْلَى سُلَيْمَانَ بْنِ عَبْدِ الْمَلِكِ -، عَنْ عَطَاءِ بْنِ يَزِيدَ اللَّيْثِيِّ ، عَنْ أَبِي هُرَيْرَةَ عَنْ رَسُولِ اللهِ ﷺ « مَنْ سَبَّحَ اللهَ فِي دُبُرِ كُلِّ صَلَاةٍ ثَلَاثًا وَثَلَاثِينَ، وَحَمِدَ اللهَ ثَلَاثًا وَثَلَاثِينَ، وَكَبَّرَ اللهَ ثَلَاثًا وَثَلَاثِينَ فَتِلْكَ تِسْعَةٌ وَتِسْعُونَ. وَقَالَ تَمَامَ الْمِائَةِ: لَا إِلَهَ إِلَّا اللهُ وَحْدَهُ لَا شَرِيكَ لَهُ لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، غُفِرَتْ خَطَايَاهُ وَإِنْ كَانَتْ مِثْلَ زَبَدِ الْبَحْرِ ».
ج2 - ص98 - كتاب صحيح مسلم ط التركية - باب استحباب الذكر بعد الصلاة وبيان صفته - المكتبة الشاملة`;

const initialAdhkar: Dhikr[] = [
  {
    id: 1,
    text: 'أَسْتَغْفِرُ اللهَ',
    count: 0,
    maxCount: 3,
    countLabel: '3مرات',
    source: muslim591Source,
  },
  {
    id: 2,
    text: 'اللَّهُمَّ أَنْتَ السَّلَامُ، وَمِنْكَ السَّلَامُ، تَبَارَكْتَ ذَا الْجَلَالِ وَالْإِكْرَامِ.',
    count: 0,
    maxCount: 1,
    countLabel: 'مره واحد',
    source: muslim591Source,
  },
  {
    id: 3,
    text: 'لَا إِلَهَ إِلَّا اللهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، اللَّهُمَّ لَا مَانِعَ لِمَا أَعْطَيْتَ وَلَا مُعْطِيَ لِمَا مَنَعْتَ، وَلَا يَنْفَعُ ذَا الْجَدِّ مِنْكَ الْجَدُّ',
    count: 0,
    maxCount: 1,
    countLabel: 'مره واحد',
    source: `١٣٧ - (٥٩٣) حَدَّثَنَا إِسْحَاقُ بْنُ إِبْرَاهِيمَ ، أَخْبَرَنَا جَرِيرٌ ، عَنْ مَنْصُورٍ ، عَنِ الْمُسَيَّبِ بْنِ رَافِعٍ ، عَنْ وَرَّادٍ - مَوْلَى الْمُغِيرَةِ بْنِ شُعْبَةَ - قَالَ: « كَتَبَ الْمُغِيرَةُ بْنُ شُعْبَةَ إِلَى مُعَاوِيَةَ أَنَّ رَسُولَ اللهِ ﷺ كَانَ إِذَا فَرَغَ مِنَ الصَّلَاةِ وَسَلَّمَ قَالَ: لَا إِلَهَ إِلَّا اللهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، اللَّهُمَّ لَا مَانِعَ لِمَا أَعْطَيْتَ وَلَا مُعْطِيَ لِمَا مَنَعْتَ، وَلَا يَنْفَعُ ذَا الْجَدِّ مِنْكَ الْجَدُّ ».
ج2 - ص94 - كتاب صحيح مسلم ط التركية - باب استحباب الذكر بعد الصلاة وبيان صفته - المكتبة الشاملة`,
  },
  {
    id: 4,
    text: 'لَا إِلَهَ إِلَّا اللهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ. لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللهِ، لَا إِلَهَ إِلَّا اللهُ وَلَا نَعْبُدُ إِلَّا إِيَّاهُ، لَهُ النِّعْمَةُ وَلَهُ الْفَضْلُ وَلَهُ الثَّنَاءُ الْحَسَنُ. لَا إِلَهَ إِلَّا اللهُ مُخْلِصِينَ لَهُ الدِّينَ وَلَوْ كَرِهَ الْكَافِرُونَ.',
    note: 'وَقَالَ: كَانَ رَسُولُ اللهِ ﷺ يُهَلِّلُ بِهِنَّ دُبُرَ كُلِّ صَلَاةٍ.',
    count: 0,
    maxCount: 1,
    countLabel: 'مره واحد',
    source: `١٣٩ - (٥٩٤) وَحَدَّثَنَا مُحَمَّدُ بْنُ عَبْدِ اللهِ بْنِ نُمَيْرٍ ، حَدَّثَنَا أَبِي ، حَدَّثَنَا هِشَامٌ ، عَنْ أَبِي الزُّبَيْرِ قَالَ: « كَانَ ابْنُ الزُّبَيْرِ يَقُولُ فِي دُبُرِ كُلِّ صَلَاةٍ حِينَ يُسَلِّمُ: لَا إِلَهَ إِلَّا اللهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ. لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللهِ، لَا إِلَهَ إِلَّا اللهُ وَلَا نَعْبُدُ إِلَّا إِيَّاهُ، لَهُ النِّعْمَةُ وَلَهُ الْفَضْلُ وَلَهُ الثَّنَاءُ الْحَسَنُ. لَا إِلَهَ إِلَّا اللهُ مُخْلِصِينَ لَهُ الدِّينَ وَلَوْ كَرِهَ الْكَافِرُونَ. وَقَالَ: كَانَ رَسُولُ اللهِ ﷺ يُهَلِّلُ بِهِنَّ دُبُرَ كُلِّ صَلَاةٍ ».
ج2 - ص94 - كتاب صحيح مسلم ط التركية - باب استحباب الذكر بعد الصلاة وبيان صفته - المكتبة الشاملة`,
  },
  {
    id: 5,
    title: 'التسبيح',
    text: 'سُبْحَانَ اللهِ',
    count: 0,
    maxCount: 33,
    countLabel: '33 مرة',
    source: muslim597Source,
  },
  {
    id: 51,
    title: 'التحميد',
    text: 'الْحَمْدُ للهِ',
    count: 0,
    maxCount: 33,
    countLabel: '33 مرة',
    source: muslim597Source,
  },
  {
    id: 52,
    title: 'التكبير',
    text: 'اللهُ أَكْبَرُ',
    count: 0,
    maxCount: 33,
    countLabel: '33 مرة',
    source: muslim597Source,
  },
  {
    id: 6,
    text: 'لَا إِلَهَ إِلَّا اللهُ وَحْدَهُ لَا شَرِيكَ لَهُ لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ',
    count: 0,
    maxCount: 1,
    countLabel: 'مره واحد',
    source: muslim597Source,
  },
  {
    id: 7,
    title: 'آية الكرسي',
    text: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ ۚ لَا تَأْخُذُهُ سِنَةٌ وَلَا نَوْمٌ ۚ لَهُ مَا فِي السَّمَاوَاتِ وَمَا فِي الْأَرْضِ ۗ مَنْ ذَا الَّذِي يَشْفَعُ عِنْدَهُ إِلَّا بِإِذْنِهِ ۚ يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ ۖ وَلَا يُحِيطُونَ بِشَيْءٍ مِنْ عِلْمِهِ إِلَّا بِمَا شَاءَ ۚ وَسِعَ كُرْسِيُّهُ السَّمَاوَاتِ وَالْأَرْضَ ۖ وَلَا يَئُودُهُ حِفْظُهُمَا ۚ وَهُوَ الْعَلِيُّ الْعَظِيمُ',
    count: 0,
    maxCount: 1,
    countLabel: 'مره واحد',
    source: `أَخْبَرَنَا الْحُسَيْنُ بْنُ بِشْرٍ ، بِطَرَسُوسَ ، كَتَبْنَا عَنْهُ قَالَ : حَدَّثَنَا مُحَمَّدُ بْنُ حِمْيَرٍ قَالَ : حَدَّثَنَا مُحَمَّدُ بْنُ زِيَادٍ ، عَنْ أَبِي أُمَامَةَ قَالَ : قَالَ رَسُولُ اللهِ صَلَّى اللهُ عَلَيْهِ وَسَلَّمَ : ( مَنْ قَرَأَ آيَةَ الْكُرْسِيِّ فِي دُبُرِ كُلِّ صَلَاةٍ مَكْتُوبَةٍ لَمْ يَمْنَعْهُ مِنْ دُخُولِ الْجَنَّةِ إِلَّا أَنْ يَمُوتَ )
رواه النسائي في الكبرى برقم: (9848)`,
  },
  {
    id: 8,
    title: 'سورة الإخلاص',
    text: `بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
قُلْ هُوَ اللَّهُ أَحَدٌ ۝ اللَّهُ الصَّمَدُ ۝ لَمْ يَلِدْ وَلَمْ يُولَدْ ۝ وَلَمْ يَكُنْ لَهُ كُفُوًا أَحَدٌ`,
    count: 0,
    maxCount: 1,
    countLabel: 'مره واحد إلا صلاتي المغرب و الفجر 3مرات',
    source: `أَخْبَرَنَا مُحَمَّدُ بْنُ سَلَمَةَ، قَالَ حَدَّثَنَا ابْنُ وَهْبٍ، عَنِ اللَّيْثِ، عَنْ حُنَيْنِ بْنِ أَبِي حَكِيمٍ، عَنْ عُلَىِّ بْنِ رَبَاحٍ، عَنْ عُقْبَةَ بْنِ عَامِرٍ، قَالَ أَمَرَنِي رَسُولُ اللَّهِ صلى الله عليه وسلم أَنْ أَقْرَأَ الْمُعَوِّذَاتِ دُبُرَ كُلِّ صَلاَةٍ ‏.‏
— سنن النسائي · الحديث 1336`,
  },
  {
    id: 81,
    title: 'سورة الفلق',
    text: `بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
قُلْ أَعُوذُ بِرَبِّ الْفَلَقِ ۝ مِنْ شَرِّ مَا خَلَقَ ۝ وَمِنْ شَرِّ غَاسِقٍ إِذَا وَقَبَ ۝ وَمِنْ شَرِّ النَّفَّاثَاتِ فِي الْعُقَدِ ۝ وَمِنْ شَرِّ حَاسِدٍ إِذَا حَسَدَ`,
    count: 0,
    maxCount: 1,
    countLabel: 'مره واحد إلا صلاتي المغرب و الفجر 3مرات',
    source: `أَخْبَرَنَا مُحَمَّدُ بْنُ سَلَمَةَ، قَالَ حَدَّثَنَا ابْنُ وَهْبٍ، عَنِ اللَّيْثِ، عَنْ حُنَيْنِ بْنِ أَبِي حَكِيمٍ، عَنْ عُلَىِّ بْنِ رَبَاحٍ، عَنْ عُقْبَةَ بْنِ عَامِرٍ، قَالَ أَمَرَنِي رَسُولُ اللَّهِ صلى الله عليه وسلم أَنْ أَقْرَأَ الْمُعَوِّذَاتِ دُبُرَ كُلِّ صَلاَةٍ ‏.‏
— سنن النسائي · الحديث 1336`,
  },
  {
    id: 82,
    title: 'سورة الناس',
    text: `بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
قُلْ أَعُوذُ بِرَبِّ النَّاسِ ۝ مَلِكِ النَّاسِ ۝ إِلَٰهِ النَّاسِ ۝ مِنْ شَرِّ الْوَسْوَاسِ الْخَنَّاسِ ۝ الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ ۝ مِنَ الْجِنَّةِ وَالنَّاسِ`,
    count: 0,
    maxCount: 1,
    countLabel: 'مره واحد إلا صلاتي المغرب و الفجر 3مرات',
    source: `أَخْبَرَنَا مُحَمَّدُ بْنُ سَلَمَةَ، قَالَ حَدَّثَنَا ابْنُ وَهْبٍ، عَنِ اللَّيْثِ، عَنْ حُنَيْنِ بْنِ أَبِي حَكِيمٍ، عَنْ عُلَىِّ بْنِ رَبَاحٍ، عَنْ عُقْبَةَ بْنِ عَامِرٍ، قَالَ أَمَرَنِي رَسُولُ اللَّهِ صلى الله عليه وسلم أَنْ أَقْرَأَ الْمُعَوِّذَاتِ دُبُرَ كُلِّ صَلاَةٍ ‏.‏
— سنن النسائي · الحديث 1336`,
  },
  {
    id: 9,
    text: 'اللَّهُمَّ أَعِنِّي عَلَى ذِكْرِكَ، وَشُكْرِكَ، وَحُسْنِ عِبَادَتِكَ.',
    count: 0,
    maxCount: 1,
    countLabel: 'مره واحد',
    source: `أنَّ رسولَ اللهِ صلَّى اللهُ عليهِ وسلَّمَ أخذ بيده وقال يا معاذُ واللهِ إني لَأُحبُّك واللهِ إني لَأُحبُّك فقال أوصيك يا معاذُ لا تَدَعَنَّ في دُبُرِ كلِّ صلاةٍ تقول اللهمَّ أعِنِّي على ذكرِك وشكرِك وحسنِ عبادتِك
سنن أبي داود 1522`,
  },
  {
    id: 10,
    text: 'اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْجُبْنِ وَأَعُوذُ بِكَ أَنْ أُرَدَّ إِلَى أَرْذَلِ الْعُمُرِ وَأَعُوذُ بِكَ مِنْ فِتْنَةِ الدُّنْيَا وَأَعُوذُ بِكَ مِنْ عَذَابِ الْقَبْرِ.',
    count: 0,
    maxCount: 1,
    countLabel: 'مره واحد',
    source: `٢٨٢٢ - حَدَّثَنَا مُوسَى بْنُ إِسْمَاعِيلَ: حَدَّثَنَا أَبُو عَوَانَةَ: حَدَّثَنَا عَبْدُ الْمَلِكِ بْنُ عُمَيْرٍ: سَمِعْتُ عَمْرَو بْنَ مَيْمُونٍ الْأَوْدِيَّ قَالَ: «كَانَ سَعْدٌ يُعَلِّمُ بَنِيهِ هَؤُلَاءِ الْكَلِمَاتِ كَمَا يُعَلِّمُ الْمُعَلِّمُ الْغِلْمَانَ الْكِتَابَةَ وَيَقُولُ: إِنَّ رَسُولَ اللهِ ﷺ كَانَ يَتَعَوَّذُ مِنْهُنَّ دُبُرَ الصَّلَاةِ: اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْجُبْنِ وَأَعُوذُ بِكَ أَنْ أُرَدَّ إِلَى أَرْذَلِ الْعُمُرِ وَأَعُوذُ بِكَ مِنْ فِتْنَةِ الدُّنْيَا وَأَعُوذُ بِكَ مِنْ عَذَابِ الْقَبْرِ.» فَحَدَّثْتُ بِهِ مُصْعَبًا فَصَدَّقَهُ.
ج4 - ص23 - كتاب صحيح البخاري ط السلطانية - باب ما يتعوذ من الجبن - المكتبة الشاملة`,
  },
  {
    id: 11,
    text: 'لَا إِلَهَ إِلَّا اللهُ، وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، يُحْيِي وَيُمِيتُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ',
    count: 0,
    maxCount: 10,
    countLabel: '10مرات بعد صلاة الفجر و الغرب',
    source: `٣٤٧٤ - حَدَّثَنَا ‌إِسْحَاقُ بْنُ مَنْصُورٍ ، قَالَ: حَدَّثَنَا ‌عَلِيُّ بْنُ مَعْبَدٍ ، قَالَ: حَدَّثَنَا ‌عُبَيْدُ اللهِ بْنُ عَمْرٍو الرَّقِّيُّ ، عَنْ ‌زَيْدِ بْنِ أَبِي أُنَيْسَةَ ، عَنْ ‌شَهْرِ بْنِ حَوْشَبٍ ، عَنْ ‌عَبْدِ الرَّحْمَنِ بْنِ غَنْمٍ ، عَنْ ‌أَبِي ذَرٍّ ، أَنَّ رَسُولَ اللهِ صَلَّى اللهُ عَلَيْهِ وَسَلَّمَ قَالَ: «مَنْ قَالَ فِي دُبُرِ صَلَاةِ الْفَجْرِ وَهُوَ ثَانِيَ (١)» رِجْلَيْهِ قَبْلَ أَنْ يَتَكَلَّمَ: لَا إِلَهَ إِلَّا اللهُ، وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، يُحْيِي وَيُمِيتُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، عَشْرَ مَرَّاتٍ، كُتِبَتْ لَهُ عَشْرُ حَسَنَاتٍ، وَمُحِيَتْ عَنْهُ عَشْرُ سَيِّئَاتٍ، وَرُفِعَ لَهُ عَشْرُ دَرَجَاتٍ، وَكَانَ يَوْمَهُ ذَلِكَ كُلَّهُ فِي حِرْزٍ مِنْ كُلِّ مَكْرُوهٍ، وَحُرِسَ مِنَ الشَّيْطَانِ، وَلَمْ يَنْبَغِ لِذَنْبٍ أَنْ يُدْرِكَهُ فِي ذَلِكَ الْيَوْمِ إِلَّا الشِّرْكَ بِاللهِ.
ج5 - ص461 - كتاب سنن الترمذي ت بشار - باب - المكتبة الشاملة`,
  },
  {
    id: 12,
    text: 'اللَّهمَّ إنِّي أسأَلُكَ عِلمًا نافعًا، ورِزْقًا طيِّبًا، وعمَلًا مُتقَبَّلًا',
    count: 0,
    maxCount: 1,
    countLabel: 'مره واحد بعد صلاة الفجر',
    source: `أنَّ النَّبيَّ صلَّى اللهُ عليه وسلَّم كان إذا أصبَح قال: اللَّهمَّ إنِّي أسأَلُكَ عِلمًا نافعًا، ورِزْقًا طيِّبًا، وعمَلًا مُتقَبَّلًا
سنن ابن ماجه 925`,
  },
];

// ─── Prayer names ─────────────────────────────────────────────────────────────
const prayerNames: { key: keyof PrayerTimes; ar: string; emoji: string }[] = [
  { key: 'fajr', ar: 'الفجر', emoji: '🌙' },
  { key: 'sunrise', ar: 'الشروق', emoji: '🌅' },
  { key: 'dhuhr', ar: 'الظهر', emoji: '☀️' },
  { key: 'asr', ar: 'العصر', emoji: '🌤️' },
  { key: 'maghrib', ar: 'المغرب', emoji: '🌆' },
  { key: 'isha', ar: 'العشاء', emoji: '🌃' },
];

const methodNames: Record<CalcMethod, string> = {
  egypt: 'الهيئة المصرية العامة للمساحة',
  umm_al_qura: 'أم القرى',
  mwl: 'رابطة العالم الإسلامي',
};

const socialAccounts = [
  {
    name: 'إنستغرام',
    handle: 'تابعنا على إنستغرام',
    href: 'https://www.instagram.com/',
    icon: Instagram,
    color: 'from-fuchsia-500 to-pink-500',
  },
  {
    name: 'فيسبوك',
    handle: 'تابعنا على فيسبوك',
    href: 'https://www.facebook.com/',
    icon: Facebook,
    color: 'from-blue-600 to-indigo-600',
  },
  {
    name: 'X',
    handle: 'تابعنا على X',
    href: 'https://x.com/',
    icon: null,
    color: 'from-slate-800 to-slate-950',
  },
  {
    name: 'تليجرام',
    handle: 'تابعنا على تليجرام',
    href: 'https://t.me/',
    icon: Send,
    color: 'from-sky-500 to-blue-600',
  },
];

// ─── Atmospheric mosque background ────────────────────────────────────────────
function MosqueBackground() {
  return (
    <div className="fixed inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
      <div className="absolute -top-24 -right-28 h-80 w-80 rounded-full bg-fuchsia-200/45 blur-3xl animate-blob" />
      <div className="absolute top-1/3 -left-40 h-96 w-96 rounded-full bg-violet-200/40 blur-3xl animate-blob animation-delay-2000" />
      <svg
        className="absolute bottom-0 left-1/2 h-[52vh] min-h-[390px] w-[1100px] max-w-none -translate-x-1/2 text-violet-900/[0.075]"
        viewBox="0 0 1200 560"
        fill="currentColor"
      >
        <path d="M0 515h1200v45H0z" />
        <path d="M83 494h91v21H83zM101 315h55v179h-55zM94 295h69l-8 20h-53zM116 242h24v53h-24zM128 204c19 23 19 35 0 38-19-3-19-15 0-38z" />
        <path d="M1026 494h91v21h-91zM1044 315h55v179h-55zM1037 295h69l-8 20h-53zM1059 242h24v53h-24zM1071 204c19 23 19 35 0 38-19-3-19-15 0-38z" />
        <path d="M258 400h684v115H258z" />
        <path d="M317 332c54 0 98 38 98 85H219c0-47 44-85 98-85zM317 294c24 22 24 35 0 38-24-3-24-16 0-38z" />
        <path d="M600 228c103 0 186 75 186 174H414c0-99 83-174 186-174zM600 171c36 33 36 52 0 57-36-5-36-24 0-57z" />
        <path d="M883 332c54 0 98 38 98 85H785c0-47 44-85 98-85zM883 294c24 22 24 35 0 38-24-3-24-16 0-38z" />
        <path d="M457 432h286v83H457zM553 405h94v110h-94z" />
        <path d="M590 405v-34c0-7 4-13 10-17 6 4 10 10 10 17v34z" />
        <path d="M188 462h824v53H188z" opacity=".55" />
      </svg>
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-white via-white/80 to-transparent" />
    </div>
  );
}

// ─── Header ───────────────────────────────────────────────────────────────────
function AppHeader({ onSettings }: { onSettings: () => void }) {
  return (
    <div className="flex items-center justify-between px-5 pt-6 pb-2 relative z-10">
      <button
        onClick={onSettings}
        className="w-11 h-11 bg-white/75 backdrop-blur-xl border border-violet-200/70 rounded-2xl flex items-center justify-center text-violet-700 hover:bg-white transition-all duration-200 shadow-[0_8px_30px_rgba(91,33,182,0.12)]"
      >
        <Settings size={20} />
      </button>
      <div className="flex items-center gap-2">
        <div className="w-9 h-9 bg-gradient-to-br from-violet-600 to-fuchsia-500 rounded-full flex items-center justify-center text-white shadow-lg shadow-violet-200">
          <BookOpen size={18} />
        </div>
        <h1 className="text-2xl bg-gradient-to-l from-violet-800 via-fuchsia-700 to-violet-700 bg-clip-text text-transparent">أثر طيب</h1>
      </div>
      <div className="w-11 h-11" />
    </div>
  );
}

// ─── Bottom Navigation ────────────────────────────────────────────────────────
function BottomNav({ screen, setScreen }: { screen: Screen; setScreen: (s: Screen) => void }) {
  const tabs = [
    { id: 'home' as Screen, ar: 'أوقات الصلاة', icon: '🕌' },
    { id: 'adhkar' as Screen, ar: 'الأذكار', icon: '📖' },
    { id: 'tasbih' as Screen, ar: 'السبحة', icon: '📿' },
  ];
  return (
    <div className="fixed bottom-0 left-0 right-0 z-50">
      <div className="mx-4 mb-5">
        <div className="bg-white/80 backdrop-blur-2xl border border-violet-200/70 rounded-[2rem] p-2 flex gap-1 shadow-[0_18px_50px_rgba(76,29,149,0.18)]">
          {tabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => setScreen(tab.id)}
              className={`flex-1 flex flex-col items-center gap-1 py-3 rounded-[1.5rem] transition-all duration-300 ${
                screen === tab.id
                  ? 'bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white shadow-lg shadow-violet-200 scale-[1.02]'
                  : 'text-violet-500 hover:text-violet-800 hover:bg-violet-50'
              }`}
            >
              <span className="text-xl leading-none">{tab.icon}</span>
              <span className="text-xs">{tab.ar}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Countdown component ──────────────────────────────────────────────────────
function Countdown({ targetDecimal }: { targetDecimal: number }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const nowDecimal = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
  let diff = targetDecimal - nowDecimal;
  if (diff < 0) diff += 24;
  const totalSecs = Math.round(diff * 3600);
  const hh = Math.floor(totalSecs / 3600);
  const mm = Math.floor((totalSecs % 3600) / 60);
  const ss = totalSecs % 60;
  return (
    <div className="text-center">
      <p className="text-violet-600 text-sm mb-1">الوقت المتبقي</p>
      <div className="flex items-center justify-center gap-2 dir-ltr" dir="ltr">
        {[hh, mm, ss].map((v, i) => (
          <span key={i} className="flex items-center gap-2">
            <span className="bg-white/75 border border-violet-200 backdrop-blur-md px-3 py-2 rounded-xl text-2xl text-violet-950 tabular-nums min-w-[3rem] text-center shadow-sm">{String(v).padStart(2, '0')}</span>
            {i < 2 && <span className="text-violet-300 text-xl">:</span>}
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── Hijri Date Helper ────────────────────────────────────────────────────────
function getHijriDateString(date: Date): string {
  try {
    return new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(date);
  } catch {
    return date.toLocaleDateString('ar-SA-u-ca-islamic', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }
}

// ─── Home Screen ──────────────────────────────────────────────────────────────
function HomeScreen({
  onSettings,
  location,
  method,
}: {
  onSettings: () => void;
  location: LocationData;
  method: CalcMethod;
}) {
  const [times, setTimes] = useState<PrayerTimes | null>(null);
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const t = computeTimes(location.lat, location.lng, now, method);
    setTimes(t);
  }, [location, method, now]);

  const getNextPrayer = useCallback(() => {
    if (!times) return null;
    const nowDecimal = now.getHours() + now.getMinutes() / 60;
    const ordered = prayerNames.filter(p => p.key !== 'sunrise');
    for (const p of ordered) {
      const t = times[p.key];
      if (t > nowDecimal) return { ...p, decimal: t };
    }
    return { ...ordered[0], decimal: times[ordered[0].key] + 24 };
  }, [times, now]);

  const next = getNextPrayer();
  const nowStr = now.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  const hijriDateStr = getHijriDateString(now);

  return (
    <div className="flex flex-col min-h-screen pb-28" dir="rtl">
      <AppHeader onSettings={onSettings} />

      {/* Date & Time */}
      <div className="px-5 pt-4 pb-2 relative z-10 text-center">
        <p className="text-violet-950 text-4xl tabular-nums mb-1" dir="ltr">{nowStr}</p>
        <p className="text-violet-600 text-sm font-medium">{hijriDateStr}</p>
        <button
          onClick={onSettings}
          className="inline-flex items-center gap-1 text-xs mt-1.5 px-3 py-1 rounded-full bg-violet-100/80 text-violet-700 hover:bg-violet-200/80 transition-colors"
        >
          <MapPin size={12} />
          <span>{location.city}</span>
        </button>
      </div>

      {/* Next Prayer Card */}
      {next && times && (
        <div className="px-5 mt-4 relative z-10">
          <div className="relative">
            <div className="absolute inset-2 bg-gradient-to-r from-violet-300/50 to-fuchsia-300/50 rounded-3xl blur-xl" />
            <div className="relative bg-gradient-to-br from-white/90 via-violet-50/85 to-fuchsia-50/80 backdrop-blur-xl border border-white rounded-3xl p-5 shadow-[0_18px_55px_rgba(109,40,217,0.16)]">
              <p className="text-fuchsia-700 text-sm text-center mb-3">أقرب صلاة قادمة</p>
              <div className="flex items-center justify-between mb-4">
                <span className="text-4xl">{next.emoji}</span>
                <div className="text-center">
                  <p className="text-violet-950 text-2xl">{next.ar}</p>
                  <p className="text-fuchsia-700 text-lg" dir="ltr">{decimalToTime(times[next.key])}</p>
                </div>
                <span className="text-4xl opacity-0">{next.emoji}</span>
              </div>
              <Countdown targetDecimal={next.decimal > 24 ? next.decimal - 24 : next.decimal} />
            </div>
          </div>
        </div>
      )}

      {/* Prayer Times Grid */}
      <div className="px-5 mt-5 relative z-10">
        <h2 className="text-violet-800 text-sm mb-3 text-center">مواقيت الصلاة</h2>
        <div className="grid grid-cols-2 gap-3">
          {prayerNames.map(prayer => {
            const t = times ? times[prayer.key] : NaN;
            const nowDecimal = now.getHours() + now.getMinutes() / 60;
            const isPast = t < nowDecimal;
            const isNext = next?.key === prayer.key;
            return (
              <div
                key={prayer.key}
                className={`relative rounded-2xl p-4 border transition-all duration-300 ${
                  isNext
                    ? 'bg-gradient-to-br from-violet-100/95 to-fuchsia-100/85 border-fuchsia-300/70 shadow-lg shadow-violet-200/60'
                    : isPast
                    ? 'bg-white/55 backdrop-blur-md border-violet-100/70'
                    : 'bg-white/80 backdrop-blur-md border-violet-200/70 shadow-sm'
                }`}
              >
                {isNext && (
                  <div className="absolute top-2 left-2">
                    <div className="w-2 h-2 bg-fuchsia-500 rounded-full animate-ping" />
                  </div>
                )}
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-xl">{prayer.emoji}</span>
                  <span className={`text-sm ${isPast && !isNext ? 'text-violet-400' : 'text-violet-700'}`}>{prayer.ar}</span>
                </div>
                <p className={`text-2xl tabular-nums ${isPast && !isNext ? 'text-violet-300' : isNext ? 'text-fuchsia-700' : 'text-violet-950'}`} dir="ltr">
                  {times ? decimalToTime(t) : '--:--'}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── Adhkar Screen ────────────────────────────────────────────────────────────
function AdhkarScreen() {
  const [adhkar, setAdhkar] = useState<Dhikr[]>(initialAdhkar);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [completionDismissed, setCompletionDismissed] = useState(false);
  const currentDhikr = adhkar[currentIndex];
  const isCurrentComplete = currentDhikr.count >= currentDhikr.maxCount;
  const currentProgress = (currentDhikr.count / currentDhikr.maxCount) * 100;
  const totalProgress = adhkar.reduce((a, d) => a + d.count, 0);
  const totalMax = adhkar.reduce((a, d) => a + d.maxCount, 0);
  const allDone = totalProgress === totalMax;
  const isFinalComplete = allDone && currentIndex === adhkar.length - 1;

  const handlePrimaryAction = () => {
    if (!isCurrentComplete) {
      setAdhkar(prev => prev.map(d => d.id === currentDhikr.id ? { ...d, count: d.count + 1 } : d));
      return;
    }

    if (currentIndex < adhkar.length - 1) {
      setCurrentIndex(i => i + 1);
    }
  };

  const restartAdhkar = () => {
    setAdhkar(initialAdhkar.map(d => ({ ...d, count: 0 })));
    setCurrentIndex(0);
    setCompletionDismissed(false);
  };

  return (
    <div className="flex flex-col min-h-screen pb-28 px-4 pt-6" dir="rtl">
      <div className="text-center mb-5">
        <h2 className="text-2xl text-violet-900">أذكار بعد الصلاة</h2>
        <p className="text-violet-500 text-sm mt-1">﴿فَاذْكُرُونِي أَذْكُرْكُمْ﴾</p>
      </div>

      {/* Overall progress */}
      <div className="bg-white/80 backdrop-blur-xl border border-violet-200/70 rounded-2xl p-4 mb-4 shadow-sm">
        <div className="flex justify-between text-sm text-violet-700 mb-2">
          <span>التقدم الكلي</span>
          <span>{totalProgress} / {totalMax}</span>
        </div>
        <div className="w-full bg-violet-100 rounded-full h-3 overflow-hidden">
          <div
            className="bg-gradient-to-r from-amber-400 to-yellow-400 h-full rounded-full transition-all duration-500"
            style={{ width: `${(totalProgress / totalMax) * 100}%` }}
          />
        </div>
        <div className="flex gap-1.5 mt-3">
          {adhkar.map((d, i) => (
            <div key={d.id} className={`h-1.5 flex-1 rounded-full transition-all duration-500 ${
              d.count >= d.maxCount ? 'bg-fuchsia-500' : i === currentIndex ? 'bg-violet-500' : 'bg-violet-100'
            }`} />
          ))}
        </div>
      </div>

      {/* Dhikr card */}
      <div className="relative flex-1">
        <div className="absolute inset-0 bg-gradient-to-br from-purple-500/20 to-pink-500/20 rounded-[2.5rem] blur-2xl" />
        <div className="relative bg-gradient-to-br from-white/95 via-purple-50/95 to-pink-50/95 rounded-[2.5rem] shadow-2xl p-8 border-2 border-white/50">
          <div className="absolute -top-4 left-1/2 -translate-x-1/2">
            <div className="bg-gradient-to-r from-purple-600 to-pink-600 text-white px-6 py-2 rounded-full text-sm shadow-xl">
              ذكر {currentIndex + 1} من {adhkar.length}
            </div>
          </div>
          <div className="text-center mb-5 mt-8 min-h-[120px] flex flex-col items-center justify-center">
            {currentDhikr.title && (
              <h3 className="mb-4 rounded-full bg-violet-100 px-5 py-2 text-base text-violet-800">
                {currentDhikr.title}
              </h3>
            )}
            <p className="whitespace-pre-line text-[1.65rem] leading-[2] text-transparent bg-gradient-to-br from-purple-900 via-pink-800 to-indigo-900 bg-clip-text">
              {currentDhikr.text}
            </p>
            {currentDhikr.note && (
              <p className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-base leading-8 text-amber-900">
                {currentDhikr.note}
              </p>
            )}
          </div>

          {/* Counter */}
          <div className="bg-gradient-to-br from-purple-50 to-pink-50 rounded-2xl p-5 mb-6 text-center border border-purple-100">
            <span className={`text-7xl bg-clip-text text-transparent bg-gradient-to-br ${isCurrentComplete ? 'from-emerald-600 to-teal-600' : 'from-purple-700 to-pink-700'}`}>
              {currentDhikr.count}
            </span>
            <p className="text-purple-500 text-sm mt-1">{currentDhikr.countLabel}</p>
          </div>

          {/* Progress bar */}
          <div className="w-full bg-purple-200 rounded-full h-4 mb-6 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${isCurrentComplete ? 'bg-gradient-to-r from-emerald-500 to-teal-500' : 'bg-gradient-to-r from-purple-600 to-pink-600'}`}
              style={{ width: `${currentProgress}%` }}
            />
          </div>

          {/* Count button */}
          <button
            onClick={handlePrimaryAction}
            disabled={isFinalComplete}
            className={`w-full py-16 rounded-[2rem] text-5xl transition-all duration-200 mb-5 relative overflow-hidden ${
              isFinalComplete
                ? 'bg-gradient-to-br from-gray-300 to-gray-400 text-gray-600 cursor-not-allowed'
                : isCurrentComplete
                ? 'bg-gradient-to-br from-violet-600 to-fuchsia-600 text-white shadow-xl hover:shadow-2xl hover:shadow-violet-500/30 active:scale-95'
                : 'bg-gradient-to-br from-purple-600 via-pink-600 to-indigo-600 text-white shadow-xl hover:shadow-2xl hover:shadow-purple-500/40 active:scale-95'
            }`}
          >
            {isFinalComplete ? '✓ تم بحمد الله' : isCurrentComplete ? 'التالي ←' : '☝️ سبّح'}
          </button>

          {/* Evidence */}
          <details className="group mb-5 overflow-hidden rounded-2xl border border-violet-200 bg-white/75">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-4 text-violet-800 transition-colors hover:bg-violet-50">
              <span className="flex items-center gap-2">
                <BookOpen size={18} />
                الدليل والمصدر
              </span>
              <span className="text-lg transition-transform duration-200 group-open:rotate-180">⌄</span>
            </summary>
            <div className="border-t border-violet-100 bg-violet-50/60 px-4 py-5">
              <p className="mb-2 text-xs font-semibold text-fuchsia-700">المصدر</p>
              <p className="whitespace-pre-line text-right text-[0.95rem] leading-[2.15] text-violet-950">
                {currentDhikr.source}
              </p>
            </div>
          </details>

          {/* Nav buttons */}
          <div className="flex gap-3">
            <button onClick={() => setCurrentIndex(i => i - 1)} disabled={currentIndex === 0}
              className="flex-1 py-4 bg-purple-100 border border-purple-300 text-purple-700 rounded-2xl disabled:opacity-30 hover:bg-purple-200 transition-all">
              <div className="text-xl">→</div>
              <div className="text-xs mt-0.5">السابق</div>
            </button>
            <button onClick={() => setCurrentIndex(i => i + 1)} disabled={currentIndex === adhkar.length - 1}
              className="flex-1 py-4 bg-purple-100 border border-purple-300 text-purple-700 rounded-2xl disabled:opacity-30 hover:bg-purple-200 transition-all">
              <div className="text-xl">←</div>
              <div className="text-xs mt-0.5">التالي</div>
            </button>
          </div>
        </div>
      </div>

      {allDone && !completionDismissed && (
        <div className="mt-4 bg-gradient-to-br from-violet-600 via-fuchsia-600 to-purple-700 text-white rounded-3xl p-6 text-center shadow-2xl shadow-violet-200">
          <div className="text-5xl mb-3">✓</div>
          <h3 className="text-2xl">تم بحمد الله</h3>
          <p className="text-sm text-white/85 mt-2">هل تريد إعادتها مرة أخرى؟</p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button
              onClick={restartAdhkar}
              className="rounded-2xl bg-white py-3 text-violet-800 transition-transform hover:scale-[1.02] active:scale-95"
            >
              نعم، إعادة
            </button>
            <button
              onClick={() => setCompletionDismissed(true)}
              className="rounded-2xl border border-white/40 bg-white/10 py-3 text-white transition-colors hover:bg-white/20"
            >
              ليس الآن
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Tasbih Screen ────────────────────────────────────────────────────────────
const tasbihOptions = [
  { label: 'سُبْحَانَ اللهِ', target: 33 },
  { label: 'الْحَمْدُ للهِ', target: 33 },
  { label: 'اللهُ أَكْبَرُ', target: 34 },
  { label: 'لا إله إلا الله', target: 100 },
  { label: 'حر', target: 0 },
];

function TasbihScreen() {
  const [count, setCount] = useState(0);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [ripple, setRipple] = useState(false);
  const opt = tasbihOptions[selectedIdx];
  const target = opt.target || Infinity;
  const done = target !== Infinity && count >= target;
  const pct = target !== Infinity ? Math.min((count / target) * 100, 100) : 0;

  const tap = () => {
    if (done) return;
    setCount(c => c + 1);
    setRipple(true);
    setTimeout(() => setRipple(false), 300);
  };

  const r = 100;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;

  return (
    <div className="flex flex-col min-h-screen pb-28 px-4 pt-6" dir="rtl">
      <div className="text-center mb-5">
        <h2 className="text-2xl text-violet-900">السبحة</h2>
        <p className="text-violet-500 text-sm mt-1">اذكر الله كثيراً</p>
      </div>

      {/* Phrase selector */}
      <div className="flex gap-2 overflow-x-auto pb-2 mb-6 no-scrollbar">
        {tasbihOptions.map((o, i) => (
          <button
            key={i}
            onClick={() => { setSelectedIdx(i); setCount(0); }}
            className={`shrink-0 px-4 py-2 rounded-full text-sm border transition-all duration-200 ${
              i === selectedIdx
                ? 'bg-gradient-to-r from-violet-600 to-fuchsia-500 border-violet-500 text-white shadow-md'
                : 'bg-white/80 border-violet-200 text-violet-600 hover:bg-white'
            }`}
          >
            {o.target ? `${o.label} (${o.target})` : 'حر'}
          </button>
        ))}
      </div>

      {/* Circular counter */}
      <div className="flex flex-col items-center flex-1 justify-center">
        <div className="relative mb-8">
          <svg width="260" height="260" viewBox="0 0 260 260" className="-rotate-90">
            <circle cx="130" cy="130" r={r} fill="none" stroke="rgba(124,58,237,0.12)" strokeWidth="12" />
            {target !== Infinity && (
              <circle
                cx="130" cy="130" r={r} fill="none"
                stroke={done ? '#34d399' : 'url(#grad)'}
                strokeWidth="12"
                strokeDasharray={circ}
                strokeDashoffset={offset}
                strokeLinecap="round"
                className="transition-all duration-300"
              />
            )}
            <defs>
              <linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#c084fc" />
                <stop offset="100%" stopColor="#f472b6" />
              </linearGradient>
            </defs>
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <p className="text-violet-500 text-xs mb-1">{opt.label}</p>
            <span className={`text-7xl tabular-nums text-violet-950 transition-all duration-150 ${ripple ? 'scale-110' : 'scale-100'}`}>
              {count}
            </span>
            {target !== Infinity && (
              <p className="text-violet-400 text-sm mt-1">من {target}</p>
            )}
          </div>
        </div>

        {/* Big tap button */}
        <button
          onClick={tap}
          disabled={done}
          className={`w-56 h-56 rounded-full text-4xl transition-all duration-150 relative overflow-hidden shadow-2xl ${
            done
              ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white cursor-default'
              : 'bg-gradient-to-br from-purple-600 via-pink-600 to-indigo-600 text-white active:scale-95 hover:shadow-purple-500/50'
          } ${ripple ? 'scale-95' : 'scale-100'}`}
        >
          <div className="absolute inset-0 bg-gradient-to-t from-black/20 to-white/10 rounded-full" />
          <span className="relative z-10">{done ? '✓' : '📿'}</span>
          {ripple && <div className="absolute inset-0 bg-white/20 rounded-full animate-ping" />}
        </button>

        {done && (
          <p className="text-emerald-300 mt-6 text-lg">تم! بارك الله فيك 🎉</p>
        )}

        <div className="flex gap-4 mt-8 w-full max-w-xs">
          <button onClick={() => setCount(c => Math.max(0, c - 1))}
            className="flex-1 py-3 bg-white/80 border border-violet-200 text-violet-700 rounded-2xl hover:bg-white transition-all">
            تراجع
          </button>
          <button onClick={() => setCount(0)}
            className="flex-1 py-3 bg-white/80 border border-violet-200 text-violet-700 rounded-2xl hover:bg-white transition-all">
            🔄 صفر
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Settings Screen ──────────────────────────────────────────────────────────
function SettingsScreen({
  onBack,
  location,
  onUpdateLocation,
  method,
  onUpdateMethod,
}: {
  onBack: () => void;
  location: LocationData;
  onUpdateLocation: (loc: LocationData) => void;
  method: CalcMethod;
  onUpdateMethod: (m: CalcMethod) => void;
}) {
  const [statusMsg, setStatusMsg] = useState('');
  const [loadingLoc, setLoadingLoc] = useState(false);

  const relocate = () => {
    if (!navigator.geolocation) {
      setStatusMsg('الجهاز لا يدعم التحديد التلقائي، اختر المدينة من القائمة');
      return;
    }
    setLoadingLoc(true);
    setStatusMsg('جاري تحديد موقعك...');
    navigator.geolocation.getCurrentPosition(
      pos => {
        const newLoc: LocationData = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          city: `موقعك الحالي (${pos.coords.latitude.toFixed(2)}, ${pos.coords.longitude.toFixed(2)})`,
          isFallback: false,
        };
        onUpdateLocation(newLoc);
        setLoadingLoc(false);
        setStatusMsg('✓ تم تحديث الموقع بنجاح');
      },
      () => {
        setLoadingLoc(false);
        setStatusMsg('تعذر الوصول للـ GPS — تأكد من تفعيل الموقع أو اختر مدينتك أدناه');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  return (
    <div className="flex flex-col min-h-screen pb-28 px-4 pt-6" dir="rtl">
      <div className="flex items-center justify-between mb-6">
        <button onClick={onBack} className="w-10 h-10 bg-white/80 border border-violet-200 rounded-xl flex items-center justify-center text-violet-700 hover:bg-white transition-all shadow-sm">
          ←
        </button>
        <h2 className="text-xl text-violet-900">الإعدادات</h2>
        <div className="w-10" />
      </div>

      <div className="space-y-4">
        {/* Location */}
        <div className="bg-white/80 backdrop-blur-xl border border-violet-200/70 rounded-2xl p-5 shadow-sm">
          <h3 className="text-violet-950 mb-1">الموقع</h3>
          <p className="text-violet-600 text-sm mb-3">{location.city}</p>
          <button
            onClick={relocate}
            disabled={loadingLoc}
            className="w-full py-3 bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-xl hover:opacity-90 transition-all text-sm disabled:opacity-60"
          >
            {loadingLoc ? '⏳ جاري التحديد...' : '📍 تحديث الموقع تلقائياً (GPS)'}
          </button>
          {statusMsg && <p className="text-xs text-fuchsia-700 mt-2 text-center">{statusMsg}</p>}

          <div className="mt-4 pt-3 border-t border-violet-100">
            <label className="block text-xs text-violet-500 mb-2">أو اختر المدينة يدوياً لضبط المواقيت فوراً:</label>
            <select
              value={presetCities.find(c => c.city === location.city)?.city || ''}
              onChange={e => {
                const selected = presetCities.find(c => c.city === e.target.value);
                if (selected) {
                  onUpdateLocation({ ...selected, isFallback: false });
                  setStatusMsg(`✓ تم ضبط الموقع على ${selected.city}`);
                }
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-violet-200 bg-white text-violet-900 text-sm focus:outline-none focus:border-violet-500"
            >
              <option value="" disabled>-- اختر المدينة --</option>
              {presetCities.map(c => (
                <option key={c.city} value={c.city}>{c.city}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Calculation method */}
        <div className="bg-white/80 backdrop-blur-xl border border-violet-200/70 rounded-2xl p-5 shadow-sm">
          <h3 className="text-violet-950 mb-3">طريقة الحساب</h3>
          <div className="space-y-2">
            {(Object.keys(methodNames) as CalcMethod[]).map(m => (
              <button
                key={m}
                onClick={() => onUpdateMethod(m)}
                className={`w-full text-right px-4 py-3 rounded-xl border transition-all duration-200 ${
                  method === m
                    ? 'bg-violet-100 border-violet-300 text-violet-800'
                    : 'bg-white/60 border-violet-100 text-violet-600 hover:bg-violet-50'
                }`}
              >
                {method === m && <span className="ml-2">✓</span>}
                {methodNames[m]}
              </button>
            ))}
          </div>
        </div>

        {/* Social accounts */}
        <div className="bg-white/80 backdrop-blur-xl border border-violet-200/70 rounded-2xl p-5 shadow-sm">
          <div className="mb-4 text-center">
            <h3 className="text-violet-950">تابعنا على مواقع التواصل</h3>
            <p className="mt-1 text-sm text-violet-500">ابقَ قريبًا من أثر طيب</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {socialAccounts.map(account => {
              const Icon = account.icon;
              return (
                <a
                  key={account.name}
                  href={account.href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={account.handle}
                  className="group flex flex-col items-center gap-2 rounded-2xl border border-violet-100 bg-white/75 p-4 text-center transition-all duration-200 hover:-translate-y-1 hover:border-violet-200 hover:shadow-lg hover:shadow-violet-100"
                >
                  <span className={`flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br ${account.color} text-white shadow-md transition-transform duration-200 group-hover:scale-105`}>
                    {Icon ? <Icon size={21} /> : <span className="text-lg font-semibold" dir="ltr">𝕏</span>}
                  </span>
                  <span className="text-sm text-violet-900">{account.name}</span>
                </a>
              );
            })}
          </div>
        </div>

        {/* Info */}
        <div className="bg-white/60 border border-violet-100 rounded-2xl p-4 text-center backdrop-blur-md">
          <p className="text-violet-600 text-sm">أثر طيب — تطبيق الأذكار والصلاة</p>
          <p className="text-violet-400 text-xs mt-1">نسأل الله القبول والإخلاص</p>
        </div>
      </div>
    </div>
  );
}

// ─── Root App ─────────────────────────────────────────────────────────────────
export default function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [method, setMethod] = useState<CalcMethod>(
    () => (localStorage.getItem('calcMethod') as CalcMethod) || 'egypt'
  );
  const [location, setLocation] = useState<LocationData>(() => {
    const savedLat = localStorage.getItem('lat');
    const savedLng = localStorage.getItem('lng');
    const savedCity = localStorage.getItem('cityName');
    if (savedLat && savedLng) {
      return {
        lat: parseFloat(savedLat),
        lng: parseFloat(savedLng),
        city: savedCity || 'الموقع المحفوظ',
      };
    }
    return { lat: 30.1931, lng: 31.1372, city: 'القليوبية (القناطر الخيرية)', isFallback: true };
  });

  useEffect(() => {
    const savedLat = localStorage.getItem('lat');
    if (!savedLat && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        pos => {
          const loc: LocationData = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            city: 'موقعك الحالي (GPS)',
          };
          setLocation(loc);
          localStorage.setItem('lat', String(loc.lat));
          localStorage.setItem('lng', String(loc.lng));
          localStorage.setItem('cityName', loc.city);
        },
        () => {
          // Keep default Egypt location silently
        },
        { timeout: 6000 }
      );
    }
  }, []);

  const handleUpdateLocation = (loc: LocationData) => {
    setLocation(loc);
    localStorage.setItem('lat', String(loc.lat));
    localStorage.setItem('lng', String(loc.lng));
    localStorage.setItem('cityName', loc.city);
  };

  const handleUpdateMethod = (m: CalcMethod) => {
    setMethod(m);
    localStorage.setItem('calcMethod', m);
  };

  return (
    <div className="min-h-screen bg-white relative overflow-hidden text-foreground" dir="rtl">
      <MosqueBackground />

      <div className="relative z-10 max-w-md mx-auto">
        {screen === 'home' && (
          <HomeScreen
            onSettings={() => setScreen('settings')}
            location={location}
            method={method}
          />
        )}
        {screen === 'adhkar' && <AdhkarScreen />}
        {screen === 'tasbih' && <TasbihScreen />}
        {screen === 'settings' && (
          <SettingsScreen
            onBack={() => setScreen('home')}
            location={location}
            onUpdateLocation={handleUpdateLocation}
            method={method}
            onUpdateMethod={handleUpdateMethod}
          />
        )}
      </div>

      {screen !== 'settings' && <BottomNav screen={screen} setScreen={setScreen} />}

      <style>{`
        @keyframes blob {
          0%, 100% { transform: translate(0,0) scale(1); }
          33% { transform: translate(30px,-50px) scale(1.1); }
          66% { transform: translate(-20px,20px) scale(0.9); }
        }
        .animate-blob { animation: blob 8s infinite; }
        .animation-delay-2000 { animation-delay: 2s; }
        .animation-delay-4000 { animation-delay: 4s; }
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        .tabular-nums { font-variant-numeric: tabular-nums; }
      `}</style>
    </div>
  );
}
