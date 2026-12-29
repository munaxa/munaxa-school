import { distanceMetres, MAX_PARENT_MOVE_M, parentMove, planStops } from './home-location.logic';

const home = { lat: 31.95, lng: 35.91 };
/** About `m` metres north of `home` (1 degree of latitude is ~111.2 km). */
const north = (m: number) => ({ lat: home.lat + m / 111_195, lng: home.lng });

describe('home location rules', () => {
  it('measures distance in metres', () => {
    expect(distanceMetres(home, north(1000))).toBeGreaterThan(995);
    expect(distanceMetres(home, north(1000))).toBeLessThan(1005);
  });

  it('keeps every parent move within 2 km waiting for the school', () => {
    expect(parentMove(home, home, north(1500))).toEqual({ kind: 'pending' });
    expect(parentMove(home, home, north(MAX_PARENT_MOVE_M - 5))).toEqual({ kind: 'pending' });
  });

  it('refuses a parent move further than 2 km', () => {
    const move = parentMove(home, home, north(2100));
    expect(move.kind).toBe('too_far');
  });

  it('counts the 2 km from the office point, not from a waiting change', () => {
    expect(parentMove(home, north(1500), north(2100)).kind).toBe('too_far');
  });

  it('takes a waiting change back when the parent puts the pin on the approved place', () => {
    expect(parentMove(home, north(1000), north(1002))).toEqual({ kind: 'withdraw' });
  });

  it('keeps a parent point waiting when the office has saved none', () => {
    expect(parentMove(null, null, north(50_000))).toEqual({ kind: 'pending' });
  });
});

describe('pickup order', () => {
  it('chains homes nearest-first when there is no shared stop', () => {
    const plan = planStops(
      [],
      [
        { studentId: 'b', ...north(1000) },
        { studentId: 'a', ...north(0) },
        { studentId: 'c', ...north(2000) },
      ],
    );
    const ids = plan.map((p) => (p.kind === 'home' ? p.studentId : p.id));
    // Starts at one end and sweeps to the other.
    expect([ids.join(''), [...ids].reverse().join('')]).toContain('abc');
    expect(plan.map((p) => p.order)).toEqual([1, 2, 3]);
  });

  it('puts each home after the nearest shared stop, keeping the office order', () => {
    const plan = planStops(
      [
        { id: 's2', sequence: 2, ...north(3000) },
        { id: 's1', sequence: 1, ...north(0) },
        { id: 'unplaced', sequence: 3, lat: null, lng: null },
      ],
      [
        { studentId: 'near-s2', ...north(3100) },
        { studentId: 'near-s1', ...north(200) },
      ],
    );
    expect(plan.map((p) => (p.kind === 'home' ? p.studentId : p.id))).toEqual([
      's1',
      'near-s1',
      's2',
      'near-s2',
      'unplaced',
    ]);
  });
});
