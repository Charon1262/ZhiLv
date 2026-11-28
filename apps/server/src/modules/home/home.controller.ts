import { Controller, Get, UseGuards } from '@nestjs/common';
import type { HomePayload } from '@zhilv/contracts';
import { HomeService } from './home.service';
import { OptionalSessionGuard } from '../../shared/auth/optional-session.guard';
import { CurrentUser } from '../../shared/auth/auth.module';

@Controller('v1/home')
@UseGuards(OptionalSessionGuard)
export class HomeController {
  constructor(private readonly home: HomeService) {}

  /** 首页聚合：未登录也可访问，登录后附带「我的行程」与「上次条件」 */
  @Get()
  get(@CurrentUser() user?: { id: number }): Promise<HomePayload> {
    return this.home.getHome(user?.id);
  }
}