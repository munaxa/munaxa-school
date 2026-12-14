import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public } from '../decorators/public.decorator';
import { AuthService, IdentityMfaRequiredException } from '../services/auth.service';
import { TokenService } from '../services/token.service';
import { setAuthCookies } from '../cookies';
import { decodePending, encodePending, isAppChallenge, isLoginHint } from './identity-sign-in';
import { appReturn, openHandoff, sealHandoff } from './identity-app-handoff';
import { BINDING_COOKIE, IDENTITY_COOKIE_TTL_MS, identityCookieOptions } from './identity-cookies';
import { IdentitySignInService } from './identity-sign-in.service';

/** Where the admin shows the outcome. Relative, so it never depends on the request's Host. */
const LOGIN = '/login';

@ApiExcludeController()
@Controller({ path: 'auth/identity', version: '1' })
export class IdentitySignInController {
  private readonly logger = new Logger(IdentitySignInController.name);

  constructor(
    private readonly identity: IdentitySignInService,
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
  ) {}

  /**
   * Whether the sign-in page shows "Sign in with Munaxa", whether it also shows the staff password
   * form, and whether "Sign in with Munaxa" needs the school code first (`schoolCode`). All
   * deployment-wide on purpose: a per-school answer would tell anyone which school codes exist.
   */
  @Public()
  @Get('enabled')
  enabled(): {
    enabled: boolean;
    staffPasswords: string;
    schoolCode: 'optional' | 'required';
    appSignIn: boolean;
  } {
    return {
      enabled: this.identity.enabled,
      staffPasswords: this.identity.staffPasswords,
      schoolCode: this.identity.schoolCodeOptional ? 'optional' : 'required',
      // Whether the staff apps' own sign-in screen works here (POST app-sign-in).
      appSignIn: this.identity.appSignInEnabled,
    };
  }

  /**
   * `GET /api/v1/auth/identity/start?school=<school code>`: off to Identity, or back to sign-in.
   * Without `school` (or empty) where `schoolCode` is optional, Identity signs the person in to
   * their own organisation and the school is the one it belongs to (identity-sign-in.ts).
   * A School mobile app adds `&app=<its PKCE challenge, S256>` (identity-app-handoff.ts), and an
   * app other than the first configured one adds `&return=<its own return address>`. With
   * `&login_hint=<the work email typed in the app>` the browser goes straight to that company's
   * Microsoft or Google page (Identity ADR-0014); `&lang=ar` shows Identity's pages in Arabic.
   */
  @Public()
  @Get('start')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async start(
    @Query('school') school: unknown,
    @Query('app') app: unknown,
    @Query('return') returnTo: unknown,
    @Query('login_hint') loginHint: unknown,
    @Query('lang') language: unknown,
    @Res() res: Response,
  ): Promise<void> {
    const fromApp = app !== undefined;
    // Which app return address: an app other than the first one names its own (it must be one of
    // IDENTITY_APP_REDIRECT_URI exactly). Anything else never leaves School's sign-in page.
    const appIndex = returnTo === undefined ? 0 : this.identity.appReturnIndex(returnTo);
    if (appIndex === null || (returnTo !== undefined && !fromApp)) {
      seeOther(res, `${LOGIN}?identity=unavailable`);
      return;
    }
    if (fromApp && (!isAppChallenge(app) || !this.identity.appsEnabled)) {
      if (!this.backToApp(res, { error: 'unavailable' }, appIndex)) {
        seeOther(res, `${LOGIN}?identity=unavailable`);
      }
      return;
    }
    const started =
      typeof school === 'string' || school === undefined
        ? await this.identity.start(school ?? '', fromApp ? app : undefined, {
            appReturn: appIndex,
            ...(isLoginHint(loginHint) ? { loginHint } : {}),
            ...(language === 'ar' || language === 'en' ? { language } : {}),
          })
        : null;
    if (started === null) {
      if (!fromApp || !this.backToApp(res, { error: 'unavailable' }, appIndex)) {
        seeOther(res, `${LOGIN}?identity=unavailable`);
      }
      return;
    }
    res.cookie(BINDING_COOKIE(), encodePending(started.pending), {
      ...identityCookieOptions(),
      maxAge: IDENTITY_COOKIE_TTL_MS,
    });
    seeOther(res, started.url);
  }

