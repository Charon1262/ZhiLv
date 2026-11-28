import { Injectable, Logger } from '@nestjs/common';
import { chromium, type Browser } from 'playwright-core';
import { ConfigService } from '@nestjs/config';

/**
 * HTML → PDF。
 * 开发期用本机 Edge（channel=msedge），生产用 playwright 自带 chromium；
 * 通过 PDF_BROWSER_CHANNEL 切换，避免为跑通功能额外下载浏览器。
 */
@Injectable()
export class PdfService {
  private readonly logger = new Logger(PdfService.name);
  private readonly channel: string;

  constructor(config: ConfigService) {
    this.channel = config.get<string>('PDF_BROWSER_CHANNEL') ?? 'msedge';
  }

  async render(html: string): Promise<Buffer> {
    let browser: Browser | null = null;
    try {
      browser = await chromium.launch({ channel: this.channel, headless: true });
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      const pdf = await page.pdf({
        format: 'A4',
        printBackground: true,
        margin: { top: '12mm', right: '10mm', bottom: '12mm', left: '10mm' },
      });
      return Buffer.from(pdf);
    } catch (error) {
      this.logger.error(`PDF 渲染失败（channel=${this.channel}）: ${(error as Error).message}`);
      throw error;
    } finally {
      await browser?.close();
    }
  }
}
