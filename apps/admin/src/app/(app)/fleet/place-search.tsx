'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { PlaceIndex, parsePlacesFile, type PlaceHit, type PlaceKind } from '@school/utils';
import { Input } from '@munaxa/ui';
import { useI18n } from '@/components/i18n-provider';
import { PLACES_URL } from './map-host';

/**
 * Search an area, street or landmark and jump the map there (owner, 27 Dec 2026). The place list
 * comes with Munaxa's own map and is searched in this browser: what the person types is never sent
 * anywhere. The parent still points at the house on the map.
 */
let placesOnce: Promise<PlaceIndex> | null = null;

function loadPlaces(): Promise<PlaceIndex> {
  placesOnce ??= fetch(PLACES_URL, { credentials: 'omit' })
    .then((r) => {
      if (!r.ok) throw new Error(`places ${r.status}`);
      return r.json();
    })
    .then((json) => new PlaceIndex(parsePlacesFile(json)))
    .catch((e: unknown) => {
      placesOnce = null; // try again next time
      throw e;
    });
  return placesOnce;
}

const KIND_KEY: Record<PlaceKind, string> = {
  c: 'transport.placeSearch.town',
  a: 'transport.placeSearch.area',
  s: 'transport.placeSearch.street',
  l: 'transport.placeSearch.landmark',
};

export function PlaceSearch({ onPick }: { onPick: (hit: PlaceHit) => void }) {
  const { t, locale } = useI18n();
  const [index, setIndex] = useState<PlaceIndex | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    loadPlaces()
      .then((i) => live && setIndex(i))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  const hits = useMemo(
    () => (index && query.trim() ? index.search(query, locale) : []),
    [index, query, locale],
  );

  // Without the list the map still works by hand: show nothing.
  if (failed) return null;

  function choose(hit: PlaceHit) {
    onPick(hit);
    setQuery(hit.name);
    setOpen(false);
  }

  return (
    <div
      ref={box}
      className="relative"
      onBlur={(e) => {
        if (!box.current?.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <Input
        type="search"
        role="combobox"
        aria-expanded={open && hits.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={t('transport.placeSearch.label')}
        placeholder={
          index ? t('transport.placeSearch.placeholder') : t('transport.placeSearch.loading')
        }
        disabled={!index}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, hits.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter' && hits[active]) {
            e.preventDefault();
            choose(hits[active]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {open && query.trim().length >= 2 ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-80 overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {hits.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted-foreground">
              {t('transport.placeSearch.none')}
            </li>
          ) : (
            hits.map((hit, i) => (
              <li
                key={`${hit.kind}-${hit.lat}-${hit.lng}-${hit.name}`}
                role="option"
                aria-selected={i === active}
                tabIndex={-1}
                className={`cursor-pointer rounded-md px-3 py-2 text-sm ${
                  i === active ? 'bg-accent text-accent-foreground' : ''
                }`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(hit)}
              >
                <span className="font-medium">{hit.name}</span>
                <span className="text-muted-foreground">
                  {' · '}
                  {t(KIND_KEY[hit.kind])}
                  {hit.area ? ` · ${hit.area}` : ''}
                </span>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
