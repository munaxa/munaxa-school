import { describe, it, expect } from 'vitest';
import {
  PlaceIndex,
  normalizePlaceText,
  parsePlacesFile,
  placeWords,
  type PlaceRow,
} from './place-search.js';

const rows: PlaceRow[] = [
  ['c', 'عمّان', 'Amman', 35.93, 31.95, -1],
  ['a', 'الصويفية', 'Sweifieh', 35.866, 31.958, 0],
  ['a', 'خلدا', '', 35.84, 31.99, 0],
  ['s', 'شارع مكة المكرمة', 'Makkah Al-Mukarramah Street', 35.866, 31.974, 2],
  ['l', 'مكة مول', 'Mecca Mall', 35.861, 31.976, 2],
  ['s', 'دوار خلدا', 'Khalda Circle', 35.85, 31.995, 2],
  ['a', 'مخيم إربد', 'Irbid camp', 35.85, 32.55, 7],
  ['c', 'إربد', 'Irbid', 35.85, 32.55, -1],
];
const index = new PlaceIndex(parsePlacesFile({ format: 1, rows }));

describe('place text', () => {
  it('folds Arabic letter forms, diacritics and digits', () => {
    expect(normalizePlaceText('عمّان')).toBe('عمان');
    expect(normalizePlaceText('مدرسة الأمل ١٢')).toBe('مدرسه الامل 12');
    expect(normalizePlaceText('Al-Mukarramah')).toBe('al mukarramah');
  });
  it('drops "al" at the start of Arabic words', () => {
    expect(placeWords('الصويفية')).toEqual(['صويفيه']);
  });
});

describe('place search', () => {
  it('finds an area in Arabic, with or without "al", and in English', () => {
    expect(index.search('صويفية', 'ar')[0]).toMatchObject({
      name: 'الصويفية',
      area: 'عمّان',
      zoom: 15,
    });
    expect(index.search('الصويف', 'ar')[0]?.name).toBe('الصويفية');
    expect(index.search('sweif', 'en')[0]).toMatchObject({ name: 'Sweifieh', area: 'Amman' });
  });
  it('needs every word typed and ranks areas before streets', () => {
    const hits = index.search('خلدا', 'ar');
    expect(hits.map((h) => h.name)).toEqual(['خلدا', 'دوار خلدا']);
    expect(index.search('مكة مول', 'en').map((h) => h.name)).toEqual(['Mecca Mall']);
  });
  it('puts the whole name typed before longer names', () => {
    expect(index.search('irbid', 'en').map((h) => h.name)).toEqual(['Irbid', 'Irbid camp']);
    expect(index.search('irbid', 'en')[1]?.area).toBe('Irbid');
  });
  it('shows the other language when a place has no name in this one', () => {
    expect(index.search('خلدا', 'en')[0]).toMatchObject({ name: 'خلدا', area: 'Amman' });
  });
  it('ignores one letter and refuses an unknown file', () => {
    expect(index.search('م', 'ar')).toEqual([]);
    expect(() => parsePlacesFile({ format: 2, rows: [] })).toThrow();
  });
});
