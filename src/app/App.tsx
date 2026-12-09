import { useState, useEffect, useCallback } from 'react';
import {
  Settings,
  BookOpen,
  Instagram,
  Facebook,
  Send,
  MapPin,
  Moon,
  Sun,
  Compass,
  Bell,
  Vibrate,
  Clock,
} from 'lucide-react';

// ─── Prayer Time & Qibla Calculator ───────────────────────────────────────────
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

function formatPrayerTime(decimal: number, use12Hour: boolean): string {
  if (isNaN(decimal)) return '--:--';
  const h24 = Math.floor(decimal) % 24;
  const m = Math.round((decimal - Math.floor(decimal)) * 60);
  const hh24 = m === 60 ? (h24 + 1) % 24 : h24;
  const mm = m === 60 ? 0 : m;
  const mmStr = String(mm).padStart(2, '0');

  if (!use12Hour) {
    return `${String(hh24).padStart(2, '0')}:${mmStr}`;
  }

  const period = hh24 >= 12 ? 'م' : 'ص';
  const hh12 = hh24 % 12 === 0 ? 12 : hh24 % 12;
  return `${hh12}:${mmStr} ${period}`;
}

function calculateQiblaBearing(lat: number, lng: number): number {
  const kaabaLat = toRad(21.422487);
  const kaabaLng = toRad(39.826206);
  const userLat = toRad(lat);
  const userLng = toRad(lng);
  const dLng = kaabaLng - userLng;
  const y = Math.sin(dLng);
  const x = Math.cos(userLat) * Math.tan(kaabaLat) - Math.sin(userLat) * Math.cos(dLng);
  return fixAngle(toDeg(Math.atan2(y, x)));
}

// ─── Types ────────────────────────────────────────────────────────────────────
type Screen = 'home' | 'adhkar' | 'qibla' | 'tasbih' | 'settings';
type AdhkarCategory = 'after_prayer' | 'morning' | 'evening';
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

// ─── Adhkar Data ──────────────────────────────────────────────────────────────
const muslim591Source = `١٣٥ - (٥٩١) حَدَّثَنَا دَاوُدُ بْنُ رُشَيْدٍ ، حَدَّثَنَا الْوَلِيدُ ، عَنِ الْأَوْزَاعِيِّ ، عَنْ أَبِي عَمَّارٍ - اسْمُهُ شَدَّادُ بْنُ عَبْدِ اللهِ -، عَنْ أَبِي أَسْمَاءَ ، عَنْ ثَوْبَانَ قَالَ: « كَانَ رَسُولُ اللهِ ﷺ إِذَا انْصَرَفَ مِنْ صَلَاتِهِ اسْتَغْفَرَ ثَلَاثًا، وَقَالَ: اللَّهُمَّ أَنْتَ السَّلَامُ، وَمِنْكَ السَّلَامُ، تَبَارَكْتَ ذَا الْجَلَالِ وَالْإِكْرَامِ ».
ج2 - ص94 - كتاب صحيح مسلم - باب استحباب الذكر بعد الصلاة`;

const muslim597Source = `١٤٦ - (٥٩٧) عَنْ أَبِي هُرَيْرَةَ عَنْ رَسُولِ اللهِ ﷺ « مَنْ سَبَّحَ اللهَ فِي دُبُرِ كُلِّ صَلَاةٍ ثَلَاثًا وَثَلَاثِينَ، وَحَمِدَ اللهَ ثَلَاثًا وَثَلَاثِينَ، وَكَبَّرَ اللهَ ثَلَاثًا وَثَلَاثِينَ فَتِلْكَ تِسْعَةٌ وَتِسْعُونَ. وَقَالَ تَمَامَ الْمِائَةِ: لَا إِلَهَ إِلَّا اللهُ وَحْدَهُ لَا شَرِيكَ لَهُ لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، غُفِرَتْ خَطَايَاهُ وَإِنْ كَانَتْ مِثْلَ زَبَدِ الْبَحْرِ ».
ج2 - ص98 - كتاب صحيح مسلم`;

