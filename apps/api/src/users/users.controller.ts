import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission } from '@school/domain';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { MailService } from '../mail/mail.service';
import {
  IdentitySignInService,
  type StaffInvitation,
} from '../auth/identity-sign-in/identity-sign-in.service';
import { AppAccessRepository, type AppAccessGrant } from './app-access.repository';
import { UsersRepository, type NewAccountSignIn } from './users.repository';
import { StaffWithoutEmailRepository } from './without-email.repository';
import {
  CreateUserDto,
  GrantAppAccessDto,
  LinkCandidatesDto,
  SetUserRolesDto,
  UpdateUserDto,
} from './users.dto';

/**
 * How a new account was told how to sign in. `temporaryPassword` (shown to the admin once) for a
 * School password; `munaxaInvitation` for staff invited through Munaxa Identity.
 */
interface SignInDelivery {
  readonly temporaryPassword?: string;
  readonly emailed?: boolean;
  readonly munaxaInvitation?: StaffInvitation;
  /** Staff with no email: whether Identity added them by their employee number. */
  readonly munaxaWithoutEmail?: 'added' | 'number-taken' | StaffInvitation;
}

/**
 * Tenant staff/user administration: create accounts, set status, assign roles, reset passwords.
 * Gated by `user:manage` (held by SchoolAdmin). Roles are assigned by id from the tenant's own
 * role catalog (see /roles), so custom roles work here too.
 */
