/**
 * Map search over Munaxa's own place list (owner, 27 Dec 2026): areas, towns, streets and
 * landmarks with Arabic and English names, published with the map as
 * `https://maps.munaxa.com/styles/places-jordan-v1.json` (munaxa-platform infra/maps). The list is
 * searched on the screen or phone itself, so nothing a person types is sent anywhere. The Parent
 * app (Dart) follows the same rules: apps/mobile/lib/features/bus/place_search.dart.
 */

/** c town or city, a area, s street, l landmark. */
export type PlaceKind = 'c' | 'a' | 's' | 'l';

/** One row of the file: [kind, arabic, english, lng, lat, label row or -1]. */
export type PlaceRow = [PlaceKind, string, string, number, number, number];

export interface PlacesFile {
  format: number;
  rows: PlaceRow[];
}

export interface PlaceHit {
  kind: PlaceKind;
  /** The name in the page's language when the place has one, otherwise in the other. */
  name: string;
  /** The area or town it is in, in the same way (empty when none). */
  area: string;
  lat: number;
  lng: number;
  /** How close the map zooms in: a town less than a landmark. */
  zoom: number;
}

const ZOOM: Record<PlaceKind, number> = { c: 13, a: 15, s: 16, l: 17 };
const RANK: Record<PlaceKind, number> = { a: 0, c: 1, l: 2, s: 3 };

/**
 * Lower case, Arabic without diacritics or tatweel and with one form of alef, yaa, taa marbuta,
 * hamza seats; Arabic-Indic digits as 0-9; anything else that is not a letter or digit is a space.
 */
export function normalizePlaceText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Words of a name or query; "ال" at the start of an Arabic word is dropped ("الصويفية" = "صويفية"). */
export function placeWords(text: string): string[] {
  return normalizePlaceText(text)
    .split(' ')
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w));
}

interface Entry {
  row: PlaceRow;
  /** Words of both names together, and how many each name has. */
  words: string[];
  arCount: number;
  enCount: number;
}

export class PlaceIndex {
  private readonly entries: Entry[];

  constructor(private readonly file: PlacesFile) {
    this.entries = file.rows.map((row) => {
      const ar = placeWords(row[1]);
      const en = placeWords(row[2]);
      return { row, words: [...ar, ...en], arCount: ar.length, enCount: en.length };
    });
  }

  get size(): number {
    return this.entries.length;
  }

  /**
   * Places whose words start with every word typed, best first: whole-word matches, then areas,
   * towns, landmarks and streets, then shorter names. At most `limit`.
   */
  search(query: string, language: string, limit = 8): PlaceHit[] {
    const q = placeWords(query);
    if (q.length === 0 || q.join('').length < 2) return [];
    const scored: { e: Entry; score: number }[] = [];
    for (const e of this.entries) {
      let score = 0;
      let ok = true;
      for (const w of q) {
        let best = -1;
        for (const word of e.words) {
          if (word === w) best = Math.max(best, 2);
          else if (word.startsWith(w)) best = Math.max(best, 1);
        }
        if (best < 0) {
          ok = false;
          break;
        }
        score += best;
      }
      if (!ok) continue;
      // The whole name typed ("Irbid") beats a longer name that starts with it ("Irbid camp").
      if (score === 2 * q.length && (q.length === e.arCount || q.length === e.enCount)) score += 3;
      const length = Math.min(e.arCount || 99, e.enCount || 99);
      scored.push({ e, score: score * 10 - RANK[e.row[0]] * 2 - length * 0.1 });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map(({ e }) => this.hit(e.row, language));
  }

  private hit(row: PlaceRow, language: string): PlaceHit {
    const pick = (r: PlaceRow) => (language === 'ar' ? r[1] || r[2] : r[2] || r[1]);
    const label = row[5] >= 0 ? this.file.rows[row[5]] : undefined;
    return {
      kind: row[0],
      name: pick(row),
      area: label ? pick(label) : '',
      lat: row[4],
      lng: row[3],
      zoom: ZOOM[row[0]],
    };
  }
}

/** Reads the file, or throws when it is not one this code understands. */
export function parsePlacesFile(json: unknown): PlacesFile {
  const f = json as Partial<PlacesFile> | null;
  if (!f || f.format !== 1 || !Array.isArray(f.rows)) throw new Error('Unknown place list format');
  return { format: 1, rows: f.rows };
}
