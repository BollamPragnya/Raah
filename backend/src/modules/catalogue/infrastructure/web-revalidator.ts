import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';

/** Triggers Next.js on-demand ISR revalidation when content changes. */
@Injectable()
export class WebRevalidator {
  private readonly logger = new Logger(WebRevalidator.name);

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  async revalidate(paths: string[]): Promise<void> {
    if (!this.cfg.REVALIDATE_SECRET || paths.length === 0) return;
    const res = await fetch(`${this.cfg.PUBLIC_WEB_URL.replace(/\/$/, '')}/api/revalidate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-revalidate-secret': this.cfg.REVALIDATE_SECRET },
      body: JSON.stringify({ paths }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) throw new Error(`revalidate responded ${res.status}`);
    this.logger.log(`revalidated ${paths.join(', ')}`);
  }
}