const afterPrayerAdhkar: Dhikr[] = [
  { id: 1, text: 'أَسْتَغْفِرُ اللهَ', count: 0, maxCount: 3, countLabel: '3 مرات', source: muslim591Source },
  { id: 2, text: 'اللَّهُمَّ أَنْتَ السَّلَامُ، وَمِنْكَ السَّلَامُ، تَبَارَكْتَ ذَا الْجَلَالِ وَالْإِكْرَامِ.', count: 0, maxCount: 1, countLabel: 'مرة واحدة', source: muslim591Source },
  { id: 3, text: 'لَا إِلَهَ إِلَّا اللهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، اللَّهُمَّ لَا مَانِعَ لِمَا أَعْطَيْتَ وَلَا مُعْطِيَ لِمَا مَنَعْتَ، وَلَا يَنْفَعُ ذَا الْجَدِّ مِنْكَ الْجَدُّ', count: 0, maxCount: 1, countLabel: 'مرة واحدة', source: 'صحيح مسلم (٥٩٣)' },
  { id: 4, text: 'لَا إِلَهَ إِلَّا اللهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ. لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللهِ، لَا إِلَهَ إِلَّا اللهُ وَلَا نَعْبُدُ إِلَّا إِيَّاهُ، لَهُ النِّعْمَةُ وَلَهُ الْفَضْلُ وَلَهُ الثَّنَاءُ الْحَسَنُ. لَا إِلَهَ إِلَّا اللهُ مُخْلِصِينَ لَهُ الدِّينَ وَلَوْ كَرِهَ الْكَافِرُونَ.', note: 'كَانَ رَسُولُ اللهِ ﷺ يُهَلِّلُ بِهِنَّ دُبُرَ كُلِّ صَلَاةٍ.', count: 0, maxCount: 1, countLabel: 'مرة واحدة', source: 'صحيح مسلم (٥٩٤)' },
  { id: 5, title: 'التسبيح', text: 'سُبْحَانَ اللهِ', count: 0, maxCount: 33, countLabel: '33 مرة', source: muslim597Source },
  { id: 51, title: 'التحميد', text: 'الْحَمْدُ للهِ', count: 0, maxCount: 33, countLabel: '33 مرة', source: muslim597Source },
  { id: 52, title: 'التكبير', text: 'اللهُ أَكْبَرُ', count: 0, maxCount: 33, countLabel: '33 مرة', source: muslim597Source },
  { id: 6, text: 'لَا إِلَهَ إِلَّا اللهُ وَحْدَهُ لَا شَرِيكَ لَهُ لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ', count: 0, maxCount: 1, countLabel: 'مرة واحدة', source: muslim597Source },
  { id: 7, title: 'آية الكرسي', text: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ ۚ لَا تَأْخُذُهُ سِنَةٌ وَلَا نَوْمٌ ۚ لَهُ مَا فِي السَّمَاوَاتِ وَمَا فِي الْأَرْضِ ۗ مَنْ ذَا الَّذِي يَشْفَعُ عِنْدَهُ إِلَّا بِإِذْنِهِ ۚ يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ ۖ وَلَا يُحِيطُونَ بِشَيْءٍ مِنْ عِلْمِهِ إِلَّا بِمَا شَاءَ ۚ وَسِعَ كُرْسِيُّهُ السَّمَاوَاتِ وَالْأَرْضَ ۖ وَلَا يَئُودُهُ حِفْظُهُمَا ۚ وَهُوَ الْعَلِيُّ الْعَظِيمُ', count: 0, maxCount: 1, countLabel: 'مرة واحدة', source: 'رواه النسائي في الكبرى (9848)' },
  { id: 8, title: 'سورة الإخلاص', text: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ\nقُلْ هُوَ اللَّهُ أَحَدٌ ۝ اللَّهُ الصَّمَدُ ۝ لَمْ يَلِدْ وَلَمْ يُولَدْ ۝ وَلَمْ يَكُنْ لَهُ كُفُوًا أَحَدٌ', count: 0, maxCount: 1, countLabel: 'مرة واحدة (3 مرات بعد الفجر والمغرب)', source: 'سنن النسائي (1336)' },
  { id: 81, title: 'سورة الفلق', text: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ\nقُلْ أَعُوذُ بِرَبِّ الْفَلَقِ ۝ مِنْ شَرِّ مَا خَلَقَ ۝ وَمِنْ شَرِّ غَاسِقٍ إِذَا وَقَبَ ۝ وَمِنْ شَرِّ النَّفَّاثَاتِ فِي الْعُقَدِ ۝ وَمِنْ شَرِّ حَاسِدٍ إِذَا حَسَدَ', count: 0, maxCount: 1, countLabel: 'مرة واحدة (3 مرات بعد الفجر والمغرب)', source: 'سنن النسائي (1336)' },
  { id: 82, title: 'سورة الناس', text: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ\nقُلْ أَعُوذُ بِرَبِّ النَّاسِ ۝ مَلِكِ النَّاسِ ۝ إِلَٰهِ النَّاسِ ۝ مِنْ شَرِّ الْوَسْوَاسِ الْخَنَّاسِ ۝ الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ ۝ مِنَ الْجِنَّةِ وَالنَّاسِ', count: 0, maxCount: 1, countLabel: 'مرة واحدة (3 مرات بعد الفجر والمغرب)', source: 'سنن النسائي (1336)' },
  { id: 9, text: 'اللَّهُمَّ أَعِنِّي عَلَى ذِكْرِكَ، وَشُكْرِكَ، وَحُسْنِ عِبَادَتِكَ.', count: 0, maxCount: 1, countLabel: 'مرة واحدة', source: 'سنن أبي داود (1522)' },
  { id: 10, text: 'اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْجُبْنِ وَأَعُوذُ بِكَ أَنْ أُرَدَّ إِلَى أَرْذَلِ الْعُمُرِ وَأَعُوذُ بِكَ مِنْ فِتْنَةِ الدُّنْيَا وَأَعُوذُ بِكَ مِنْ عَذَابِ الْقَبْرِ.', count: 0, maxCount: 1, countLabel: 'مرة واحدة', source: 'صحيح البخاري (٢٨٢٢)' },
  { id: 11, text: 'لَا إِلَهَ إِلَّا اللهُ، وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، يُحْيِي وَيُمِيتُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ', count: 0, maxCount: 10, countLabel: '10 مرات بعد الفجر والمغرب', source: 'سنن الترمذي (٣٤٧٤)' },
  { id: 12, text: 'اللَّهمَّ إنِّي أسأَلُكَ عِلمًا نافعًا، ورِزْقًا طيِّبًا، وعمَلًا مُتقَبَّلًا', count: 0, maxCount: 1, countLabel: 'مرة واحدة بعد صلاة الفجر', source: 'سنن ابن ماجه (925)' },
];

const morningAdhkar: Dhikr[] = [
  {
    id: 101,
    title: 'آية الكرسي',
    text: 'أَعُوذُ بِاللهِ السَّمِيعِ الْعَلِيمِ مِنَ الشَّيْطَانِ الرَّجِيمِ\nبِسْمِ اللهِ الرَّحْمَنِ الرَّحِيمِ\nاللّهُ لاَ إِلَـهَ إِلاَّ هُوَ الْحَيُّ الْقَيُّومُ لاَ تَأْخُذُهُ سِنَةٌ وَلاَ نَوْمٌ لَّهُ مَا فِي السَّمَاوَاتِ وَمَا فِي الأَرْضِ مَن ذَا الَّذِي يَشْفَعُ عِنْدَهُ إِلاَّ بِإِذْنِهِ يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ وَلاَ يُحِيطُونَ بِشَيْءٍ مِّنْ عِلْمِهِ إِلاَّ بِمَا شَاء وَسِعَ كُرْسِيُّهُ السَّمَاوَاتِ وَالأَرْضَ وَلاَ يَؤُودُهُ حِفْظُهُمَا وَهُوَ الْعَلِيُّ الْعَظِيمُ.',
    note: 'من قالها حين يصبح أجير من الجن حتى يمسي ومن قالها حين يمسي أجير من الجن حتى يصبح.',
    count: 0,
    maxCount: 1,
    countLabel: 'مرة واحدة',
    source: 'الكتاب والسنة — سورة البقرة (255)',
  },
  {
    id: 102,
    title: 'سورة الإخلاص',
    text: 'بِسْمِ اللهِ الرَّحْمنِ الرَّحِيم\nقُلْ هُوَ ٱللَّهُ أَحَدٌ، ٱللَّهُ ٱلصَّمَدُ، لَمْ يَلِدْ وَلَمْ يُولَدْ، وَلَمْ يَكُن لَّهُۥ كُفُوًا أَحَدٌۢ.',
    note: 'من قالها حين يصبح وحين يمسي كفته من كل شيء (الإخلاص والمعوذتين).',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'الكتاب والسنة',
  },
  {
    id: 103,
    title: 'سورة الفلق',
    text: 'بِسْمِ اللهِ الرَّحْمنِ الرَّحِيم\nقُلْ أَعُوذُ بِرَبِّ ٱلْفَلَقِ، مِن شَرِّ مَا خَلَقَ، وَمِن شَرِّ غَاسِقٍ إِذَا وَقَبَ، وَمِن شَرِّ ٱلنَّفَّٰـٰثَٰـٰتِ فِى ٱلْعُقَدِ، وَمِن شَرِّ حَاسِدٍ إِذَا حَسَدَ.',
    note: 'من قالها حين يصبح وحين يمسي كفته من كل شيء.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'الكتاب والسنة',
  },
  {
    id: 104,
    title: 'سورة الناس',
    text: 'بِسْمِ اللهِ الرَّحْمنِ الرَّحِيم\nقُلْ أَعُوذُ بِرَبِّ ٱلنَّاسِ، مَلِكِ ٱلنَّاسِ، إِلَٰهِ ٱلنَّاسِ، مِن شَرِّ ٱلْوَسْوَاسِ ٱلْخَنَّاسِ، ٱلَّذِى يُوَسْوِسُ فِى صُدُورِ ٱلنَّاسِ، مِنَ ٱلْجِنَّةِ وَٱلنَّاسِ.',
    note: 'من قالها حين يصبح وحين يمسي كفته من كل شيء.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'الكتاب والسنة',
  },
  {
    id: 105,
    text: 'أَصْبَحْنا وَأَصْبَحَ المُـلْكُ لله وَالحَمدُ لله، لا إلهَ إلاّ اللّهُ وَحدَهُ لا شَريكَ لهُ، لهُ المُـلكُ ولهُ الحَمْـد، وهُوَ على كلّ شَيءٍ قدير، رَبِّ أسْـأَلُـكَ خَـيرَ ما في هـذا اليوم وَخَـيرَ ما بَعْـدَه، وَأَعـوذُ بِكَ مِنْ شَـرِّ ما في هـذا اليوم وَشَرِّ ما بَعْـدَه، رَبِّ أَعـوذُ بِكَ مِنَ الْكَسَـلِ وَسـوءِ الْكِـبَر، رَبِّ أَعـوذُ بِكَ مِنْ عَـذابٍ في النّـارِ وَعَـذابٍ في القَـبْر.',
    count: 0,
    maxCount: 1,
    countLabel: 'مرة واحدة',
    source: 'صحيح مسلم',
  },
  {
    id: 106,
    title: 'سيد الاستغفار',
    text: 'اللّهـمَّ أَنْتَ رَبِّـي لا إلهَ إلاّ أَنْتَ، خَلَقْتَنـي وَأَنا عَبْـدُك، وَأَنا عَلـى عَهْـدِكَ وَوَعْـدِكَ ما اسْتَـطَعْـت، أَعـوذُ بِكَ مِنْ شَـرِّ ما صَنَـعْت، أَبـوءُ لَـكَ بِنِعْـمَتِـكَ عَلَـيَّ وَأَبـوءُ بِذَنْـبي فَاغْفـِرْ لي فَإِنَّـهُ لا يَغْـفِرُ الذُّنـوبَ إِلاّ أَنْتَ.',
    note: 'من قالها موقنا بها حين يمسي ومات من ليلته دخل الجنة وكذلك حين يصبح.',
    count: 0,
    maxCount: 1,
    countLabel: 'مرة واحدة',
    source: 'صحيح البخاري',
  },
  {
    id: 107,
    text: 'رَضيـتُ بِاللهِ رَبَّـاً وَبِالإسْلامِ ديـناً وَبِمُحَـمَّدٍ صلى الله عليه وسلم نَبِيّـاً.',
    note: 'من قالها حين يصبح وحين يمسي كان حقا على الله أن يرضيه يوم القيامة.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'سنن أبي داود والترمذي',
  },
  {
    id: 108,
    text: 'بِسـمِ اللهِ الذي لا يَضُـرُّ مَعَ اسمِـهِ شَيءٌ في الأرْضِ وَلا في السّمـاءِ وَهـوَ السّمـيعُ العَلـيم.',
    note: 'لم يضره من الله شيء.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'سنن أبي داود والترمذي',
  },
  {
    id: 109,
    text: 'اللّهُـمَّ بِكَ أَصْـبَحْنا وَبِكَ أَمْسَـينا، وَبِكَ نَحْـيا وَبِكَ نَمُـوتُ وَإِلَـيْكَ النُّـشُور.',
    count: 0,
    maxCount: 1,
    countLabel: 'مرة واحدة',
    source: 'سنن الترمذي',
  },
  {
    id: 110,
    text: 'أَصْبَـحْـنا عَلَى فِطْرَةِ الإسْلاَمِ، وَعَلَى كَلِمَةِ الإِخْلاَصِ، وَعَلَى دِينِ نَبِيِّنَا مُحَمَّدٍ صَلَّى اللهُ عَلَيْهِ وَسَلَّمَ، وَعَلَى مِلَّةِ أَبِينَا إبْرَاهِيمَ حَنِيفاً مُسْلِماً وَمَا كَانَ مِنَ المُشْرِكِينَ.',
    count: 0,
    maxCount: 1,
    countLabel: 'مرة واحدة',
    source: 'مسند أحمد',
  },
  {
    id: 111,
    text: 'سُبْحـانَ اللهِ وَبِحَمْـدِهِ عَدَدَ خَلْـقِه، وَرِضـا نَفْسِـه، وَزِنَـةَ عَـرْشِـه، وَمِـدادَ كَلِمـاتِـه.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'صحيح مسلم',
  },
  {
    id: 112,
    text: 'اللّهُـمَّ عافِـني في بَدَنـي، اللّهُـمَّ عافِـني في سَمْـعي، اللّهُـمَّ عافِـني في بَصَـري، لا إلهَ إلاّ أَنْـتَ اللّهُـمَّ إِنّـي أَعـوذُ بِكَ مِنَ الْكُـفر، وَالفَـقْر، وَأَعـوذُ بِكَ مِنْ عَذابِ القَـبْر، لا إلهَ إلاّ أَنْـتَ.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'سنن أبي داود',
  },
  {
    id: 113,
    text: 'اللّهُـمَّ إِنِّـي أسْـأَلُـكَ العَـفْوَ وَالعـافِـيةَ في الدُّنْـيا وَالآخِـرَة، اللّهُـمَّ إِنِّـي أسْـأَلُـكَ العَـفْوَ وَالعـافِـيةَ في ديني وَدُنْـيايَ وَأهْـلي وَمالـي، اللّهُـمَّ اسْتُـرْ عـوْراتي وَآمِـنْ رَوْعاتـي، اللّهُـمَّ احْفَظْـني مِن بَـينِ يَدَيَّ وَمِن خَلْفـي وَعَن يَمـيني وَعَن شِمـالي، وَمِن فَوْقـي، وَأَعـوذُ بِعَظَمَـتِكَ أَن أُغْـتالَ مِن تَحْتـي.',
    count: 0,
    maxCount: 1,
    countLabel: 'مرة واحدة',
    source: 'سنن أبي داود وابن ماجه',
  },
  {
    id: 114,
    text: 'يَا حَيُّ يَا قيُّومُ بِرَحْمَتِكَ أسْتَغِيثُ أصْلِحْ لِي شَأنِي كُلَّهُ وَلاَ تَكِلْنِي إلَى نَفْسِي طَـرْفَةَ عَيْنٍ.',
    count: 0,
    maxCount: 3,
    countLabel: '3 مرات',
    source: 'المستدرك للحاكم',
  },
  {
    id: 115,
    text: 'اللّهُـمَّ عالِـمَ الغَـيْبِ وَالشّـهادَةِ فاطِـرَ السّماواتِ وَالأرْضِ رَبَّ كـلِّ شَـيءٍ وَمَليـكَه، أَشْهَـدُ أَنْ لا إِلـهَ إِلاّ أَنْت، أَعـوذُ بِكَ مِن شَـرِّ نَفْسـي وَمِن شَـرِّ الشَّيْـطانِ وَشِرْكِهِ، وَأَنْ أَقْتَـرِفَ عَلـى نَفْسـي سوءاً أَوْ أَجُـرَّهُ إِلـى مُسْـلِم.',
    count: 0,
    maxCount: 1,
    countLabel: 'مرة واحدة',
    source: 'سنن الترمذي وأبي داود',
  },
  {
    id: 116,
    text: 'لَا إلَه إلّا اللهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلُّ شَيْءِ قَدِيرِ.',
    count: 0,
    maxCount: 100,
    countLabel: '100 مرة',
    source: 'صحيح البخاري ومسلم',
  },
  {
    id: 117,
    text: 'سُبْحَانَ اللهِ وَبِحَمْدِهِ',
    count: 0,
    maxCount: 100,
    countLabel: '100 مرة',
    source: 'صحيح مسلم',
  },
  {
    id: 118,
    text: 'سُبْحَانَ اللهِ',
    count: 0,
    maxCount: 100,
    countLabel: '100 مرة',
    source: 'الكتاب والسنة',
  },
  {
    id: 119,
    text: 'الْحَمْدُ للهِ',
    count: 0,
    maxCount: 100,
    countLabel: '100 مرة',
    source: 'الكتاب والسنة',
  },
  {
    id: 120,
    text: 'اللهُ أَكْبَرُ',
    count: 0,
    maxCount: 100,
    countLabel: '100 مرة',
    source: 'الكتاب والسنة',
  },
];

const eveningAdhkar: Dhikr[] = [
  {
    id: 201,
    title: 'آية الكرسي',
    text: 'أَعُوذُ بِاللهِ السَّمِيعِ الْعَلِيمِ مِنَ الشَّيْطَانِ الرَّجِيمِ\nبِسْمِ اللهِ الرَّحْمَنِ الرَّحِيمِ\nاللّهُ لاَ إِلَـهَ إِلاَّ هُوَ الْحَيُّ الْقَيُّومُ لاَ تَأْخُذُهُ سِنَةٌ وَلاَ نَوْمٌ لَّهُ مَا فِي السَّمَاوَاتِ وَمَا فِي الأَرْضِ مَن ذَا الَّذِي يَشْفَعُ عِنْدَهُ إِلاَّ بِإِذْنِهِ يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ وَلاَ يُحِيطُونَ بِشَيْءٍ مِّنْ عِلْمِهِ إِلاَّ بِمَا شَاء وَسِعَ كُرْسِيُّهُ السَّمَاوَاتِ وَالأَرْضَ وَلاَ يَؤُودُهُ حِفْظُهُمَا وَهُوَ الْعَلِيُّ الْعَظِيمُ.',
    note: 'من قالها حين يمسي أجير من الجن حتى يصبح.',
    count: 0,
    maxCount: 1,
    countLabel: 'مرة واحدة — البقرة 255',
    source: 'الكتاب والسنة',
  },
  {
    id: 202,
    title: 'سورة الإخلاص',
    text: 'بِسْمِ اللهِ الرَّحْمنِ الرَّحِيم\nقُلْ هُوَ اللَّهُ أَحَدٌ، اللَّهُ الصَّمَدُ، لَمْ يَلِدْ وَلَمْ يُولَدْ، وَلَمْ يَكُن لَّهُ كُفُوًا أَحَدٌ.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'الكتاب والسنة',
  },
  {
    id: 203,
    title: 'سورة الفلق',
    text: 'بِسْمِ اللهِ الرَّحْمنِ الرَّحِيم\nقُلْ أَعُوذُ بِرَبِّ الْفَلَقِ، مِن شَرِّ مَا خَلَقَ، وَمِن شَرِّ غَاسِقٍ إِذَا وَقَبَ، وَمِن شَرِّ النَّفَّـٰثَـٰتِ فِي الْعُقَدِ، وَمِن شَرِّ حَاسِدٍ إِذَا حَسَدَ.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'الكتاب والسنة',
  },
  {
    id: 204,
    title: 'سورة الناس',
    text: 'بِسْمِ اللهِ الرَّحْمنِ الرَّحِيم\nقُلْ أَعُوذُ بِرَبِّ النَّاسِ، مَلِكِ النَّاسِ، إِلَهِ النَّاسِ، مِن شَرِّ الْوَسْوَاسِ الْخَنَّاسِ، الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ، مِنَ الْجِنَّةِ وَالنَّاسِ.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'الكتاب والسنة',
  },
  {
    id: 205,
    text: 'أَمْسَيْـنا وَأَمْسـى المـلكُ لله وَالحَمدُ لله، لا إلهَ إلاّ اللّهُ وَحدَهُ لا شَريكَ لهُ، لهُ المُـلكُ ولهُ الحَمْـد، وهُوَ على كلّ شَيءٍ قدير، رَبِّ أسْـأَلُـكَ خَـيرَ ما في هـذهِ اللَّـيْلَةِ وَخَـيرَ ما بَعْـدَهـا، وَأَعـوذُ بِكَ مِنْ شَـرِّ ما في هـذهِ اللَّـيْلةِ وَشَرِّ ما بَعْـدَهـا، رَبِّ أَعـوذُبِكَ مِنَ الْكَسَـلِ وَسـوءِ الْكِـبَر، رَبِّ أَعـوذُبِكَ مِنْ عَـذابٍ في النّـارِ وَعَـذابٍ في القَـبْر.',
    count: 0,
    maxCount: 1,
    countLabel: 'مرة واحدة',
    source: 'صحيح مسلم',
  },
  {
    id: 206,
    title: 'سيد الاستغفار',
    text: 'اللّهـمَّ أَنْتَ رَبِّـي لا إلهَ إلاّ أَنْتَ، خَلَقْتَنـي وَأَنا عَبْـدُك، وَأَنا عَلـى عَهْـدِكَ وَوَعْـدِكَ ما اسْتَـطَعْـت، أَعـوذُبِكَ مِنْ شَـرِّ ما صَنَـعْت، أَبـوءُ لَـكَ بِنِعْـمَتِـكَ عَلَـيَّ وَأَبـوءُ بِذَنْـبي فَاغْفـِرْ لي فَإِنَّـهُ لا يَغْـفِرُ الذُّنـوبَ إِلاّ أَنْتَ.',
    note: 'من قالها موقنا بها حين يمسي ومات من ليلته دخل الجنة.',
    count: 0,
    maxCount: 1,
    countLabel: 'مرة واحدة',
    source: 'صحيح البخاري',
  },
  {
    id: 207,
    text: 'رَضيـتُ بِاللهِ رَبَّـاً وَبِالإسْلامِ ديـناً وَبِمُحَـمَّدٍ صلى الله عليه وسلم نَبِيّـاً.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'سنن أبي داود والترمذي',
  },
  {
    id: 208,
    text: 'بِسـمِ اللهِ الذي لا يَضُـرُّ مَعَ اسمِـهِ شَيءٌ في الأرْضِ وَلا في السّمـاءِ وَهـوَ السّمـيعُ العَلـيم.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'سنن أبي داود والترمذي',
  },
  {
    id: 209,
    text: 'اللّهُـمَّ بِكَ أَمْسَـينا وَبِكَ أَصْـبَحْنا، وَبِكَ نَحْـيا وَبِكَ نَمُـوتُ وَإِلَـيْكَ الْمَصِيرُ.',
    count: 0,
    maxCount: 1,
    countLabel: 'مرة واحدة',
    source: 'سنن الترمذي',
  },
  {
    id: 210,
    text: 'أَمْسَيْنَا عَلَى فِطْرَةِ الإسْلاَمِ، وَعَلَى كَلِمَةِ الإِخْلاَصِ، وَعَلَى دِينِ نَبِيِّنَا مُحَمَّدٍ صَلَّى اللهُ عَلَيْهِ وَسَلَّمَ، وَعَلَى مِلَّةِ أَبِينَا إبْرَاهِيمَ حَنِيفاً مُسْلِماً وَمَا كَانَ مِنَ المُشْرِكِينَ.',
    count: 0,
    maxCount: 1,
    countLabel: 'مرة واحدة',
    source: 'مسند أحمد',
  },
  {
    id: 211,
    text: 'اللّهُـمَّ عافِـني في بَدَنـي، اللّهُـمَّ عافِـني في سَمْـعي، اللّهُـمَّ عافِـني في بَصَـري، لا إلهَ إلاّ أَنْـتَ.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'سنن أبي داود',
  },
  {
    id: 212,
    text: 'اللّهُـمَّ إِنّـي أَعـوذُبِكَ مِنَ الْكُـفر، وَالفَـقْر، وَأَعـوذُبِكَ مِنْ عَذابِ القَـبْر، لا إلهَ إلاّ أَنْـتَ.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'سنن أبي داود',
  },
  {
    id: 213,
    text: 'اللّهُـمَّ إِنِّـي أسْـأَلُـكَ العَـفْوَ وَالعـافِـيةَ في الدُّنْـيا وَالآخِـرَة، اللّهُـمَّ إِنِّـي أسْـأَلُـكَ العَـفْوَ وَالعـافِـيةَ في ديني وَدُنْـيايَ وَأهْـلي وَمالـي، اللّهُـمَّ اسْتُـرْ عـوْراتي وَآمِـنْ رَوْعاتـي، اللّهُـمَّ احْفَظْـني مِن بَـينِ يَدَيَّ وَمِن خَلْفـي وَعَن يَمـيني وَعَن شِمـالي، وَمِن فَوْقـي، وَأَعـوذُ بِعَظَمَـتِكَ أَن أُغْـتالَ مِن تَحْتـي.',
    count: 0,
    maxCount: 1,
    countLabel: 'مرة واحدة',
    source: 'سنن أبي داود وابن ماجه',
  },
  {
    id: 214,
    text: 'يَا حَيُّ يَا قيُّومُ بِرَحْمَتِكَ أسْتَغِيثُ أصْلِحْ لِي شَأنِي كُلَّهُ وَلاَ تَكِلْنِي إلَى نَفْسِي طُرْفَةَ عَيْنٍ.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'المستدرك للحاكم',
  },
  {
    id: 215,
    text: 'اللّهُـمَّ عالِـمَ الغَـيْبِ وَالشّـهادَةِ فاطِـرَ السّماواتِ وَالأرْضِ رَبَّ كـلِّ شَـيءٍ وَمَليـكَه، أَشْهَـدُ أَنْ لا إِلـهَ إِلاّ أَنْت، أَعـوذُ بِكَ مِن شَـرِّ نَفْسـي وَمِن شَـرِّ الشَّيْـطانِ وَشِـرْكِه، وَأَنْ أَقْتَـرِفَ عَلـى نَفْسـي سوءاً أَوْ أَجُـرَّهُ إِلـى مُسْـلِم.',
    count: 0,
    maxCount: 1,
    countLabel: 'مرة واحدة',
    source: 'سنن الترمذي وأبي داود',
  },
  {
    id: 216,
    text: 'أَعـوذُ بِكَلِمـاتِ اللّهِ التّـامّـاتِ مِنْ شَـرِّ ما خَلَـق.',
    count: 0,
    maxCount: 3,
    countLabel: 'ثلاث مرات',
    source: 'صحيح مسلم',
  },
  {
    id: 217,
    text: 'لَا إلَه إلّا اللهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلُّ شَيْءِ قَدِيرِ.',
    count: 0,
    maxCount: 100,
    countLabel: '100 مرة',
    source: 'صحيح البخاري ومسلم',
  },
  {
    id: 218,
    text: 'سُبْحَانَ اللهِ وَبِحَمْدِهِ',
    count: 0,
    maxCount: 100,
    countLabel: '100 مرة',
    source: 'صحيح مسلم',
  },
  {
    id: 219,
    text: 'سُبْحَانَ اللهِ',
    count: 0,
    maxCount: 100,
    countLabel: '100 مرة',
    source: 'الكتاب والسنة',
  },
  {
    id: 220,
    text: 'الْحَمْدُ للهِ',
    count: 0,
    maxCount: 100,
    countLabel: '100 مرة',
    source: 'الكتاب والسنة',
  },
  {
    id: 221,
    text: 'اللهُ أَكْبَرُ',
    count: 0,
    maxCount: 100,
    countLabel: '100 مرة',
    source: 'الكتاب والسنة',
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
  { name: 'إنستغرام', handle: 'تابعنا على إنستغرام', href: 'https://www.instagram.com/', icon: Instagram, color: 'from-fuchsia-500 to-pink-500' },
  { name: 'فيسبوك', handle: 'تابعنا على فيسبوك', href: 'https://www.facebook.com/', icon: Facebook, color: 'from-blue-600 to-indigo-600' },
  { name: 'X', handle: 'تابعنا على X', href: 'https://x.com/', icon: null, color: 'from-slate-800 to-slate-950' },
  { name: 'تليجرام', handle: 'تابعنا على تليجرام', href: 'https://t.me/', icon: Send, color: 'from-sky-500 to-blue-600' },
];

// ─── Atmospheric mosque background ────────────────────────────────────────────
function MosqueBackground({ darkMode }: { darkMode: boolean }) {
  return (
    <div className="fixed inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
      <div className={`absolute -top-24 -right-28 h-80 w-80 rounded-full blur-3xl animate-blob ${darkMode ? 'bg-fuchsia-900/25' : 'bg-fuchsia-200/45'}`} />
      <div className={`absolute top-1/3 -left-40 h-96 w-96 rounded-full blur-3xl animate-blob animation-delay-2000 ${darkMode ? 'bg-violet-900/25' : 'bg-violet-200/40'}`} />
      <svg
        className={`absolute bottom-0 left-1/2 h-[52vh] min-h-[390px] w-[1100px] max-w-none -translate-x-1/2 ${darkMode ? 'text-violet-300/[0.06]' : 'text-violet-900/[0.075]'}`}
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
      <div className={`absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t ${darkMode ? 'from-[#0f0a1e] via-[#0f0a1e]/80' : 'from-white via-white/80'} to-transparent`} />
    </div>
  );
}

// ─── Header ───────────────────────────────────────────────────────────────────
function AppHeader({
  onSettings,
  darkMode,
  onToggleDarkMode,
}: {
  onSettings: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
}) {
  return (
    <div className="flex items-center justify-between px-5 pt-6 pb-2 relative z-10">
      <button
        onClick={onSettings}
        className={`w-11 h-11 backdrop-blur-xl border rounded-2xl flex items-center justify-center transition-all duration-200 shadow-sm ${
          darkMode
            ? 'bg-slate-900/75 border-violet-700/60 text-violet-300 hover:bg-slate-800'
            : 'bg-white/75 border-violet-200/70 text-violet-700 hover:bg-white shadow-[0_8px_30px_rgba(91,33,182,0.12)]'
        }`}
      >
        <Settings size={20} />
      </button>
      <div className="flex items-center gap-2">
        <div className="w-9 h-9 bg-gradient-to-br from-violet-600 to-fuchsia-500 rounded-full flex items-center justify-center text-white shadow-lg shadow-violet-500/20">
          <BookOpen size={18} />
        </div>
        <h1 className={`text-2xl bg-gradient-to-l bg-clip-text text-transparent ${
          darkMode ? 'from-violet-200 via-fuchsia-300 to-violet-300' : 'from-violet-800 via-fuchsia-700 to-violet-700'
        }`}>
          أثر طيب
        </h1>
      </div>
      <button
        onClick={onToggleDarkMode}
        aria-label="تبديل الوضع الليلي"
        className={`w-11 h-11 backdrop-blur-xl border rounded-2xl flex items-center justify-center transition-all duration-200 shadow-sm ${
          darkMode
            ? 'bg-slate-900/75 border-violet-700/60 text-amber-300 hover:bg-slate-800'
            : 'bg-white/75 border-violet-200/70 text-violet-700 hover:bg-white shadow-[0_8px_30px_rgba(91,33,182,0.12)]'
        }`}
      >
        {darkMode ? <Sun size={20} /> : <Moon size={20} />}
      </button>
    </div>
  );
}

// ─── Bottom Navigation ────────────────────────────────────────────────────────
function BottomNav({
  screen,
  setScreen,
  darkMode,
}: {
  screen: Screen;
  setScreen: (s: Screen) => void;
  darkMode: boolean;
}) {
  const tabs = [
    { id: 'home' as Screen, ar: 'الصلاة', icon: '🕌' },
    { id: 'adhkar' as Screen, ar: 'الأذكار', icon: '📖' },
    { id: 'qibla' as Screen, ar: 'القبلة', icon: '🧭' },
    { id: 'tasbih' as Screen, ar: 'السبحة', icon: '📿' },
  ];
  return (
    <div className="fixed bottom-0 left-0 right-0 z-50">
      <div className="mx-3 mb-4">
        <div className={`backdrop-blur-2xl border rounded-[2rem] p-1.5 flex gap-1 ${
          darkMode
            ? 'bg-slate-900/90 border-violet-800/60 shadow-[0_18px_50px_rgba(0,0,0,0.5)]'
            : 'bg-white/85 border-violet-200/70 shadow-[0_18px_50px_rgba(76,29,149,0.18)]'
        }`}>
          {tabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => setScreen(tab.id)}
              className={`flex-1 flex flex-col items-center gap-1 py-2.5 rounded-[1.5rem] transition-all duration-300 ${
                screen === tab.id
                  ? 'bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white shadow-lg scale-[1.02]'
                  : darkMode
                  ? 'text-violet-300 hover:text-white hover:bg-slate-800/70'
                  : 'text-violet-500 hover:text-violet-800 hover:bg-violet-50'
              }`}
            >
              <span className="text-lg leading-none">{tab.icon}</span>
              <span className="text-[11px]">{tab.ar}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Countdown component ──────────────────────────────────────────────────────
function Countdown({ targetDecimal, darkMode }: { targetDecimal: number; darkMode: boolean }) {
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
      <p className={`text-sm mb-1 ${darkMode ? 'text-violet-300' : 'text-violet-600'}`}>الوقت المتبقي</p>
      <div className="flex items-center justify-center gap-2 dir-ltr" dir="ltr">
        {[hh, mm, ss].map((v, i) => (
          <span key={i} className="flex items-center gap-2">
            <span className={`border backdrop-blur-md px-3 py-2 rounded-xl text-2xl tabular-nums min-w-[3rem] text-center shadow-sm ${
              darkMode
                ? 'bg-slate-800/80 border-violet-700/60 text-white'
                : 'bg-white/75 border-violet-200 text-violet-950'
            }`}>
              {String(v).padStart(2, '0')}
            </span>
            {i < 2 && <span className="text-violet-400 text-xl">:</span>}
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
  use12Hour,
  darkMode,
  onToggleDarkMode,
  preAdhanMinutes,
}: {
  onSettings: () => void;
  location: LocationData;
  method: CalcMethod;
  use12Hour: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  preAdhanMinutes: number;
}) {
  const [times, setTimes] = useState<PrayerTimes | null>(null);
  const [now, setNow] = useState(new Date());
  const [preAdhanBanner, setPreAdhanBanner] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15000);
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

  // Check pre-Adhan reminder in-app + browser notification
  useEffect(() => {
    if (!next || preAdhanMinutes <= 0) {
      setPreAdhanBanner(null);
      return;
    }
    const nowDecimal = now.getHours() + now.getMinutes() / 60;
    let diffMins = (next.decimal - nowDecimal) * 60;
    if (diffMins < 0) diffMins += 24 * 60;

    if (diffMins <= preAdhanMinutes && diffMins > 0) {
      const rounded = Math.ceil(diffMins);
      const msg = `اقترب موعد أذان ${next.ar} (متبقي ${rounded} دقيقة)`;
      setPreAdhanBanner(msg);

      const notifyKey = `notified_${next.key}_${now.toDateString()}`;
      if (!sessionStorage.getItem(notifyKey)) {
        sessionStorage.setItem(notifyKey, '1');
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification('أثر طيب — تنبيه الصلاة', { body: msg });
        }
      }
    } else {
      setPreAdhanBanner(null);
    }
  }, [next, now, preAdhanMinutes]);

  const nowStr = now.toLocaleTimeString('ar-EG', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: use12Hour,
  });
  const hijriDateStr = getHijriDateString(now);

  return (
    <div className="flex flex-col min-h-screen pb-28" dir="rtl">
      <AppHeader onSettings={onSettings} darkMode={darkMode} onToggleDarkMode={onToggleDarkMode} />

      {/* Date & Time */}
      <div className="px-5 pt-3 pb-2 relative z-10 text-center">
        <p className={`text-4xl tabular-nums mb-1 ${darkMode ? 'text-white' : 'text-violet-950'}`} dir="ltr">{nowStr}</p>
        <p className={`text-sm font-medium ${darkMode ? 'text-violet-300' : 'text-violet-600'}`}>{hijriDateStr}</p>
        <button
          onClick={onSettings}
          className={`inline-flex items-center gap-1 text-xs mt-1.5 px-3 py-1 rounded-full transition-colors ${
            darkMode
              ? 'bg-slate-800/90 text-violet-300 hover:bg-slate-800'
              : 'bg-violet-100/80 text-violet-700 hover:bg-violet-200/80'
          }`}
        >
          <MapPin size={12} />
          <span>{location.city}</span>
        </button>
      </div>

      {/* Pre-Adhan Banner */}
      {preAdhanBanner && (
        <div className="px-5 mt-2 relative z-10">
          <div className="bg-gradient-to-r from-amber-500 to-orange-500 text-white rounded-2xl px-4 py-3 text-sm flex items-center justify-center gap-2 shadow-lg">
            <Bell size={16} />
            <span>{preAdhanBanner}</span>
          </div>
        </div>
      )}

      {/* Next Prayer Card */}
      {next && times && (
        <div className="px-5 mt-3 relative z-10">
          <div className="relative">
            <div className="absolute inset-2 bg-gradient-to-r from-violet-400/30 to-fuchsia-400/30 rounded-3xl blur-xl" />
            <div className={`relative backdrop-blur-xl border rounded-3xl p-5 shadow-xl ${
              darkMode
                ? 'bg-gradient-to-br from-slate-900/90 via-violet-950/85 to-slate-900/90 border-violet-700/50'
                : 'bg-gradient-to-br from-white/90 via-violet-50/85 to-fuchsia-50/80 border-white shadow-[0_18px_55px_rgba(109,40,217,0.16)]'
            }`}>
              <p className={`text-sm text-center mb-3 ${darkMode ? 'text-fuchsia-300' : 'text-fuchsia-700'}`}>أقرب صلاة قادمة</p>
              <div className="flex items-center justify-between mb-4">
                <span className="text-4xl">{next.emoji}</span>
                <div className="text-center">
                  <p className={`text-2xl ${darkMode ? 'text-white' : 'text-violet-950'}`}>{next.ar}</p>
                  <p className={`text-lg ${darkMode ? 'text-fuchsia-300' : 'text-fuchsia-700'}`} dir="ltr">
                    {formatPrayerTime(times[next.key], use12Hour)}
                  </p>
                </div>
                <span className="text-4xl opacity-0">{next.emoji}</span>
              </div>
              <Countdown targetDecimal={next.decimal > 24 ? next.decimal - 24 : next.decimal} darkMode={darkMode} />
            </div>
          </div>
        </div>
      )}

      {/* Prayer Times Grid */}
      <div className="px-5 mt-5 relative z-10">
        <h2 className={`text-sm mb-3 text-center ${darkMode ? 'text-violet-300' : 'text-violet-800'}`}>مواقيت الصلاة</h2>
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
                    ? darkMode
                      ? 'bg-gradient-to-br from-violet-900/80 to-fuchsia-900/70 border-fuchsia-500/60 shadow-lg'
                      : 'bg-gradient-to-br from-violet-100/95 to-fuchsia-100/85 border-fuchsia-300/70 shadow-lg shadow-violet-200/60'
                    : isPast
                    ? darkMode
                      ? 'bg-slate-900/50 border-slate-800/80'
                      : 'bg-white/55 backdrop-blur-md border-violet-100/70'
                    : darkMode
                    ? 'bg-slate-900/80 border-violet-800/50'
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
                  <span className={`text-sm ${
                    isPast && !isNext
                      ? darkMode ? 'text-slate-500' : 'text-violet-400'
                      : darkMode ? 'text-violet-200' : 'text-violet-700'
                  }`}>
                    {prayer.ar}
                  </span>
                </div>
                <p className={`text-xl tabular-nums ${
                  isPast && !isNext
                    ? darkMode ? 'text-slate-600' : 'text-violet-300'
                    : isNext
                    ? darkMode ? 'text-fuchsia-300' : 'text-fuchsia-700'
                    : darkMode ? 'text-white' : 'text-violet-950'
                }`} dir="ltr">
                  {times ? formatPrayerTime(t, use12Hour) : '--:--'}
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
function AdhkarScreen({
  darkMode,
  vibrateEnabled,
  onToggleVibrate,
}: {
  darkMode: boolean;
  vibrateEnabled: boolean;
  onToggleVibrate: () => void;
}) {
  const [category, setCategory] = useState<AdhkarCategory>('after_prayer');
  const [adhkarMap, setAdhkarMap] = useState<Record<AdhkarCategory, Dhikr[]>>({
    after_prayer: afterPrayerAdhkar.map(d => ({ ...d })),
    morning: morningAdhkar.map(d => ({ ...d })),
    evening: eveningAdhkar.map(d => ({ ...d })),
  });
  const [indexMap, setIndexMap] = useState<Record<AdhkarCategory, number>>({
    after_prayer: 0,
    morning: 0,
    evening: 0,
  });
  const [completionDismissed, setCompletionDismissed] = useState(false);

  const adhkar = adhkarMap[category];
  const currentIndex = indexMap[category];
  const currentDhikr = adhkar[currentIndex];
  const isCurrentComplete = currentDhikr.count >= currentDhikr.maxCount;
  const currentProgress = (currentDhikr.count / currentDhikr.maxCount) * 100;
  const totalProgress = adhkar.reduce((a, d) => a + d.count, 0);
  const totalMax = adhkar.reduce((a, d) => a + d.maxCount, 0);
  const allDone = totalProgress === totalMax;
  const isFinalComplete = allDone && currentIndex === adhkar.length - 1;

  const triggerHaptic = () => {
    if (vibrateEnabled && typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(35);
    }
  };

  const setCurrentIndex = (updater: number | ((i: number) => number)) => {
    setIndexMap(prev => ({
      ...prev,
      [category]: typeof updater === 'function' ? updater(prev[category]) : updater,
    }));
  };

  const handlePrimaryAction = () => {
    triggerHaptic();
    if (!isCurrentComplete) {
      setAdhkarMap(prev => ({
        ...prev,
        [category]: prev[category].map(d =>
          d.id === currentDhikr.id ? { ...d, count: d.count + 1 } : d
        ),
      }));
      return;
    }

    if (currentIndex < adhkar.length - 1) {
      setCurrentIndex(i => i + 1);
    }
  };

  const restartAdhkar = () => {
    const base =
      category === 'after_prayer'
        ? afterPrayerAdhkar
        : category === 'morning'
        ? morningAdhkar
        : eveningAdhkar;
    setAdhkarMap(prev => ({
      ...prev,
      [category]: base.map(d => ({ ...d, count: 0 })),
    }));
    setCurrentIndex(0);
    setCompletionDismissed(false);
  };

  const categoryTabs: { id: AdhkarCategory; label: string; emoji: string }[] = [
    { id: 'after_prayer', label: 'بعد الصلاة', emoji: '🕌' },
    { id: 'morning', label: 'الصباح', emoji: '🌤️' },
    { id: 'evening', label: 'المساء', emoji: '🌙' },
  ];

  return (
    <div className="flex flex-col min-h-screen pb-28 px-4 pt-5" dir="rtl">
      {/* Header + Vibrate Quick Toggle */}
      <div className="flex items-center justify-between mb-4">
        <div className="w-10" />
        <div className="text-center">
          <h2 className={`text-2xl ${darkMode ? 'text-white' : 'text-violet-900'}`}>الأذكار</h2>
          <p className={`text-xs mt-0.5 ${darkMode ? 'text-violet-300' : 'text-violet-500'}`}>﴿فَاذْكُرُونِي أَذْكُرْكُمْ﴾</p>
        </div>
        <button
          onClick={() => {
            onToggleVibrate();
            if (!vibrateEnabled && navigator.vibrate) navigator.vibrate(40);
          }}
          title="تفعيل/إيقاف الاهتزاز"
          className={`px-3 py-2 rounded-2xl border flex items-center gap-1.5 text-xs transition-all ${
            vibrateEnabled
              ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white border-transparent shadow-md'
              : darkMode
              ? 'bg-slate-900/80 border-slate-700 text-slate-400'
              : 'bg-white/80 border-violet-200 text-violet-500'
          }`}
        >
          <Vibrate size={15} />
          <span>{vibrateEnabled ? 'اهتزاز' : 'صامت'}</span>
        </button>
      </div>

      {/* Category Switcher */}
      <div className={`grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl border mb-4 ${
        darkMode ? 'bg-slate-900/85 border-violet-800/60' : 'bg-white/80 border-violet-200/70'
      }`}>
        {categoryTabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => {
              setCategory(tab.id);
              setCompletionDismissed(false);
            }}
            className={`py-2.5 px-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-all ${
              category === tab.id
                ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white shadow-md'
                : darkMode
                ? 'text-violet-300 hover:bg-slate-800'
                : 'text-violet-700 hover:bg-violet-50'
            }`}
          >
            <span>{tab.emoji}</span>
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Overall progress */}
      <div className={`backdrop-blur-xl border rounded-2xl p-3.5 mb-4 shadow-sm ${
        darkMode ? 'bg-slate-900/80 border-violet-800/50' : 'bg-white/80 border-violet-200/70'
      }`}>
        <div className={`flex justify-between text-xs mb-2 ${darkMode ? 'text-violet-300' : 'text-violet-700'}`}>
          <span>التقدم الكلي</span>
          <span>{totalProgress} / {totalMax}</span>
        </div>
        <div className={`w-full rounded-full h-2.5 overflow-hidden ${darkMode ? 'bg-slate-800' : 'bg-violet-100'}`}>
          <div
            className="bg-gradient-to-r from-amber-400 to-yellow-400 h-full rounded-full transition-all duration-500"
            style={{ width: `${(totalProgress / totalMax) * 100}%` }}
          />
        </div>
        <div className="flex gap-1 mt-2.5">
          {adhkar.map((d, i) => (
            <div key={d.id} className={`h-1.5 flex-1 rounded-full transition-all duration-500 ${
              d.count >= d.maxCount
                ? 'bg-fuchsia-500'
                : i === currentIndex
                ? 'bg-violet-500'
                : darkMode
                ? 'bg-slate-800'
                : 'bg-violet-100'
            }`} />
          ))}
        </div>
      </div>

      {/* Dhikr card */}
      <div className="relative flex-1">
        <div className="absolute inset-0 bg-gradient-to-br from-purple-500/20 to-pink-500/20 rounded-[2.5rem] blur-2xl" />
        <div className={`relative rounded-[2.5rem] shadow-2xl p-6 border-2 ${
          darkMode
            ? 'bg-gradient-to-br from-slate-900/95 via-violet-950/90 to-slate-900/95 border-violet-800/50'
            : 'bg-gradient-to-br from-white/95 via-purple-50/95 to-pink-50/95 border-white/50'
        }`}>
          <div className="absolute -top-4 left-1/2 -translate-x-1/2">
            <div className="bg-gradient-to-r from-purple-600 to-pink-600 text-white px-5 py-1.5 rounded-full text-xs shadow-xl whitespace-nowrap">
              ذكر {currentIndex + 1} من {adhkar.length}
            </div>
          </div>

          <div className="text-center mb-5 mt-6 min-h-[120px] flex flex-col items-center justify-center">
            {currentDhikr.title && (
              <h3 className={`mb-3 rounded-full px-4 py-1.5 text-sm ${
                darkMode ? 'bg-violet-900/80 text-violet-200' : 'bg-violet-100 text-violet-800'
              }`}>
                {currentDhikr.title}
              </h3>
            )}
            <p className={`whitespace-pre-line text-[1.45rem] leading-[2] ${
              darkMode
                ? 'text-white'
                : 'text-transparent bg-gradient-to-br from-purple-900 via-pink-800 to-indigo-900 bg-clip-text'
            }`}>
              {currentDhikr.text}
            </p>
            {currentDhikr.note && (
              <p className={`mt-4 rounded-2xl border px-4 py-2.5 text-sm leading-7 ${
                darkMode
                  ? 'border-amber-700/50 bg-amber-950/40 text-amber-200'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}>
                {currentDhikr.note}
              </p>
            )}
          </div>

          {/* Counter */}
          <div className={`rounded-2xl p-4 mb-5 text-center border ${
            darkMode
              ? 'bg-slate-800/70 border-violet-800/50'
              : 'bg-gradient-to-br from-purple-50 to-pink-50 border-purple-100'
          }`}>
            <span className={`text-6xl bg-clip-text text-transparent bg-gradient-to-br ${
              isCurrentComplete
                ? 'from-emerald-500 to-teal-500'
                : darkMode
                ? 'from-violet-300 to-fuchsia-300'
                : 'from-purple-700 to-pink-700'
            }`}>
              {currentDhikr.count}
            </span>
            <p className={`text-xs mt-1 ${darkMode ? 'text-violet-300' : 'text-purple-500'}`}>{currentDhikr.countLabel}</p>
          </div>

          {/* Progress bar */}
          <div className={`w-full rounded-full h-3.5 mb-5 overflow-hidden ${darkMode ? 'bg-slate-800' : 'bg-purple-200'}`}>
            <div
              className={`h-full rounded-full transition-all duration-500 ${isCurrentComplete ? 'bg-gradient-to-r from-emerald-500 to-teal-500' : 'bg-gradient-to-r from-purple-600 to-pink-600'}`}
              style={{ width: `${currentProgress}%` }}
            />
          </div>

          {/* Count button */}
          <button
            onClick={handlePrimaryAction}
            disabled={isFinalComplete}
            className={`w-full py-12 rounded-[2rem] text-4xl transition-all duration-200 mb-5 relative overflow-hidden ${
              isFinalComplete
                ? 'bg-gradient-to-br from-gray-400 to-gray-500 text-gray-200 cursor-not-allowed'
                : isCurrentComplete
                ? 'bg-gradient-to-br from-violet-600 to-fuchsia-600 text-white shadow-xl active:scale-95'
                : 'bg-gradient-to-br from-purple-600 via-pink-600 to-indigo-600 text-white shadow-xl active:scale-95'
            }`}
          >
            {isFinalComplete ? '✓ تم بحمد الله' : isCurrentComplete ? 'التالي ←' : '☝️ سبّح'}
          </button>

          {/* Evidence */}
          <details className={`group mb-4 overflow-hidden rounded-2xl border ${
            darkMode ? 'border-violet-800/60 bg-slate-800/60' : 'border-violet-200 bg-white/75'
          }`}>
            <summary className={`flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-sm transition-colors ${
              darkMode ? 'text-violet-200 hover:bg-slate-800' : 'text-violet-800 hover:bg-violet-50'
            }`}>
              <span className="flex items-center gap-2">
                <BookOpen size={16} />
                الدليل والمصدر
              </span>
              <span className="text-lg transition-transform duration-200 group-open:rotate-180">⌄</span>
            </summary>
            <div className={`border-t px-4 py-4 ${
              darkMode ? 'border-violet-800/50 bg-slate-900/60' : 'border-violet-100 bg-violet-50/60'
            }`}>
              <p className={`whitespace-pre-line text-right text-xs leading-[2] ${darkMode ? 'text-violet-200' : 'text-violet-950'}`}>
                {currentDhikr.source}
              </p>
            </div>
          </details>

          {/* Nav buttons */}
          <div className="flex gap-3">
            <button onClick={() => setCurrentIndex(i => i - 1)} disabled={currentIndex === 0}
              className={`flex-1 py-3.5 border rounded-2xl disabled:opacity-30 transition-all ${
                darkMode
                  ? 'bg-slate-800 border-violet-700/60 text-violet-200 hover:bg-slate-700'
                  : 'bg-purple-100 border-purple-300 text-purple-700 hover:bg-purple-200'
              }`}>
              <div className="text-lg">→</div>
              <div className="text-xs mt-0.5">السابق</div>
            </button>
            <button onClick={() => setCurrentIndex(i => i + 1)} disabled={currentIndex === adhkar.length - 1}
              className={`flex-1 py-3.5 border rounded-2xl disabled:opacity-30 transition-all ${
                darkMode
                  ? 'bg-slate-800 border-violet-700/60 text-violet-200 hover:bg-slate-700'
                  : 'bg-purple-100 border-purple-300 text-purple-700 hover:bg-purple-200'
              }`}>
              <div className="text-lg">←</div>
              <div className="text-xs mt-0.5">التالي</div>
            </button>
          </div>
        </div>
      </div>

      {allDone && !completionDismissed && (
        <div className="mt-4 bg-gradient-to-br from-violet-600 via-fuchsia-600 to-purple-700 text-white rounded-3xl p-6 text-center shadow-2xl">
          <div className="text-4xl mb-2">✓</div>
          <h3 className="text-xl">تم بحمد الله</h3>
          <p className="text-xs text-white/85 mt-1">هل تريد إعادتها مرة أخرى؟</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              onClick={restartAdhkar}
              className="rounded-2xl bg-white py-2.5 text-sm text-violet-800 active:scale-95"
            >
              نعم، إعادة
            </button>
            <button
              onClick={() => setCompletionDismissed(true)}
              className="rounded-2xl border border-white/40 bg-white/10 py-2.5 text-sm text-white"
            >
              ليس الآن
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Qibla Screen ─────────────────────────────────────────────────────────────
function QiblaScreen({ location, darkMode }: { location: LocationData; darkMode: boolean }) {
  const [heading, setHeading] = useState<number | null>(null);
  const [sensorError, setSensorError] = useState(false);

  const qiblaAngle = Math.round(calculateQiblaBearing(location.lat, location.lng));

  useEffect(() => {
    const handleOrientation = (event: DeviceOrientationEvent) => {
      const ev = event as DeviceOrientationEvent & { webkitCompassHeading?: number };
      if (typeof ev.webkitCompassHeading === 'number') {
        setHeading(ev.webkitCompassHeading);
        setSensorError(false);
      } else if (typeof event.alpha === 'number') {
        setHeading(fixAngle(360 - event.alpha));
        setSensorError(false);
      }
    };

    window.addEventListener('deviceorientationabsolute', handleOrientation as EventListener, true);
    window.addEventListener('deviceorientation', handleOrientation, true);

    const timer = setTimeout(() => {
      setHeading(prev => {
        if (prev === null) setSensorError(true);
        return prev;
      });
    }, 2500);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('deviceorientationabsolute', handleOrientation as EventListener, true);
      window.removeEventListener('deviceorientation', handleOrientation, true);
    };
  }, []);

  const requestCompassPermission = async () => {
    const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof DOE?.requestPermission === 'function') {
      try {
        const res = await DOE.requestPermission();
        if (res === 'granted') setSensorError(false);
      } catch {
        setSensorError(true);
      }
    }
  };

  const arrowRotation = heading !== null ? fixAngle(qiblaAngle - heading) : qiblaAngle;
  const isAligned = heading !== null && (arrowRotation <= 6 || arrowRotation >= 354);

  return (
    <div className="flex flex-col min-h-screen pb-28 px-5 pt-6" dir="rtl">
      <div className="text-center mb-6">
        <h2 className={`text-2xl ${darkMode ? 'text-white' : 'text-violet-900'}`}>اتجاه القبلة</h2>
        <p className={`text-sm mt-1 ${darkMode ? 'text-violet-300' : 'text-violet-500'}`}>﴿فَوَلِّ وَجْهَكَ شَطْرَ الْمَسْجِدِ الْحَرَامِ﴾</p>
      </div>

      {/* Location & Angle Info */}
      <div className={`backdrop-blur-xl border rounded-2xl p-4 mb-6 text-center shadow-sm ${
        darkMode ? 'bg-slate-900/80 border-violet-800/50' : 'bg-white/80 border-violet-200/70'
      }`}>
        <p className={`text-xs mb-1 ${darkMode ? 'text-violet-300' : 'text-violet-500'}`}>الموقع الحالي: {location.city}</p>
        <p className={`text-xl font-semibold ${darkMode ? 'text-fuchsia-300' : 'text-violet-900'}`}>
          زاوية القبلة: <span dir="ltr">{qiblaAngle}°</span> من الشمال
        </p>
      </div>

      {/* Compass Dial */}
      <div className="flex-1 flex flex-col items-center justify-center">
        <div className="relative w-72 h-72 flex items-center justify-center">
          <div className={`absolute inset-0 rounded-full blur-2xl transition-all duration-300 ${
            isAligned ? 'bg-emerald-500/35' : 'bg-violet-500/20'
          }`} />

          <div
            className={`relative w-68 h-68 rounded-full border-4 flex items-center justify-center shadow-2xl transition-colors duration-300 ${
              isAligned
                ? 'border-emerald-500'
                : darkMode
                ? 'border-violet-700/70 bg-slate-900/90'
                : 'border-violet-200 bg-white/90'
            }`}
            style={{ width: '272px', height: '272px' }}
          >
            {/* Cardinal Directions */}
            <span className="absolute top-3 text-xs font-bold text-rose-500">N</span>
            <span className={`absolute bottom-3 text-xs ${darkMode ? 'text-slate-400' : 'text-violet-400'}`}>S</span>
            <span className={`absolute right-3 text-xs ${darkMode ? 'text-slate-400' : 'text-violet-400'}`}>E</span>
            <span className={`absolute left-3 text-xs ${darkMode ? 'text-slate-400' : 'text-violet-400'}`}>W</span>

            {/* Rotating Qibla Pointer */}
            <div
              className="w-full h-full flex flex-col items-center justify-start pt-6 transition-transform duration-200 ease-out"
              style={{ transform: `rotate(${arrowRotation}deg)` }}
            >
              <div className="text-3xl mb-1">🕋</div>
              <div className={`w-1.5 h-20 rounded-full ${isAligned ? 'bg-emerald-500' : 'bg-gradient-to-b from-fuchsia-500 to-violet-600'}`} />
            </div>

            {/* Center Dot */}
            <div className="absolute w-5 h-5 rounded-full bg-gradient-to-br from-violet-600 to-fuchsia-500 border-2 border-white shadow" />
          </div>
        </div>

        <div className="mt-6 text-center">
          {isAligned ? (
            <p className="text-emerald-500 font-semibold text-lg">✓ أنت الآن باتجاه القبلة تماماً</p>
          ) : heading !== null ? (
            <p className={`text-sm ${darkMode ? 'text-violet-300' : 'text-violet-700'}`}>
              حرّك الهاتف أفقياً حتى تتطابق الكعبة مع أعلى الشاشة
            </p>
          ) : (
            <div className="space-y-2">
              <p className={`text-xs ${darkMode ? 'text-amber-300' : 'text-amber-700'}`}>
                {sensorError
                  ? 'حساس البوصلة غير متاح أو يحتاج معايرة — السهم يشير لزاوية القبلة من الشمال الجغرافي'
                  : 'جاري قراءة حساس البوصلة...'}
              </p>
              <button
                onClick={requestCompassPermission}
                className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs inline-flex items-center gap-1.5"
              >
                <Compass size={14} />
                <span>تفعيل البوصلة</span>
              </button>
            </div>
          )}
        </div>
      </div>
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

function TasbihScreen({
  darkMode,
  vibrateEnabled,
  onToggleVibrate,
}: {
  darkMode: boolean;
  vibrateEnabled: boolean;
  onToggleVibrate: () => void;
}) {
  const [count, setCount] = useState(0);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [ripple, setRipple] = useState(false);
  const opt = tasbihOptions[selectedIdx];
  const target = opt.target || Infinity;
  const done = target !== Infinity && count >= target;
  const pct = target !== Infinity ? Math.min((count / target) * 100, 100) : 0;

  const tap = () => {
    if (done) return;
    if (vibrateEnabled && typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(35);
    }
    setCount(c => c + 1);
    setRipple(true);
    setTimeout(() => setRipple(false), 300);
  };

  const r = 100;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;

  return (
    <div className="flex flex-col min-h-screen pb-28 px-4 pt-6" dir="rtl">
      <div className="flex items-center justify-between mb-5">
        <div className="w-16" />
        <div className="text-center">
          <h2 className={`text-2xl ${darkMode ? 'text-white' : 'text-violet-900'}`}>السبحة</h2>
          <p className={`text-sm mt-1 ${darkMode ? 'text-violet-300' : 'text-violet-500'}`}>اذكر الله كثيراً</p>
        </div>
        <button
          onClick={onToggleVibrate}
          className={`px-3 py-2 rounded-2xl border flex items-center gap-1 text-xs transition-all ${
            vibrateEnabled
              ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white border-transparent'
              : darkMode
              ? 'bg-slate-900/80 border-slate-700 text-slate-400'
              : 'bg-white/80 border-violet-200 text-violet-500'
          }`}
        >
          <Vibrate size={14} />
          <span>{vibrateEnabled ? 'اهتزاز' : 'صامت'}</span>
        </button>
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
                : darkMode
                ? 'bg-slate-900/80 border-violet-800/60 text-violet-300 hover:bg-slate-800'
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
            <circle cx="130" cy="130" r={r} fill="none" stroke={darkMode ? 'rgba(139,92,246,0.22)' : 'rgba(124,58,237,0.12)'} strokeWidth="12" />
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
            <p className={`text-xs mb-1 ${darkMode ? 'text-violet-300' : 'text-violet-500'}`}>{opt.label}</p>
            <span className={`text-7xl tabular-nums transition-all duration-150 ${darkMode ? 'text-white' : 'text-violet-950'} ${ripple ? 'scale-110' : 'scale-100'}`}>
              {count}
            </span>
            {target !== Infinity && (
              <p className={`text-sm mt-1 ${darkMode ? 'text-violet-400' : 'text-violet-400'}`}>من {target}</p>
            )}
          </div>
        </div>

        {/* Big tap button */}
        <button
          onClick={tap}
          disabled={done}
          className={`w-52 h-52 rounded-full text-4xl transition-all duration-150 relative overflow-hidden shadow-2xl ${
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
          <p className="text-emerald-400 mt-6 text-lg">تم! بارك الله فيك 🎉</p>
        )}

        <div className="flex gap-4 mt-8 w-full max-w-xs">
          <button onClick={() => setCount(c => Math.max(0, c - 1))}
            className={`flex-1 py-3 border rounded-2xl transition-all ${
              darkMode
                ? 'bg-slate-900/80 border-violet-800/60 text-violet-300 hover:bg-slate-800'
                : 'bg-white/80 border-violet-200 text-violet-700 hover:bg-white'
            }`}>
            تراجع
          </button>
          <button onClick={() => setCount(0)}
            className={`flex-1 py-3 border rounded-2xl transition-all ${
              darkMode
                ? 'bg-slate-900/80 border-violet-800/60 text-violet-300 hover:bg-slate-800'
                : 'bg-white/80 border-violet-200 text-violet-700 hover:bg-white'
            }`}>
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
  use12Hour,
  onToggle12Hour,
  vibrateEnabled,
  onToggleVibrate,
  darkMode,
  onToggleDarkMode,
  preAdhanMinutes,
  onUpdatePreAdhanMinutes,
}: {
  onBack: () => void;
  location: LocationData;
  onUpdateLocation: (loc: LocationData) => void;
  method: CalcMethod;
  onUpdateMethod: (m: CalcMethod) => void;
  use12Hour: boolean;
  onToggle12Hour: () => void;
  vibrateEnabled: boolean;
  onToggleVibrate: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  preAdhanMinutes: number;
  onUpdatePreAdhanMinutes: (mins: number) => void;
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

  const handleSelectPreAdhan = async (mins: number) => {
    onUpdatePreAdhanMinutes(mins);
    if (mins > 0 && 'Notification' in window && Notification.permission === 'default') {
      await Notification.requestPermission();
    }
  };

  const cardClass = darkMode
    ? 'bg-slate-900/85 backdrop-blur-xl border border-violet-800/50 rounded-2xl p-5 shadow-sm'
    : 'bg-white/80 backdrop-blur-xl border border-violet-200/70 rounded-2xl p-5 shadow-sm';

  return (
    <div className="flex flex-col min-h-screen pb-28 px-4 pt-6" dir="rtl">
      <div className="flex items-center justify-between mb-6">
        <button
          onClick={onBack}
          className={`w-10 h-10 border rounded-xl flex items-center justify-center transition-all shadow-sm ${
            darkMode
              ? 'bg-slate-900/85 border-violet-700/60 text-violet-300 hover:bg-slate-800'
              : 'bg-white/80 border-violet-200 text-violet-700 hover:bg-white'
          }`}
        >
          ←
        </button>
        <h2 className={`text-xl ${darkMode ? 'text-white' : 'text-violet-900'}`}>الإعدادات</h2>
        <div className="w-10" />
      </div>

      <div className="space-y-4">
        {/* General App Toggles: Dark Mode, 12-Hour, Vibration */}
        <div className={cardClass}>
          <h3 className={`mb-3 font-medium ${darkMode ? 'text-white' : 'text-violet-950'}`}>تفضيلات العرض والتفاعل</h3>
          <div className="space-y-3">
            {/* Dark Mode */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                {darkMode ? <Moon size={18} className="text-amber-300" /> : <Sun size={18} className="text-violet-600" />}
                <div>
                  <p className={`text-sm ${darkMode ? 'text-violet-100' : 'text-violet-900'}`}>الوضع الليلي (الداكن)</p>
                  <p className={`text-xs ${darkMode ? 'text-violet-400' : 'text-violet-500'}`}>مظهر مريح للعين في الإضاءة المنخفضة</p>
                </div>
              </div>
              <button
                onClick={onToggleDarkMode}
                className={`w-12 h-7 rounded-full transition-colors p-1 ${darkMode ? 'bg-violet-600' : 'bg-violet-200'}`}
              >
                <div className={`w-5 h-5 rounded-full bg-white transition-transform ${darkMode ? '-translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>

            {/* 12-Hour Format */}
            <div className="flex items-center justify-between pt-2 border-t border-violet-500/10">
              <div className="flex items-center gap-2.5">
                <Clock size={18} className={darkMode ? 'text-fuchsia-300' : 'text-violet-600'} />
                <div>
                  <p className={`text-sm ${darkMode ? 'text-violet-100' : 'text-violet-900'}`}>نظام الـ 12 ساعة للأذان</p>
                  <p className={`text-xs ${darkMode ? 'text-violet-400' : 'text-violet-500'}`}>عرض الأوقات بصيغة (ص / م)</p>
                </div>
              </div>
              <button
                onClick={onToggle12Hour}
                className={`w-12 h-7 rounded-full transition-colors p-1 ${use12Hour ? 'bg-violet-600' : darkMode ? 'bg-slate-700' : 'bg-violet-200'}`}
              >
                <div className={`w-5 h-5 rounded-full bg-white transition-transform ${use12Hour ? '-translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>

            {/* Vibration */}
            <div className="flex items-center justify-between pt-2 border-t border-violet-500/10">
              <div className="flex items-center gap-2.5">
                <Vibrate size={18} className={darkMode ? 'text-fuchsia-300' : 'text-violet-600'} />
                <div>
                  <p className={`text-sm ${darkMode ? 'text-violet-100' : 'text-violet-900'}`}>الاهتزاز عند الذكر والتسبيح</p>
                  <p className={`text-xs ${darkMode ? 'text-violet-400' : 'text-violet-500'}`}>هزة خفيفة عند الضغط على عداد الذكر</p>
                </div>
              </div>
              <button
                onClick={onToggleVibrate}
                className={`w-12 h-7 rounded-full transition-colors p-1 ${vibrateEnabled ? 'bg-violet-600' : darkMode ? 'bg-slate-700' : 'bg-violet-200'}`}
              >
                <div className={`w-5 h-5 rounded-full bg-white transition-transform ${vibrateEnabled ? '-translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>
          </div>
        </div>

        {/* Pre-Adhan Notification */}
        <div className={cardClass}>
          <div className="flex items-center gap-2 mb-1">
            <Bell size={18} className={darkMode ? 'text-amber-300' : 'text-fuchsia-600'} />
            <h3 className={`font-medium ${darkMode ? 'text-white' : 'text-violet-950'}`}>تنبيه قبل الأذان</h3>
          </div>
          <p className={`text-xs mb-3 ${darkMode ? 'text-violet-300' : 'text-violet-500'}`}>
            اختر المدة التي تريد تلقي إشعار فيها قبل دخول وقت الصلاة:
          </p>
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'إيقاف', mins: 0 },
              { label: '5 دقائق', mins: 5 },
              { label: '10 دقائق', mins: 10 },
              { label: '15 دقيقة', mins: 15 },
              { label: '20 دقيقة', mins: 20 },
              { label: '30 دقيقة', mins: 30 },
            ].map(opt => (
              <button
                key={opt.mins}
                onClick={() => handleSelectPreAdhan(opt.mins)}
                className={`py-2.5 px-2 rounded-xl text-xs border transition-all ${
                  preAdhanMinutes === opt.mins
                    ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white border-transparent shadow-md'
                    : darkMode
                    ? 'bg-slate-800/80 border-violet-800/50 text-violet-300 hover:bg-slate-800'
                    : 'bg-white/70 border-violet-200 text-violet-700 hover:bg-violet-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Location */}
        <div className={cardClass}>
          <h3 className={`mb-1 font-medium ${darkMode ? 'text-white' : 'text-violet-950'}`}>الموقع</h3>
          <p className={`text-sm mb-3 ${darkMode ? 'text-violet-300' : 'text-violet-600'}`}>{location.city}</p>
          <button
            onClick={relocate}
            disabled={loadingLoc}
            className="w-full py-3 bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-xl hover:opacity-90 transition-all text-sm disabled:opacity-60"
          >
            {loadingLoc ? '⏳ جاري التحديد...' : '📍 تحديث الموقع تلقائياً (GPS)'}
          </button>
          {statusMsg && <p className={`text-xs mt-2 text-center ${darkMode ? 'text-fuchsia-300' : 'text-fuchsia-700'}`}>{statusMsg}</p>}

          <div className={`mt-4 pt-3 border-t ${darkMode ? 'border-violet-800/50' : 'border-violet-100'}`}>
            <label className={`block text-xs mb-2 ${darkMode ? 'text-violet-300' : 'text-violet-500'}`}>أو اختر المدينة يدوياً لضبط المواقيت فوراً:</label>
            <select
              value={presetCities.find(c => c.city === location.city)?.city || ''}
              onChange={e => {
                const selected = presetCities.find(c => c.city === e.target.value);
                if (selected) {
                  onUpdateLocation({ ...selected, isFallback: false });
                  setStatusMsg(`✓ تم ضبط الموقع على ${selected.city}`);
                }
              }}
              className={`w-full px-3 py-2.5 rounded-xl border text-sm focus:outline-none ${
                darkMode
                  ? 'bg-slate-800 border-violet-700 text-white'
                  : 'bg-white border-violet-200 text-violet-900 focus:border-violet-500'
              }`}
            >
              <option value="" disabled>-- اختر المدينة --</option>
              {presetCities.map(c => (
                <option key={c.city} value={c.city}>{c.city}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Calculation method */}
        <div className={cardClass}>
          <h3 className={`mb-3 font-medium ${darkMode ? 'text-white' : 'text-violet-950'}`}>طريقة الحساب</h3>
          <div className="space-y-2">
            {(Object.keys(methodNames) as CalcMethod[]).map(m => (
              <button
                key={m}
                onClick={() => onUpdateMethod(m)}
                className={`w-full text-right px-4 py-3 rounded-xl border transition-all duration-200 ${
                  method === m
                    ? darkMode
                      ? 'bg-violet-900/80 border-violet-500 text-white'
                      : 'bg-violet-100 border-violet-300 text-violet-800'
                    : darkMode
                    ? 'bg-slate-800/60 border-violet-800/40 text-violet-300 hover:bg-slate-800'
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
        <div className={cardClass}>
          <div className="mb-4 text-center">
            <h3 className={darkMode ? 'text-white' : 'text-violet-950'}>تابعنا على مواقع التواصل</h3>
            <p className={`mt-1 text-sm ${darkMode ? 'text-violet-300' : 'text-violet-500'}`}>ابقَ قريبًا من أثر طيب</p>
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
                  className={`group flex flex-col items-center gap-2 rounded-2xl border p-4 text-center transition-all duration-200 hover:-translate-y-1 ${
                    darkMode
                      ? 'border-violet-800/50 bg-slate-800/70 hover:border-violet-600'
                      : 'border-violet-100 bg-white/75 hover:border-violet-200 hover:shadow-lg hover:shadow-violet-100'
                  }`}
                >
                  <span className={`flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br ${account.color} text-white shadow-md transition-transform duration-200 group-hover:scale-105`}>
                    {Icon ? <Icon size={21} /> : <span className="text-lg font-semibold" dir="ltr">𝕏</span>}
                  </span>
                  <span className={`text-sm ${darkMode ? 'text-violet-100' : 'text-violet-900'}`}>{account.name}</span>
                </a>
              );
            })}
          </div>
        </div>

        {/* Info */}
        <div className={`border rounded-2xl p-4 text-center backdrop-blur-md ${
          darkMode ? 'bg-slate-900/60 border-violet-800/40' : 'bg-white/60 border-violet-100'
        }`}>
          <p className={`text-sm ${darkMode ? 'text-violet-300' : 'text-violet-600'}`}>أثر طيب — تطبيق الأذكار والصلاة</p>
          <p className={`text-xs mt-1 ${darkMode ? 'text-violet-400' : 'text-violet-400'}`}>نسأل الله القبول والإخلاص</p>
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
  const [use12Hour, setUse12Hour] = useState<boolean>(
    () => localStorage.getItem('use12Hour') !== 'false'
  );
  const [vibrateEnabled, setVibrateEnabled] = useState<boolean>(
    () => localStorage.getItem('vibrateEnabled') !== 'false'
  );
  const [darkMode, setDarkMode] = useState<boolean>(
    () => localStorage.getItem('darkMode') === 'true'
  );
  const [preAdhanMinutes, setPreAdhanMinutes] = useState<number>(
    () => Number(localStorage.getItem('preAdhanMinutes') || '10')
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
        () => {},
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

  const toggle12Hour = () => {
    setUse12Hour(v => {
      const next = !v;
      localStorage.setItem('use12Hour', String(next));
      return next;
    });
  };

  const toggleVibrate = () => {
    setVibrateEnabled(v => {
      const next = !v;
      localStorage.setItem('vibrateEnabled', String(next));
      return next;
    });
  };

  const toggleDarkMode = () => {
    setDarkMode(v => {
      const next = !v;
      localStorage.setItem('darkMode', String(next));
      return next;
    });
  };

  const updatePreAdhanMinutes = (mins: number) => {
    setPreAdhanMinutes(mins);
    localStorage.setItem('preAdhanMinutes', String(mins));
  };

  return (
    <div
      className={`min-h-screen relative overflow-hidden transition-colors duration-300 ${
        darkMode ? 'bg-[#0f0a1e] text-white' : 'bg-white text-foreground'
      }`}
      dir="rtl"
    >
      <MosqueBackground darkMode={darkMode} />

      <div className="relative z-10 max-w-md mx-auto">
        {screen === 'home' && (
          <HomeScreen
            onSettings={() => setScreen('settings')}
            location={location}
            method={method}
            use12Hour={use12Hour}
            darkMode={darkMode}
            onToggleDarkMode={toggleDarkMode}
            preAdhanMinutes={preAdhanMinutes}
          />
        )}
        {screen === 'adhkar' && (
          <AdhkarScreen
            darkMode={darkMode}
            vibrateEnabled={vibrateEnabled}
            onToggleVibrate={toggleVibrate}
          />
        )}
        {screen === 'qibla' && <QiblaScreen location={location} darkMode={darkMode} />}
        {screen === 'tasbih' && (
          <TasbihScreen
            darkMode={darkMode}
            vibrateEnabled={vibrateEnabled}
            onToggleVibrate={toggleVibrate}
          />
        )}
        {screen === 'settings' && (
          <SettingsScreen
            onBack={() => setScreen('home')}
            location={location}
            onUpdateLocation={handleUpdateLocation}
            method={method}
            onUpdateMethod={handleUpdateMethod}
            use12Hour={use12Hour}
            onToggle12Hour={toggle12Hour}
            vibrateEnabled={vibrateEnabled}
            onToggleVibrate={toggleVibrate}
            darkMode={darkMode}
            onToggleDarkMode={toggleDarkMode}
            preAdhanMinutes={preAdhanMinutes}
            onUpdatePreAdhanMinutes={updatePreAdhanMinutes}
          />
        )}
      </div>

      {screen !== 'settings' && <BottomNav screen={screen} setScreen={setScreen} darkMode={darkMode} />}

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
