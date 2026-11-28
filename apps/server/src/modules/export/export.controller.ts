import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import type { ExportAccepted, ExportRecord } from '@zhilv/contracts';
import { SessionGuard, CurrentUser } from '../../shared/auth/auth.module';
import { ExportService } from './export.service';

@Controller('v1')
@UseGuards(SessionGuard)
export class ExportController {
  constructor(private readonly exports: ExportService) {}

  @Post('trips/:id/export')
  @HttpCode(202)
  create(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<ExportAccepted> {
    return this.exports.requestExport(tripId, user.id);
  }

  @Get('trips/:id/exports')
  list(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) tripId: number,
  ): Promise<ExportRecord[]> {
    return this.exports.listExports(tripId, user.id);
  }

  /** 302 到对象存储的临时签名地址（5 分钟有效） */
  @Get('exports/:id/download')
  async download(
    @CurrentUser() user: { id: number },
    @Param('id', ParseIntPipe) exportId: number,
    @Res() response: Response,
  ): Promise<void> {
    const url = await this.exports.getDownloadUrl(exportId, user.id);
    response.redirect(302, url);
  }
}