import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ParentScopeService } from '../../parent-portal/common/parent-scope.service';
import { HomeLocationRepository, type HomeRow } from './home-location.repository';
import { MAX_PARENT_MOVE_M, parentMove } from './home-location.logic';

/** A home as the office and the Parent app see it. */
function view(row: HomeRow | null) {
  if (!row) return null;
  return {
    lat: row.lat,
    lng: row.lng,
    /** The office's point: a parent may move the home up to `maxMoveMetres` from it. */
    anchor:
      row.anchorLat !== null && row.anchorLng !== null
        ? { lat: row.anchorLat, lng: row.anchorLng }
        : null,
    /** False while a parent's point waits for the office (drivers don't see it yet). */
    confirmed: row.confirmedAt !== null,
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

  /** The office accepts a parent's point (or marks a parent's move as seen). */
  async officeConfirm(studentId: string) {
    const row = await this.repo.confirm(studentId);
    if (!row) throw new NotFoundException('This student has no home location yet');
    return { home: view(row) };
  }

  async officeRemove(studentId: string) {
    if (!(await this.repo.remove(studentId))) {
      throw new NotFoundException('This student has no home location yet');
    }
  }

  /** Homes sent or moved by parents, for the office to look at. */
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
   * A parent sends or moves their child's home. Within 2 km of the office's point it is used at
   * once (the office sees it changed); with no office point yet it waits for the office.
   */
  async parentSave(studentId: string, lat: number, lng: number) {
    await this.parents.assertChildAccess(studentId);
    const current = await this.repo.find(studentId);
    const anchor =
      current && current.anchorLat !== null && current.anchorLng !== null
        ? { lat: current.anchorLat, lng: current.anchorLng }
        : null;
    const move = parentMove(anchor, { lat, lng });
    if (move.kind === 'too_far') {
      throw new BadRequestException({
        message: `The new place is ${(move.metres / 1000).toFixed(1)} km from the home the school saved. You can move it up to ${MAX_PARENT_MOVE_M / 1000} km; for a bigger change, ask the school office.`,
        code: 'HOME_TOO_FAR',
        metres: Math.round(move.metres),
        maxMoveMetres: MAX_PARENT_MOVE_M,
      });
    }
    const row = await this.repo.saveByParent(studentId, lat, lng, move.kind === 'apply');
    return { home: view(row) };
  }
}
