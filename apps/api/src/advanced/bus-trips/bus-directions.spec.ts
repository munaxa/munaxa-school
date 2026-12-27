import { ConfigService } from '@nestjs/config';
import { BusDirections, MAX_ROUTES_PER_TRIP, MIN_ROUTE_GAP_MS } from './bus-directions';

const off = () => new BusDirections(new ConfigService({}));

describe('Driver app directions', () => {
  it('is off unless BUS_DIRECTIONS is 1', async () => {
    const d = off();
    expect(d.available).toBe(false);
    await expect(
      d.route({ lat: 31.95, lng: 35.91 }, [{ key: 'a', lat: 31.96, lng: 35.9 }]),
    ).resolves.toBeNull();
  });

  it('spaces requests out and caps them per trip', () => {
    const d = off();
    let now = 1_000_000;
    expect(d.allow('t', now)).toBe('ok');
    expect(d.allow('t', now + 1_000)).toBe('too_soon');
    for (let i = 1; i < MAX_ROUTES_PER_TRIP; i++) {
      now += MIN_ROUTE_GAP_MS;
      expect(d.allow('t', now)).toBe('ok');
    }
    expect(d.allow('t', now + MIN_ROUTE_GAP_MS)).toBe('too_many');
    // Another trip has its own allowance.
    expect(d.allow('other', now)).toBe('ok');
  });
});
