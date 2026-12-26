import { BadRequestException } from '@nestjs/common';
import { announcementText } from './announcement.service';

describe('announcementText — English, Arabic or both', () => {
  it('keeps both languages and shows English when a language is missing', () => {
    expect(
      announcementText({
        titleEn: ' Trip ',
        bodyEn: 'Bring water',
        titleAr: 'رحلة',
        bodyAr: 'أحضر الماء',
      }),
    ).toEqual({
      title: 'Trip',
      body: 'Bring water',
      titleEn: 'Trip',
      bodyEn: 'Bring water',
      titleAr: 'رحلة',
      bodyAr: 'أحضر الماء',
    });
  });

  it('accepts Arabic only, and then shows Arabic to everybody', () => {
    const text = announcementText({ titleAr: 'عطلة', bodyAr: 'المدرسة مغلقة' });
    expect(text.title).toBe('عطلة');
    expect(text.body).toBe('المدرسة مغلقة');
    expect(text.titleEn).toBeNull();
  });

  it('treats the older title/body fields as English', () => {
    const text = announcementText({ title: 'Holiday', body: 'Closed Sunday' });
    expect(text.titleEn).toBe('Holiday');
    expect(text.bodyEn).toBe('Closed Sunday');
  });

  it('refuses a language with a title but no message, and an empty announcement', () => {
    expect(() => announcementText({ titleEn: 'Only a title' })).toThrow(BadRequestException);
    expect(() => announcementText({ titleAr: '  ', bodyAr: 'نص' })).toThrow(BadRequestException);
    expect(() => announcementText({})).toThrow(BadRequestException);
  });
});
