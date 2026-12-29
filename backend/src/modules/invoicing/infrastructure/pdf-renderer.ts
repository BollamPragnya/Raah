import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';

export interface RenderedDocument {
  body: Buffer;
  mime: 'application/pdf' | 'text/html';
  extension: 'pdf' | 'html';
}

/** HTML -> document. Business code never touches the browser. */
export interface PdfRenderer {
  render(html: string): Promise<RenderedDocument>;
}

export const PDF_RENDERER = Symbol('PDF_RENDERER');

/** Headless Chromium via puppeteer-core (point CHROMIUM_EXECUTABLE_PATH at a Chrome/Chromium binary). */
@Injectable()
export class ChromiumPdfRenderer implements PdfRenderer {
  private readonly logger = new Logger(ChromiumPdfRenderer.name);

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  async render(html: string): Promise<RenderedDocument> {
    const executablePath = this.cfg.CHROMIUM_EXECUTABLE_PATH;
    if (!executablePath) {
      // Development without a browser: keep the HTML so the flow still completes end to end.
      this.logger.warn('CHROMIUM_EXECUTABLE_PATH not set: storing HTML instead of PDF');
      return { body: Buffer.from(html, 'utf8'), mime: 'text/html', extension: 'html' };
    }
    const puppeteer = await import('puppeteer-core');
    const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
    try {
      const page = await browser.newPage();
      // Documents are self-contained; block any network access a malicious template value could trigger.
      await page.setRequestInterception(true);
      page.on('request', (r) => (r.url().startsWith('data:') || r.url() === 'about:blank' ? void r.continue() : void r.abort()));
      await page.setContent(html, { waitUntil: 'load', timeout: 15_000 });
      const pdf = await page.pdf({ format: 'A4', printBackground: true, margin: { top: '16mm', bottom: '16mm', left: '12mm', right: '12mm' } });
      return { body: Buffer.from(pdf), mime: 'application/pdf', extension: 'pdf' };
    } finally {
      await browser.close();
    }
  }
}
