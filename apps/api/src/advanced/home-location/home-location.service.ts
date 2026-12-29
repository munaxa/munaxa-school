import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ParentScopeService } from '../../parent-portal/common/parent-scope.service';
import { HomeLocationRepository, type HomeRow } from './home-location.repository';
import { distanceMetres, MAX_PARENT_MOVE_M, parentMove } from './home-location.logic';

/**
 * A home as the office and the Parent app see it. `lat`/`lng` is the place drivers use (or, while
 * nothing is approved, the parent's first point); `pending` is a parent's place waiting for the
 * school, with how far it is from the approved place.
 */
function view(row: HomeRow | null) {
  if (!row) return null;
  const confirmed = row.confirmedAt !== null;
  const pending =
    row.pendingLat !== null && row.pendingLng !== null
      ? { lat: row.pendingLat, lng: row.pendingLng }
      : null;
  return {
    lat: row.lat,
    lng: row.lng,
    /** The office's point: a parent may move the home up to `maxMoveMetres` from it. */
    anchor:
      row.anchorLat !== null && row.anchorLng !== null
        ? { lat: row.anchorLat, lng: row.anchorLng }
        : null,
    /** False while a parent's first point waits for the office (drivers don't see it yet). */
    confirmed,
    /** A parent's new place waiting for the school (drivers keep `lat`/`lng` until approved). */
    pending: pending
      ? {
          ...pending,
          requestedAt: row.parentChangedAt,
          /** From the approved place; null while nothing is approved. */
          metres: confirmed
            ? Math.round(distanceMetres({ lat: row.lat, lng: row.lng }, pending))
            : null,
        }
      : null,
    source: row.source,
    parentChangedAt: row.parentChangedAt,
    updatedAt: row.updatedAt,
    maxMoveMetres: MAX_PARENT_MOVE_M,
  };
}

@Injectable()
export class HomeLocationService {
  constructor(
    private readonly repo: HomeLocationRepository,
    private readonly parents: ParentScopeService,
  ) {}

  private async requireStudent(studentId: string) {
    if (!(await this.repo.studentExists(studentId))) {
      throw new NotFoundException('Student not found');
    }
  }

  // --- Office ---------------------------------------------------------------------------------

  async officeGet(studentId: string) {
    await this.requireStudent(studentId);
    return { home: view(await this.repo.find(studentId)) };
  }

  /** The office (with the parent pointing at the map) saves where the child lives. */
  async officeSave(studentId: string, lat: number, lng: number) {
    await this.requireStudent(studentId);
    return { home: view(await this.repo.saveByOffice(studentId, lat, lng)) };
  }

  /**
   * The office approves a parent's waiting place. `requestedAt` (the change the office looked at)
   * stops it approving a newer change the parent sent meanwhile.
   */
  async officeConfirm(studentId: string, requestedAt?: string) {
    const current = await this.repo.find(studentId);
    if (!current) throw new NotFoundException('This student has no home location yet');
    this.assertSameRequest(current, requestedAt);
    const row = await this.repo.confirm(studentId);
    if (!row) throw new NotFoundException('This student has no home location yet');
    return { home: view(row) };
  }

  /** The office refuses a parent's waiting place: drivers keep the approved one. */
  async officeRefuse(studentId: string, requestedAt?: string) {
    const current = await this.repo.find(studentId);
    if (!current) throw new NotFoundException('This student has no home location yet');
    this.assertSameRequest(current, requestedAt);
    const row = await this.repo.refuse(studentId);
    if (row === false) throw new NotFoundException('Nothing is waiting for this student');
    return { home: view(row) };
  }

  private assertSameRequest(row: HomeRow, requestedAt?: string) {
    if (requestedAt === undefined) return;
    const at = row.parentChangedAt?.toISOString() ?? null;
    if (at !== requestedAt) {
      throw new ConflictException({
        message: 'The parent changed the place again. Look at the new one first.',
        code: 'HOME_CHANGED_AGAIN',
      });
    }
  }

  async officeRemove(studentId: string) {
    if (!(await this.repo.remove(studentId))) {
      throw new NotFoundException('This student has no home location yet');
    }
  }

  /** Parents' places waiting for the school, for the office to approve or refuse. */
  async review() {
    const rows = await this.repo.toReview();
    return rows.map((r) => ({
      studentId: r.studentId,
      student: r.student,
      home: view(r),
    }));
  }

  // --- Parents --------------------------------------------------------------------------------

  async parentGet(studentId: string) {
    await this.parents.assertChildAccess(studentId);
    return { home: view(await this.repo.find(studentId)) };
  }

  /**
   * A parent sends or moves their child's home (owner, 29 Dec 2026). Every change waits for the
   * school; drivers keep the approved place meanwhile. Still at most 2 km from the office's point.
   */
  async parentSave(studentId: string, lat: number, lng: number) {
    await this.parents.assertChildAccess(studentId);
    const current = await this.repo.find(studentId);
    const anchor =
      current && current.anchorLat !== null && current.anchorLng !== null
        ? { lat: current.anchorLat, lng: current.anchorLng }
        : null;
    const approved =
      current && current.confirmedAt !== null ? { lat: current.lat, lng: current.lng } : null;
    const move = parentMove(anchor, approved, { lat, lng });
    if (move.kind === 'too_far') {
      throw new BadRequestException({
        message: `The new place is ${(move.metres / 1000).toFixed(1)} km from the home the school saved. You can move it up to ${MAX_PARENT_MOVE_M / 1000} km; for a bigger change, ask the school office.`,
        code: 'HOME_TOO_FAR',
        metres: Math.round(move.metres),
        maxMoveMetres: MAX_PARENT_MOVE_M,
      });
    }
    const row = !approved
      ? await this.repo.firstByParent(studentId, lat, lng)
      : move.kind === 'withdraw'
        ? await this.repo.withdrawByParent(studentId)
        : await this.repo.changeByParent(studentId, lat, lng);
    // The office removed or replaced the home meanwhile: send it again as a first point.
    return { home: view(row ?? (await this.repo.firstByParent(studentId, lat, lng))) };
  }
}
