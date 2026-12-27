import { fitsInBalance, notEnoughDaysMessage, remainingLeaveDays } from './leave-balance.logic';

describe('remainingLeaveDays', () => {
  it('never limits unpaid leave', () => {
    expect(remainingLeaveDays({ paid: false, defaultAnnualDays: 10 }, null)).toBeNull();
    expect(
      remainingLeaveDays(
        { paid: false, defaultAnnualDays: null },
        { entitledDays: 5, usedDays: 5 },
      ),
    ).toBeNull();
  });

  it('does not limit a paid type with no yearly days and no balance', () => {
    expect(remainingLeaveDays({ paid: true, defaultAnnualDays: null }, null)).toBeNull();
  });

  it('keeps old used-only rows (entitled 0, no yearly days) unlimited', () => {
    expect(
      remainingLeaveDays({ paid: true, defaultAnnualDays: null }, { entitledDays: 0, usedDays: 4 }),
    ).toBeNull();
  });

  it('uses the type yearly days when there is no balance yet', () => {
    expect(remainingLeaveDays({ paid: true, defaultAnnualDays: 14 }, null)).toBe(14);
  });

  it('uses the balance the office set, over the type yearly days', () => {
    expect(
      remainingLeaveDays({ paid: true, defaultAnnualDays: 14 }, { entitledDays: 30, usedDays: 5 }),
    ).toBe(25);
    expect(
      remainingLeaveDays(
        { paid: true, defaultAnnualDays: null },
        { entitledDays: 10, usedDays: 3 },
      ),
    ).toBe(7);
  });

  it('limits to 0 left when the type has yearly days and the balance was set to 0', () => {
    expect(
      remainingLeaveDays({ paid: true, defaultAnnualDays: 14 }, { entitledDays: 0, usedDays: 0 }),
    ).toBe(0);
  });
});

describe('fitsInBalance', () => {
  it('always fits with no limit', () => {
    expect(fitsInBalance(null, 999)).toBe(true);
  });
  it('allows using exactly what is left and blocks more', () => {
    expect(fitsInBalance(3, 3)).toBe(true);
    expect(fitsInBalance(3, 4)).toBe(false);
    expect(fitsInBalance(0.5, 0.5)).toBe(true);
    expect(fitsInBalance(-1, 1)).toBe(false);
  });
});

describe('notEnoughDaysMessage', () => {
  it('says how many days are left and how many are needed', () => {
    expect(notEnoughDaysMessage(2, 5)).toBe(
      'Not enough leave days left: 2 days left, this request needs 5.',
    );
    expect(notEnoughDaysMessage(1, 2)).toBe(
      'Not enough leave days left: 1 day left, this request needs 2.',
    );
    expect(notEnoughDaysMessage(-3, 2)).toBe(
      'Not enough leave days left: 0 days left, this request needs 2.',
    );
  });
});
