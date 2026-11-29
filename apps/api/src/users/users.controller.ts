import {
  BadRequestException,
  Body,
  Controller,
  Get,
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
import { MailService } from '../mail/mail.service';
import {
  IdentitySignInService,
  type StaffInvitation,
} from '../auth/identity-sign-in/identity-sign-in.service';
import { AppAccessRepository, type AppAccessGrant } from './app-access.repository';
import { UsersRepository, type NewAccountSignIn } from './users.repository';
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
    return { user, linked, ...(await this.deliver(signIn, user.email, name)) };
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
    return this.granted(await this.access.grantEmployee(employeeId, dto.email, dto.roleIds ?? []));
  }

  private async granted(grant: AppAccessGrant) {
    const { signIn, ...rest } = grant;
    return {
      ...rest,
      ...(signIn === undefined ? {} : await this.deliver(signIn, grant.email, grant.name)),
    };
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
  setRoles(@Param('id') id: string, @Body() dto: SetUserRolesDto) {
    return this.repo.setRoles(id, dto);
  }

  @Post(':id/reset-password')
  @ApiOperation({
    summary: 'Reset to a new temporary password (returned once, emailed if configured)',
  })
  async resetPassword(@Param('id') id: string) {
    const { temporaryPassword, email, name } = await this.repo.resetPassword(id);
    const { sent } = await this.mail.sendTemporaryPassword({
      to: email,
      userName: name,
      temporaryPassword,
    });
    return { temporaryPassword, emailed: sent };
  }
}
