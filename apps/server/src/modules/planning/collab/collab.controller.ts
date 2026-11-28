import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import type {
  InvitationInfo,
  InvitationPreview,
  JoinTripResult,
  TripMemberInfo,
} from '@zhilv/contracts';
import { invitationCodeSchema, transferOwnerSchema } from '@zhilv/contracts';
import { SessionGuard, CurrentUser } from '../../../shared/auth/auth.module';
import { parseOrThrow } from '../../../shared/common/validate';
import { CollabService } from './collab.service';

/** 行程内的协作子资源 */
@Controller('v1/trips')
@UseGuards(SessionGuard)
export class TripCollabController {
  constructor(private readonly collab: CollabService) {}

  @Get(':id/members')
  members(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<TripMemberInfo[]> {
    return this.collab.listMembers(tripId, user.id);
  }

  /** 生成或重置邀请码（BR-08） */
  @Post(':id/invitations')
  @HttpCode(200)
  invite(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<InvitationInfo> {
    return this.collab.createInvitation(tripId, user.id);
  }

  @Get(':id/invitations')
  invitation(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<InvitationInfo | null> {
    return this.collab.getInvitation(tripId, user.id);
  }

  @Delete(':id/members/:userId')
  @HttpCode(200)
  async removeMember(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
    @Param('userId', ParseIntPipe) targetUserId: number,
  ): Promise<{ ok: boolean }> {
    await this.collab.removeMember(tripId, targetUserId, user.id);
    return { ok: true };
  }

  /** 转交归属（BR-20） */
  @Post(':id/transfer')
  @HttpCode(200)
  async transfer(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
    @Body() body: unknown,
  ): Promise<{ ok: boolean }> {
    const input = parseOrThrow(transferOwnerSchema, body);
    await this.collab.transferOwner(tripId, input.toUserId, user.id);
    return { ok: true };
  }
}

/** 邀请码本身（凭证走请求体，不进 URL，避免落日志） */
@Controller('v1/invitations')
@UseGuards(SessionGuard)
export class InvitationController {
  constructor(private readonly collab: CollabService) {}

  @Post('preview')
  @HttpCode(200)
  preview(@Body() body: unknown): Promise<InvitationPreview> {
    const input = parseOrThrow(invitationCodeSchema, body);
    return this.collab.preview(input.code);
  }

  @Post('accept')
  @HttpCode(200)
  accept(
    @CurrentUser() user: { id: number },
    @Body() body: unknown,
  ): Promise<JoinTripResult> {
    const input = parseOrThrow(invitationCodeSchema, body);
    return this.collab.accept(input.code, user.id);
  }
}