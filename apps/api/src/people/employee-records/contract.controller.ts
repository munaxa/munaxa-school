import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permission } from '@school/domain';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../auth/decorators/require-permissions.decorator';
import type { AuthenticatedUser } from '../../auth/auth.types';
import { ContractService, type SalaryAccess } from './contract.service';

/** Salaries are seen and set only with the Salary viewer role's `hr:salary:read`. */
const salaryAccess = (user: AuthenticatedUser | undefined): SalaryAccess => ({
  canSeeSalary: user?.permissions.includes(Permission.HR_SALARY_READ) === true,
});
import { CreateContractDto, RenewContractDto, UpdateContractDto } from './contract.dto';

@ApiTags('hr-contracts')
@ApiBearerAuth()
@Controller({ path: 'employees/:employeeId/contracts', version: '1' })
export class ContractController {
  constructor(private readonly service: ContractService) {}

  @Post()
  @RequirePermissions(Permission.HR_CONTRACT_MANAGE)
  create(
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @Body() dto: CreateContractDto,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.service.create(employeeId, dto, salaryAccess(user));
  }

  @Get()
  @RequirePermissions(Permission.HR_CONTRACT_READ)
  list(
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.service.list(employeeId, salaryAccess(user));
  }

  @Get(':id')
  @RequirePermissions(Permission.HR_CONTRACT_READ)
  get(
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.service.get(employeeId, id, salaryAccess(user));
  }

  @Patch(':id')
  @RequirePermissions(Permission.HR_CONTRACT_MANAGE)
  update(
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateContractDto,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.service.update(employeeId, id, dto, salaryAccess(user));
  }

  @Post(':id/renew')
  @RequirePermissions(Permission.HR_CONTRACT_MANAGE)
  renew(
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RenewContractDto,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.service.renew(employeeId, id, dto, salaryAccess(user));
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(Permission.HR_CONTRACT_MANAGE)
  remove(
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.remove(employeeId, id);
  }
}
