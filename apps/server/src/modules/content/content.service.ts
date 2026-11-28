import { Injectable } from '@nestjs/common';
import type { HomeDestination, PlanDestinationOption, PlanTagGroups } from '@zhilv/contracts';
import { ContentRepository } from './content.repository';
import type { PoiCandidate, ReasonRule } from './content.types';

/** D4 内容供给域对外的读取出口；其它域不直接查内容表 */
@Injectable()
export class ContentService {
  constructor(private readonly repo: ContentRepository) {}

  listHotDestinations(limit = 6): Promise<HomeDestination[]> {
    return this.repo.listHotDestinations(limit);
  }

  listSelectableDestinations(): Promise<PlanDestinationOption[]> {
    return this.repo.listSelectableDestinations();
  }

  listTagGroups(): Promise<PlanTagGroups> {
    return this.repo.listTagGroups();
  }

  listPoisByCity(cityCode: string): Promise<PoiCandidate[]> {
    return this.repo.listPoisByCity(cityCode);
  }

  findDestinationNames(names: string[]): Promise<Array<{ id: number; name: string; cityCode: string }>> {
    return this.repo.findDestinationNames(names);
  }

  listAllVisiblePois() {
    return this.repo.listAllVisiblePois();
  }

  listReasonRules(): Promise<ReasonRule[]> {
    return this.repo.listReasonRules();
  }
}