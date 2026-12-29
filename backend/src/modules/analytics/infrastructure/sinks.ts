import { FirehoseClient, PutRecordBatchCommand } from '@aws-sdk/client-firehose';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { EventEnvelope } from '../domain/events';
import { googleConversionPayload, metaPurchasePayload, PurchaseConversion } from '../domain/conversions';

/** Where validated events go. Production: Kinesis Firehose -> S3 (Parquet) -> Athena. */
export interface EventSink {
  readonly name: string;
  write(events: EventEnvelope[]): Promise<void>;
}
export const EVENT_SINK = Symbol('EVENT_SINK');

@Injectable()
export class LogEventSink implements EventSink {
  readonly name = 'log';
  private readonly logger = new Logger('AnalyticsEvents');
  async write(events: EventEnvelope[]): Promise<void> {
    for (const e of events) this.logger.debug(JSON.stringify(e));
  }
}

/** Firehose PutRecordBatch (<=500 records / 4 MB per call). Newline-delimited JSON, one event per record. */
@Injectable()
export class FirehoseEventSink implements EventSink {
  readonly name = 'firehose';
  private readonly client: FirehoseClient;

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {
    this.client = new FirehoseClient({ region: cfg.AWS_REGION });
  }

  async write(events: EventEnvelope[]): Promise<void> {
    for (let i = 0; i < events.length; i += 400) {
      const batch = events.slice(i, i + 400);
      let pending = batch.map((e) => ({ Data: Buffer.from(`${JSON.stringify(e)}\n`) }));
      for (let attempt = 0; attempt < 3 && pending.length; attempt++) {
        const res = await this.client.send(new PutRecordBatchCommand({ DeliveryStreamName: this.cfg.FIREHOSE_STREAM!, Records: pending }));
        if (!res.FailedPutCount) return void (pending = []);
        // Retry only the records Firehose rejected.
        pending = pending.filter((_, idx) => res.RequestResponses?.[idx]?.ErrorCode);
        await new Promise((r) => setTimeout(r, 100 * 2 ** attempt));
      }
      if (pending.length) throw new Error(`${pending.length} analytics records could not be delivered to Firehose`);
    }
  }
}

/** Server-to-server ad conversions (consent-gated by the caller). */
export interface ConversionSink {
  readonly name: string;
  readonly enabled: boolean;
  sendPurchase(c: PurchaseConversion): Promise<void>;
}
export const CONVERSION_SINKS = Symbol('CONVERSION_SINKS');

@Injectable()
export class MetaCapiSink implements ConversionSink {
  readonly name = 'meta-capi';
  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}
  get enabled(): boolean {
    return !!(this.cfg.META_PIXEL_ID && this.cfg.META_CAPI_TOKEN);
  }
  async sendPurchase(c: PurchaseConversion): Promise<void> {
    const res = await fetch(`https://graph.facebook.com/v20.0/${this.cfg.META_PIXEL_ID}/events?access_token=${encodeURIComponent(this.cfg.META_CAPI_TOKEN!)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(metaPurchasePayload(c, this.cfg.META_TEST_EVENT_CODE)),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(`Meta CAPI ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
}

/** Google Ads offline click conversions. Needs an OAuth access token minted outside this service. */
@Injectable()
export class GoogleAdsSink implements ConversionSink {
  readonly name = 'google-ads';
  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}
  get enabled(): boolean {
    return !!(this.cfg.GOOGLE_ADS_CUSTOMER_ID && this.cfg.GOOGLE_ADS_DEVELOPER_TOKEN && this.cfg.GOOGLE_ADS_CONVERSION_ACTION && this.cfg.GOOGLE_ADS_ACCESS_TOKEN);
  }
  async sendPurchase(c: PurchaseConversion): Promise<void> {
    const body = googleConversionPayload(c, this.cfg.GOOGLE_ADS_CONVERSION_ACTION!);
    if (!body) return; // no gclid: nothing to attribute
    const res = await fetch(`https://googleads.googleapis.com/v17/customers/${this.cfg.GOOGLE_ADS_CUSTOMER_ID}:uploadClickConversions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.cfg.GOOGLE_ADS_ACCESS_TOKEN}`, 'developer-token': this.cfg.GOOGLE_ADS_DEVELOPER_TOKEN! },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(`Google Ads ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
}