@ApiTags('users')
@ApiBearerAuth()
@Controller({ path: 'users', version: '1' })
@RequirePermissions(Permission.USER_MANAGE)
export class UsersController {
  constructor(
    private readonly repo: UsersRepository,
    private readonly access: AppAccessRepository,
    private readonly withoutEmail: StaffWithoutEmailRepository,
    private readonly mail: MailService,
    private readonly identity: IdentitySignInService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List tenant users with their roles and status' })
  list() {
    return this.repo.list();
  }

  @Post()
  @ApiOperation({
    summary:
      'Create a user. Staff of a school that signs in with Munaxa are invited by email to Munaxa; ' +
      'everyone else gets a temporary password (returned once, emailed when mail is configured).',
  })
  async create(@Body() dto: CreateUserDto) {
    const { user, signIn, linked } = await this.repo.create(dto);
    const name =
      [user.firstNameEn, user.lastNameEn].filter(Boolean).join(' ').trim() ||
      user.username ||
      undefined;
    return { user, linked, ...(await this.deliver(signIn, user.email ?? '', name)) };
  }

  @Post('link-candidates')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Parent or employee records a new account with this email and these roles could be ' +
      'connected to, for the administrator to confirm (sent as linkRecords on create)',
  })
  linkCandidates(@Body() dto: LinkCandidatesDto) {
    return this.repo.linkCandidates(dto.email, dto.roleIds);
  }

  @Post(':id/munaxa-without-email')
  @ApiOperation({
    summary: 'Add a staff member with no email at Munaxa again, by their employee number',
  })
  async addWithoutEmailAgain(@Param('id', ParseUUIDPipe) id: string) {
    return { munaxaWithoutEmail: await this.addAtMunaxa(id) };
  }

  @Post(':id/setup-code')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'A one-time setup code (3 days, used once) for a staff member with no email to choose ' +
      'their own password at Munaxa. Shown once; check it is really them before handing it over.',
  })
  async setupCode(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() caller: AuthenticatedUser,
  ) {
    const target = await this.withoutEmail.setupCodeTarget(id, caller.userId);
    const issued = await this.identity.issueSetupCode(
      target.school,
      target.organisation,
      target.sub,
      caller.userId,
    );
    if (!issued.ok)
      throw new BadRequestException(`Munaxa did not give a setup code (${issued.reason})`);
    return {
      code: issued.code,
      expiresAt: issued.expiresAt,
      organisation: issued.organisation,
      employeeNumber: issued.employeeNumber,
    };
  }

  /** Add (or find again) this no-email account at Identity and remember its subject. */
  private async addAtMunaxa(
    id: string,
  ): Promise<NonNullable<SignInDelivery['munaxaWithoutEmail']>> {
    const target = await this.withoutEmail.target(id);
    const added = await this.identity.addStaffWithoutEmail(
      target.school,
      target.organisation,
      target.employeeNumber,
    );
    if (added.result !== 'added') return added.result;
    await this.withoutEmail.remember(id, added.sub);
    return 'added';
  }

  @Post(':id/munaxa-invitation')
  @ApiOperation({ summary: 'Send a staff member their Munaxa sign-in invitation again' })
  async resendInvitation(@Param('id', ParseUUIDPipe) id: string) {
    const { school, email, organisation } = await this.repo.invitationTarget(id);
    return { munaxaInvitation: await this.identity.inviteStaff(school, email, organisation) };
  }

  @Post('app-access/parents/:parentId')
  @ApiOperation({
    summary: 'Give a parent access to the parent app (find or create their account)',
  })
  async grantParent(
    @Param('parentId', ParseUUIDPipe) parentId: string,
    @Body() dto: GrantAppAccessDto,
  ) {
    return this.granted(await this.access.grantParent(parentId, dto.email));
  }

  @Post('app-access/students/:studentId')
  @ApiOperation({ summary: 'Give a student access to the student app (email required)' })
  async grantStudent(
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Body() dto: GrantAppAccessDto,
  ) {
    if (!dto.email) throw new BadRequestException('An email address is needed to give app access');
    return this.granted(await this.access.grantStudent(studentId, dto.email));
  }

  @Post('app-access/employees/:employeeId')
  @ApiOperation({
    summary: 'Give a staff member access (teacher app, self-service, admin portal by role)',
  })
  async grantEmployee(
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @Body() dto: GrantAppAccessDto,
  ) {
    return this.granted(
      await this.access.grantEmployee(
        employeeId,
        dto.email,
        dto.roleIds ?? [],
        dto.withoutEmail === true,
      ),
    );
  }

  private async granted(grant: AppAccessGrant) {
    const { signIn, ...rest } = grant;
    if (signIn === undefined) return rest;
    if (grant.email === null) {
      // No email: no invitation. Identity adds the person by their employee number; their
      // administrator then gives them a setup code.
      return { ...rest, munaxaWithoutEmail: await this.addAtMunaxa(grant.userId) };
    }
    return { ...rest, ...(await this.deliver(signIn, grant.email, grant.name)) };
  }

  /** After the account committed: email the temporary password, or ask Identity to invite. */
  private async deliver(
    signIn: NewAccountSignIn,
    email: string,
    name: string | undefined,
  ): Promise<SignInDelivery> {
    if (signIn.kind === 'munaxa') {
      return {
        munaxaInvitation: await this.identity.inviteStaff(
          signIn.school,
          email,
          signIn.organisation,
        ),
      };
    }
    const { sent } = await this.mail.sendTemporaryPassword({
      to: email,
      userName: name,
      temporaryPassword: signIn.temporaryPassword,
    });
    return { temporaryPassword: signIn.temporaryPassword, emailed: sent };
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a user’s profile or status (suspend/disable/activate)' })
  update(@Param('id') id: string, @Body() dto: UpdateUserDto) {
    return this.repo.update(id, dto);
  }

  @Put(':id/roles')
  @ApiOperation({ summary: 'Replace a user’s assigned roles' })
  setRoles(
    @Param('id') id: string,
    @Body() dto: SetUserRolesDto,
    @CurrentUser() caller: AuthenticatedUser,
  ) {
    return this.repo.setRoles(id, dto, caller.userId);
  }

  @Post(':id/reset-password')
  @ApiOperation({
    summary: 'Reset to a new temporary password (returned once, emailed if configured)',
  })
  async resetPassword(@Param('id') id: string) {
    const { temporaryPassword, email, name } = await this.repo.resetPassword(id);
    if (email === null) return { temporaryPassword, emailed: false };
    const { sent } = await this.mail.sendTemporaryPassword({
      to: email,
      userName: name,
      temporaryPassword,
    });
    return { temporaryPassword, emailed: sent };
  }
}
