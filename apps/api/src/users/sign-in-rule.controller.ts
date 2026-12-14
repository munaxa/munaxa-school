import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Put,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission } from '@school/domain';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { IdentitySignInService } from '../auth/identity-sign-in/identity-sign-in.service';
import { isPasswordRule, type SignInRule } from '../auth/identity-sign-in/sign-in-rule';
import { SignInRuleRepository } from './sign-in-rule.repository';

/** What the Settings > Sign-in page shows: nothing to set when the school signs in its own way. */
type SignInRuleView = ({ readonly available: true } & SignInRule) | { readonly available: false };

/**
 * Settings > Sign-in and passkeys (owner, 14 Dec 2026; Identity ADR-0018, School ADR-0004): whether
 * people who have a passkey still sign in with their password. The rule is the organisation's and
 * lives at Identity; School's user administrators read and change it here.
 */
@ApiTags('users')
@ApiBearerAuth()
@Controller({ path: 'sign-in-rule', version: '1' })
@RequirePermissions(Permission.USER_MANAGE)
export class SignInRuleController {
  constructor(
    private readonly repo: SignInRuleRepository,
    private readonly identity: IdentitySignInService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: "The organisation's passkey rule and how many people have a passkey" })
  async read(): Promise<SignInRuleView> {
    const target = await this.repo.target();
    if (target === undefined) return { available: false };
    const answer = await this.identity.signInRule(target.school, target.organisation);
    if (!answer.ok)
      throw new ServiceUnavailableException('Munaxa did not answer; try again shortly');
    return { available: true, ...answer.rule };
  }

  @Put()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'Change who signs in with a passkey only. Needs a sign-in in the last 15 minutes. Nobody ' +
      'without a passkey is affected: they keep their password.',
  })
  async change(
    @Body() body: { passwordRule?: unknown },
    @CurrentUser() caller: AuthenticatedUser,
  ): Promise<SignInRuleView> {
    const rule = body?.passwordRule;
    if (!isPasswordRule(rule)) throw new BadRequestException('Choose one of the three options');
    const target = await this.repo.changeTarget(caller.userId);
    const answer = await this.identity.signInRule(target.school, target.organisation, {
      passwordRule: rule,
      requestedBy: caller.userId,
    });
    if (!answer.ok) {
      if (answer.reason === 'passkeys_unavailable') {
        throw new BadRequestException('Passkeys are not switched on for Munaxa yet');
      }
      throw new ServiceUnavailableException(`Munaxa did not save it (${answer.reason})`);
    }
    await this.repo.recordChange(rule);
    return { available: true, ...answer.rule };
  }
}
