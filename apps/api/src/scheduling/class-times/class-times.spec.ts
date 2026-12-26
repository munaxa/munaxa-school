import {
  breaksForDay,
  buildClassDay,
  classTimesProblem,
  parseBreaks,
  type ClassTimesRule,
} from './class-times';

const grades1to3: ClassTimesRule = {
  firstClassStart: '08:00',
  classCount: 6,
  classMinutes: 45,
  minutesBetweenClasses: 5,
  breaks: [
    { kind: 'BREAK', afterClass: 2, minutes: 15 },
    { kind: 'LUNCH', afterClass: 3, minutes: 30 },
  ],
};

describe('class times', () => {
  it('builds every class and break of the day', () => {
    const day = buildClassDay(grades1to3);
    expect(day.classes).toEqual([
      { classNumber: 1, startTime: '08:00', endTime: '08:45' },
      { classNumber: 2, startTime: '08:50', endTime: '09:35' },
      { classNumber: 3, startTime: '09:50', endTime: '10:35' },
      { classNumber: 4, startTime: '11:05', endTime: '11:50' },
      { classNumber: 5, startTime: '11:55', endTime: '12:40' },
      { classNumber: 6, startTime: '12:45', endTime: '13:30' },
    ]);
    expect(day.breaks).toEqual([
      { kind: 'BREAK', afterClass: 2, startTime: '09:35', endTime: '09:50' },
      { kind: 'LUNCH', afterClass: 3, startTime: '10:35', endTime: '11:05' },
    ]);
  });

  it('puts lunch after a different class for another set of grades', () => {
    const later = {
      ...grades1to3,
      breaks: [{ kind: 'LUNCH' as const, afterClass: 4, minutes: 30 }],
    };
    const day = buildClassDay(later);
    expect(day.breaks).toEqual([
      { kind: 'LUNCH', afterClass: 4, startTime: '11:15', endTime: '11:45' },
    ]);
    expect(day.classes[4]).toEqual({ classNumber: 5, startTime: '11:45', endTime: '12:30' });
  });

  it('accepts a good rule and refuses bad ones', () => {
    expect(classTimesProblem(grades1to3)).toBeNull();
    expect(classTimesProblem({ ...grades1to3, firstClassStart: '8:00' })).toMatch(/time like/);
    expect(classTimesProblem({ ...grades1to3, classCount: 0 })).toMatch(/Classes a day/);
    expect(
      classTimesProblem({ ...grades1to3, breaks: [{ kind: 'LUNCH', afterClass: 6, minutes: 30 }] }),
    ).toMatch(/after a class from 1 to 5/);
    expect(
      classTimesProblem({
        ...grades1to3,
        breaks: [
          { kind: 'BREAK', afterClass: 2, minutes: 10 },
          { kind: 'LUNCH', afterClass: 2, minutes: 30 },
        ],
      }),
    ).toMatch(/Only one break/);
    expect(
      classTimesProblem({
        ...grades1to3,
        firstClassStart: '20:00',
        classCount: 8,
        classMinutes: 60,
      }),
    ).toMatch(/before midnight/);
  });

  it('takes break windows from the real classes of the day', () => {
    // Class 3 was typed by hand to end at 10:40, so lunch starts then.
    const classes = [
      { classNumber: 2, startTime: '08:50', endTime: '09:35' },
      { classNumber: 3, startTime: '09:50', endTime: '10:40' },
      { classNumber: 4, startTime: '11:05', endTime: '11:50' },
    ];
    expect(breaksForDay(classes, grades1to3.breaks)).toEqual([
      { kind: 'BREAK', afterClass: 2, startTime: '09:35', endTime: '09:50' },
      { kind: 'LUNCH', afterClass: 3, startTime: '10:40', endTime: '11:05' },
    ]);
    // No class 3 that day: no break after 2 and no lunch after 3.
    expect(breaksForDay([classes[0]!, classes[2]!], grades1to3.breaks)).toEqual([]);
  });

  it('reads stored breaks defensively', () => {
    expect(parseBreaks(null)).toEqual([]);
    expect(parseBreaks([{ kind: 'LUNCH', afterClass: 3, minutes: 30 }, { kind: 'X' }, 4])).toEqual([
      { kind: 'LUNCH', afterClass: 3, minutes: 30 },
    ]);
  });
});
