import { Module } from '@nestjs/common';
import { PlanningModule } from '../planning/planning.module';
import { ExportController } from './export.controller';
import { ExportRepository } from './export.repository';
import { ExportService } from './export.service';
import { PdfService } from './pdf.service';

/** M13 导出：独立模块，依赖规划域的行程读取，不反向依赖 */
@Module({
  imports: [PlanningModule],
  controllers: [ExportController],
  providers: [ExportRepository, ExportService, PdfService],
  exports: [ExportService],
})
export class ExportModule {}