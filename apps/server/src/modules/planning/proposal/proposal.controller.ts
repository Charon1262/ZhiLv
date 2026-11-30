import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { ProposalDetail, TripDetail } from '@zhilv/contracts';
import { createProposalSchema } from '@zhilv/contracts';
import { SessionGuard, CurrentUser } from '../../../shared/auth/auth.module';
import { parseOrThrow } from '../../../shared/common/validate';
import { ProposalService } from './proposal.service';

/** M09 AI 调整：提案生成、查看、接受、放弃 */
@Controller('v1')
@UseGuards(SessionGuard)
export class ProposalController {
  constructor(private readonly proposals: ProposalService) {}

  @Post('trips/:id/proposals')
  @HttpCode(200)
  create(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
    @Body() body: unknown,
  ): Promise<ProposalDetail> {
    const input = parseOrThrow(createProposalSchema, body);
    return this.proposals.create(tripId, user.id, input.instruction);
  }

  @Get('trips/:id/proposals')
  pending(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<ProposalDetail | null> {
    return this.proposals.pending(tripId, user.id);
  }

  @Get('proposals/:id')
  detail(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) proposalId: number,
  ): Promise<ProposalDetail> {
    return this.proposals.get(proposalId, user.id);
  }

  @Post('proposals/:id/apply')
  @HttpCode(200)
  apply(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) proposalId: number,
  ): Promise<TripDetail> {
    return this.proposals.apply(proposalId, user.id);
  }

  @Post('proposals/:id/reject')
  @HttpCode(200)
  async reject(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) proposalId: number,
  ): Promise<{ ok: boolean }> {
    await this.proposals.reject(proposalId, user.id);
    return { ok: true };
  }
}