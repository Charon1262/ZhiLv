import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { FavoriteItem, TipCard } from '@zhilv/contracts';
import { favoriteCreateSchema, favoriteUpdateSchema } from '@zhilv/contracts';
import { SessionGuard, CurrentUser } from '../../shared/auth/auth.module';
import { parseOrThrow } from '../../shared/common/validate';
import { FavoriteService } from './favorite.service';
import { TipService } from './tip.service';

@Controller('v1/favorites')
@UseGuards(SessionGuard)
export class FavoriteController {
  constructor(private readonly favorites: FavoriteService) {}

  @Get()
  list(@CurrentUser() user: { id: number }): Promise<FavoriteItem[]> {
    return this.favorites.list(user.id);
  }

  @Post()
  @HttpCode(200)
  add(@CurrentUser() user: { id: number }, @Body() body: unknown): Promise<{ id: number }> {
    const input = parseOrThrow(favoriteCreateSchema, body);
    return this.favorites.add({
      userId: user.id,
      targetType: input.targetType,
      targetId: input.targetId,
      note: input.note,
      category: input.category,
    });
  }

  @Patch(':id')
  @HttpCode(200)
  async update(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) favoriteId: number,
    @Body() body: unknown,
  ): Promise<{ ok: boolean }> {
    const input = parseOrThrow(favoriteUpdateSchema, body);
    await this.favorites.update(favoriteId, user.id, input);
    return { ok: true };
  }

  @Delete(':id')
  @HttpCode(200)
  async remove(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) favoriteId: number,
  ): Promise<{ ok: boolean }> {
    await this.favorites.remove(favoriteId, user.id);
    return { ok: true };
  }
}

/** M12 贴士：首页、城市、行程内 */
@Controller('v1')
export class TipController {
  constructor(private readonly tips: TipService) {}

  @Get('destinations/:id/tips')
  byDestination(@Param('id', ParseIntPipe) destinationId: number): Promise<TipCard[]> {
    return this.tips.listByDestination(destinationId);
  }

  @Get('trips/:id/tips')
  @UseGuards(SessionGuard)
  forTrip(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<TipCard[]> {
    return this.tips.listForTrip(tripId, user.id);
  }

  @Post('trips/:id/tips/:tipId/dismiss')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async dismiss(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
    @Param('tipId', ParseIntPipe) tipId: number,
  ): Promise<{ ok: boolean }> {
    await this.tips.dismiss(tripId, tipId, user.id);
    return { ok: true };
  }
}