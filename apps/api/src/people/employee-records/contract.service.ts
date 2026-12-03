import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ContractStatus, Prisma } from '@prisma/client';
import { ContractRepository, type ContractView } from './contract.repository';
import type {
  ContractAllowanceDto,
  CreateContractDto,
  RenewContractDto,
  UpdateContractDto,
} from './contract.dto';

/**
 * A contract's pay: shown and set only for a caller holding `hr:salary:read`, which only the Salary
 * viewer role carries (owner decision, 3 Dec 2026). Everyone else with the contracts tab sees the
 * contract without them, and is refused (403) if they try to set them.
 */
export const SALARY_FIELDS = ['baseSalary', 'currency', 'allowances', 'benefits'] as const;

/** Whether the caller may see and set a contract's pay. */
export interface SalaryAccess {
  readonly canSeeSalary: boolean;
}

/** The contract with its pay removed (set to null), unless the caller may see it. */
export function withSalaryRule(contract: ContractView, access: SalaryAccess): ContractView {
  if (access.canSeeSalary) return contract;
  return { ...contract, baseSalary: null, currency: null, allowances: null, benefits: null };
}

function refuseSalaryInput(dto: object, access: SalaryAccess): void {
  if (access.canSeeSalary) return;
  const record = dto as Record<string, unknown>;
  if (SALARY_FIELDS.some((field) => record[field] !== undefined)) {
    throw new ForbiddenException('Setting a contract salary needs the Salary viewer role.');
  }
}

/** Normalise allowance DTOs into a plain JSON array for Prisma's Json column. */
function toJson(allowances: ContractAllowanceDto[]): Prisma.InputJsonValue {
  return allowances.map((a) => ({ name: a.name, amount: a.amount }));
}

@Injectable()
export class ContractService {
  constructor(private readonly repo: ContractRepository) {}

  async create(
    employeeId: string,
    dto: CreateContractDto,
    access: SalaryAccess,
  ): Promise<ContractView> {
    refuseSalaryInput(dto, access);
    await this.assertEmployee(employeeId);
    return withSalaryRule(await this.repo.create(employeeId, this.toCreateInput(dto)), access);
  }

  async list(employeeId: string, access: SalaryAccess): Promise<ContractView[]> {
    await this.assertEmployee(employeeId);
    const contracts = await this.repo.listForEmployee(employeeId);
    return contracts.map((contract) => withSalaryRule(contract, access));
  }

  async get(employeeId: string, id: string, access: SalaryAccess): Promise<ContractView> {
    return withSalaryRule(await this.find(employeeId, id), access);
  }

  async update(
    employeeId: string,
    id: string,
    dto: UpdateContractDto,
    access: SalaryAccess,
  ): Promise<ContractView> {
    refuseSalaryInput(dto, access);
    await this.find(employeeId, id);
    const data: Prisma.EmploymentContractUncheckedUpdateInput = { ...this.toUpdateInput(dto) };
    if (dto.status !== undefined) data.status = dto.status;
    return withSalaryRule(await this.repo.update(id, data), access);
  }

  async renew(
    employeeId: string,
    id: string,
    dto: RenewContractDto,
    access: SalaryAccess,
  ): Promise<ContractView> {
    refuseSalaryInput(dto, access);
    const previous = await this.find(employeeId, id);
    if (previous.status === ContractStatus.RENEWED) {
      throw new BadRequestException('This contract has already been renewed.');
    }
    return withSalaryRule(await this.repo.renew(previous, this.toCreateInput(dto)), access);
  }

  async remove(employeeId: string, id: string): Promise<void> {
    await this.find(employeeId, id);
    await this.repo.softDelete(id);
  }

  /** The stored contract, pay included: for this service's own checks, never returned as is. */
  private async find(employeeId: string, id: string): Promise<ContractView> {
    const contract = await this.repo.findById(id);
    if (!contract || contract.employeeId !== employeeId) {
      throw new NotFoundException('Contract not found');
    }
    return contract;
  }

  private async assertEmployee(employeeId: string) {
    if (!(await this.repo.employeeExists(employeeId))) {
      throw new NotFoundException('Employee not found');
    }
  }

  private toCreateInput(
    dto: CreateContractDto,
  ): Omit<Prisma.EmploymentContractUncheckedCreateInput, 'tenantId' | 'employeeId'> {
    if (dto.endDate && new Date(dto.endDate) < new Date(dto.startDate)) {
      throw new BadRequestException('endDate must be on or after startDate');
    }
    return {
      contractType: dto.contractType,
      startDate: new Date(dto.startDate),
      ...(dto.title !== undefined ? { title: dto.title } : {}),
      ...(dto.endDate !== undefined ? { endDate: new Date(dto.endDate) } : {}),
      ...(dto.baseSalary !== undefined ? { baseSalary: dto.baseSalary } : {}),
      ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
      ...(dto.allowances !== undefined ? { allowances: toJson(dto.allowances) } : {}),
      ...(dto.benefits !== undefined ? { benefits: dto.benefits } : {}),
      ...(dto.workingHours !== undefined ? { workingHours: dto.workingHours } : {}),
      ...(dto.vacationDays !== undefined ? { vacationDays: dto.vacationDays } : {}),
      ...(dto.signedDocumentId !== undefined ? { signedDocumentId: dto.signedDocumentId } : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
    };
  }

  private toUpdateInput(dto: UpdateContractDto): Prisma.EmploymentContractUncheckedUpdateInput {
    const out: Prisma.EmploymentContractUncheckedUpdateInput = {};
    if (dto.contractType !== undefined) out.contractType = dto.contractType;
    if (dto.title !== undefined) out.title = dto.title;
    if (dto.startDate !== undefined) out.startDate = new Date(dto.startDate);
    if (dto.endDate !== undefined) out.endDate = dto.endDate ? new Date(dto.endDate) : null;
    if (dto.baseSalary !== undefined) out.baseSalary = dto.baseSalary;
    if (dto.currency !== undefined) out.currency = dto.currency;
    if (dto.allowances !== undefined) out.allowances = toJson(dto.allowances);
    if (dto.benefits !== undefined) out.benefits = dto.benefits;
    if (dto.workingHours !== undefined) out.workingHours = dto.workingHours;
    if (dto.vacationDays !== undefined) out.vacationDays = dto.vacationDays;
    if (dto.signedDocumentId !== undefined) out.signedDocumentId = dto.signedDocumentId;
    if (dto.notes !== undefined) out.notes = dto.notes;
    return out;
  }
}
