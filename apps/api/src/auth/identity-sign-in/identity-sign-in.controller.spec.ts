import { ForbiddenException, HttpException, Logger, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { IdentityMfaRequiredException, type AuthService } from '../services/auth.service';
import type { TokenService } from '../services/token.service';
import { IdentitySignInController } from './identity-sign-in.controller';
import type { IdentitySignInService } from './identity-sign-in.service';

/** What `POST /auth/identity/app-sign-in` answers when School's own sign-in step fails. */
describe('staff app sign-in: School failing after the exchange', () => {
  const request = { ip: '203.0.113.7', headers: { 'user-agent': 'MunaxaSchool/1 (Android)' } };
  const exchanged = {
    ok: true as const,
    claims: { sub: 'u', email: 'a@example.test' },
    school: { id: 's' },
  };

  const answer = async (thrown: unknown): Promise<{ status: number; code: unknown }> => {
    const identity = { exchangeAppSignIn: jest.fn().mockResolvedValue(exchanged) };
    const auth = { signInWithIdentity: jest.fn().mockRejectedValue(thrown) };
    const controller = new IdentitySignInController(
      identity as unknown as IdentitySignInService,
      auth as unknown as AuthService,
      {} as TokenService,
    );
    try {
      await controller.appSignIn({ accessToken: 'a.b.c' }, request as unknown as Request);
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      return { status: error.getStatus(), code: (error.getResponse() as { code: unknown }).code };
    }
    throw new Error('expected a refusal');
  };

  beforeEach(() => jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('names the person’s own outcomes', async () => {
    expect(await answer(new UnauthorizedException('none'))).toEqual({
      status: 403,
      code: 'no-account',
    });
    expect(await answer(new ForbiddenException('blocked'))).toEqual({
      status: 403,
      code: 'blocked',
    });
    expect(await answer(new IdentityMfaRequiredException())).toEqual({
      status: 403,
      code: 'mfa-required',
    });
    expect(Logger.prototype.error).not.toHaveBeenCalled();
  });

  it('answers unavailable, and logs it, when School itself fails', async () => {
    expect(await answer(new Error('connection refused'))).toEqual({
      status: 503,
      code: 'unavailable',
    });
    expect(Logger.prototype.error).toHaveBeenCalledTimes(1);
    // The log names the failure's kind only, never the token or the person.
    expect(String((Logger.prototype.error as jest.Mock).mock.calls[0]?.[0])).not.toContain(
      'a@example.test',
    );
  });
});