  /**
   * `GET /api/v1/auth/identity/passkeys?lang=ar`: the account menu's "Passkeys", on Identity's
   * own page (Identity ADR-0018), where the person signs in with Munaxa if they are not already.
   */
  @Public()
  @Get('passkeys')
  passkeys(@Query('lang') language: unknown, @Res() res: Response): void {
    const page = this.identity.passkeysPageUrl(language === 'ar' ? 'ar' : 'en');
    seeOther(res, page ?? `${LOGIN}?identity=unavailable`);
  }

  /**
   * `POST /api/v1/auth/identity/app-session`: a mobile app redeems its hand-off with its PKCE
   * verifier for a School token pair. Redeeming rotates the refresh token inside the hand-off, so
   * a hand-off works once; a second try is refresh-token reuse and ends that session.
   */
  @Public()
  @Post('app-session')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async appSession(
    @Body() body: { handoff?: unknown; verifier?: unknown },
    @Req() req: Request,
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    mustChangePassword: boolean;
  }> {
    const key = this.identity.appHandoffKey;
    const opened =
      key === null ? null : openHandoff(key, body?.handoff, body?.verifier, Date.now());
    if (opened === null || !opened.ok) throw new UnauthorizedException('Sign in again');
    const tokens = await this.auth.refresh(opened.refreshToken, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    return { ...tokens, mustChangePassword: opened.mustChangePassword };
  }

  /**
   * `POST /api/v1/auth/identity/app-sign-in`: a staff app (Munaxa Teacher, Munaxa Driver) signed in
   * on its own screen with Munaxa Identity and sends the Identity access token of that sign-in.
   * School exchanges it once (Identity ADR-0013) and answers a School token pair, exactly as the
   * browser callback signs the person in: the same school, account link and two-step rules.
   * Errors carry `code`: `failed`, `unavailable`, `no-school`, `unverified-email`, `mfa-required`
   * (two-step must be set up in the browser first), `blocked` or `no-account`; `unavailable` also when School itself fails after the exchange.
   */
  @Public()
  @Post('app-sign-in')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async appSignIn(
    @Body() body: { accessToken?: unknown },
    @Req() req: Request,
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    mustChangePassword: boolean;
  }> {
    const completed = await this.identity.exchangeAppSignIn(body?.accessToken);
    if (!completed.ok) {
      switch (completed.reason) {
        case 'NOT_OFFERED':
        case 'UNAVAILABLE':
          throw appError(HttpStatus.SERVICE_UNAVAILABLE, 'unavailable');
        case 'NO_SCHOOL':
          throw appError(HttpStatus.FORBIDDEN, 'no-school');
        case 'EMAIL':
          throw appError(HttpStatus.FORBIDDEN, 'unverified-email');
        default:
          throw appError(HttpStatus.UNAUTHORIZED, 'failed');
      }
    }
    try {
      const result = await this.auth.signInWithIdentity(
        { ...completed.claims, school: completed.school },
        { ip: req.ip, userAgent: req.headers['user-agent'] },
      );
      return { ...result.tokens, mustChangePassword: result.mustChangePassword };
    } catch (error) {
      if (error instanceof IdentityMfaRequiredException) {
        throw appError(HttpStatus.FORBIDDEN, 'mfa-required');
      }
      if (error instanceof ForbiddenException) throw appError(HttpStatus.FORBIDDEN, 'blocked');
      if (error instanceof UnauthorizedException) {
        throw appError(HttpStatus.FORBIDDEN, 'no-account');
      }
      // Anything else is School failing (the database, a bug), not the person: say so and log it,
      // rather than tell someone with an account that they have none.
      this.logger.error(
        `Staff app sign-in failed after Identity's exchange: ${error instanceof Error ? error.name : 'unknown'}`,
      );
      throw appError(HttpStatus.SERVICE_UNAVAILABLE, 'unavailable');
    }
  }

  /** `GET /api/v1/auth/identity/callback`: IDENTITY_SIGN_IN_REDIRECT_URI, registered in Identity. */
  @Public()
  @Get('callback')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async callback(
    @Query() query: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
    const pending = decodePending(cookies[BINDING_COOKIE()]);
    res.clearCookie(BINDING_COOKIE(), identityCookieOptions());

    const app = pending?.app;
    const appIndex = pending?.appReturn ?? 0;
    const fail = (outcome: string): void => {
      if (app === undefined || !this.backToApp(res, { error: outcome }, appIndex)) {
        seeOther(res, `${LOGIN}?identity=${outcome}`);
      }
    };

    const completed = await this.identity.complete(pending, query);
    if (!completed.ok) {
      // Walkthrough M-9: say what the person can do, instead of "try again" that never helps.
      fail(
        completed.reason === 'EMAIL'
          ? 'unverified-email'
          : completed.reason === 'MFA_UNAVAILABLE'
            ? 'mfa-required'
            : completed.reason === 'NO_SCHOOL'
              ? 'no-school'
              : completed.reason === 'COMPANY_NOT_OFFERED'
                ? 'company-not-offered'
                : completed.reason === 'COMPANY_FAILED'
                  ? 'company-failed'
                  : 'failed',
      );
      return;
    }
    try {
      const result = await this.auth.signInWithIdentity(
        { ...completed.claims, school: completed.school },
        { ip: req.ip, userAgent: req.headers['user-agent'] },
      );
      if (app !== undefined && this.identity.appHandoffKey !== null) {
        // A mobile app: no web cookies. The app redeems the sealed hand-off with its verifier.
        const handoff = sealHandoff(
          this.identity.appHandoffKey,
          {
            refreshToken: result.tokens.refreshToken,
            challenge: app,
            mustChangePassword: result.mustChangePassword,
          },
          Date.now(),
        );
        this.backToApp(res, { handoff }, appIndex);
        return;
      }
      setAuthCookies(res, result.tokens, {
        accessTtl: this.tokens.accessTtl,
        refreshTtl: this.tokens.refreshTtl,
      });
      // The session cookies are SameSite=Strict, and a redirect chain that began on Identity is
      // still cross-site, so the browser would withhold them from a 303's target. A page on this
      // origin that moves on by itself makes the next navigation same-site.
      continueTo(res, result.mustChangePassword ? '/change-password' : '/');
    } catch (error) {
      if (error instanceof IdentityMfaRequiredException) {
        // Someone who can administer the school signs in with Identity's two-step verification.
        // Walkthrough H-2: instead of a dead end, ask Identity once more with acr_values=mfa; it
        // sets the factor up (first time) or asks for the code, then comes back here.
        const again =
          pending !== null && pending.mfa !== true
            ? await this.identity.start(completed.school, app, { mfa: true, appReturn: appIndex })
            : null;
        if (again === null) {
          fail('mfa-required');
          return;
        }
        res.cookie(BINDING_COOKIE(), encodePending(again.pending), {
          ...identityCookieOptions(),
          maxAge: IDENTITY_COOKIE_TTL_MS,
        });
        seeOther(res, again.url);
        return;
      }
      fail(error instanceof ForbiddenException ? 'blocked' : 'no-account');
    }
  }

  /** Back to the mobile app's registered address. False when that address is not configured. */
  private backToApp(res: Response, params: Record<string, string>, index: number): boolean {
    const redirect = this.identity.appRedirectUri(index);
    if (redirect === null) return false;
    seeOther(res, appReturn(redirect, params));
    return true;
  }
}

/** An app-facing refusal: one short code the app shows in the person's language. */
const appError = (status: HttpStatus, code: string): HttpException =>
  new HttpException({ statusCode: status, code, message: code }, status);

const seeOther = (res: Response, location: string): void => {
  res.setHeader('Cache-Control', 'no-store');
  res.redirect(303, location);
};

const continueTo = (res: Response, path: '/' | '/change-password'): void => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res
    .status(200)
    .type('html')
    .send(
      `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${path}"><title>Munaxa</title></head><body><a href="${path}">Continue</a></body></html>`,
    );
};
