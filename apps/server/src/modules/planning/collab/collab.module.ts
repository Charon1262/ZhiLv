import { Module } from '@nestjs/common';
import { InvitationController, TripCollabController } from './collab.controller';
import { CollabRepository } from './collab.repository';
import { CollabService } from './collab.service';
import { TripEditRepository } from '../trip-edit.repository';
import { TripRepository } from '../trip.repository';

/** M10 协作：邀请码、成员、转交归属（BR-08 / BR-10 / BR-20） */
@Module({
  controllers: [TripCollabController, InvitationController],
  providers: [CollabRepository, CollabService, TripRepository, TripEditRepository],
  exports: [CollabService],
})
export class CollabModule {}