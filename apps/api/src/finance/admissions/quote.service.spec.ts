import { BadRequestException } from '@nestjs/common';
import { QuotePaymentMode, TransportDirection } from '@prisma/client';
import type { FeeConfigRepository } from '../fee-config/fee-config.repository';
import type { AdmissionsRepository } from './admissions.repository';
import { QuoteService } from './quote.service';

/** Walkthrough M-3: admitting without the fee schedule. */
describe('QuoteService without fees', () => {
  const listActiveGradeFeeItems = jest.fn().mockResolvedValue([]);
  const repo = { listActiveGradeFeeItems } as unknown as AdmissionsRepository;
  const config = {
    listGradeFees: jest.fn().mockResolvedValue([]),
    listTransportFares: jest.fn().mockResolvedValue([]),
    getPolicy: jest.fn().mockResolvedValue({ minInstallments: 1, maxInstallments: 9 }),
  } as unknown as FeeConfigRepository;
  const service = new QuoteService(config, repo);
  const base = {
    gradeId: '00000000-0000-4000-8000-000000000001',
    academicYearId: '00000000-0000-4000-8000-000000000002',
    paymentMode: QuotePaymentMode.FULL,
  };

  it('still refuses a quote with no fees configured unless asked to admit without fees', async () => {
    await expect(service.compute(base)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('prices nothing, never reads the fee catalog, and counts as a fee change', async () => {
    listActiveGradeFeeItems.mockClear();
    const quote = await service.compute({ ...base, withoutFees: true });
    expect(listActiveGradeFeeItems).not.toHaveBeenCalled();
    expect(quote.lines.map((l) => [l.kind, l.amount])).toEqual([
      ['REGISTRATION', '0.000'],
      ['TUITION', '0.000'],
    ]);
    expect(quote.grandTotal).toBe('0.000');
    expect(quote.feeModified).toBe(true);
    expect(quote.warnings).toContain('Admitted without fees. Add any charges later from Finance.');
  });

  it('keeps transport when it is asked for', async () => {
    const quote = await service.compute({
      ...base,
      withoutFees: true,
      transportDirection: TransportDirection.TWO_WAY,
    });
    expect(quote.lines.map((l) => l.kind)).toEqual(['REGISTRATION', 'TUITION', 'TRANSPORT']);
  });
});
