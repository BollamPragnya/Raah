import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../auth/auth.decorators';
import { AppError } from '../errors/app-error';
import { Bucket } from './object-storage';
import { LocalObjectStorage } from './local-object-storage';

/** The biggest upload any policy allows (100 MB videos); each policy then enforces its own cap. */
const HARD_LIMIT = 101 * 1024 * 1024;

const asBucket = (bucket: string): Bucket => {
  if (bucket !== 'public' && bucket !== 'private') throw new AppError('NOT_FOUND', 'Not found');
  return bucket;
};

/**
 * Serves and receives files for LocalObjectStorage, so uploads work on a laptop exactly as they do against S3: a signed
 * POST form (catalogue media, partner photos, KYC) or a signed PUT (visa documents). Registered only in development
 * when no AWS credentials exist.
 */
@ApiExcludeController()
@Controller('storage')
export class LocalStorageController {
  constructor(private readonly storage: LocalObjectStorage) {}

  @Public()
  @Post('upload')
  @HttpCode(204)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: HARD_LIMIT, files: 1 } }))
  async upload(@Body() body: Record<string, string>, @UploadedFile() file: { buffer: Buffer; size: number } | undefined): Promise<void> {
    const policy = this.storage.readPolicy(body.policy ?? '', body.signature ?? '');
    if (!policy) throw new AppError('FORBIDDEN', 'This upload link has expired or is not valid');
    if (body.key !== policy.k) throw new AppError('FORBIDDEN', 'The file name does not match the upload link');
    if (body['Content-Type'] !== policy.ct) throw new AppError('FORBIDDEN', 'The content type does not match the upload link');
    if (!file || file.size < 1) throw new AppError('VALIDATION_FAILED', 'No file was sent');
    if (file.size > policy.max) throw new AppError('VALIDATION_FAILED', `The file is larger than ${Math.floor(policy.max / 1024 / 1024)} MB`);
    await this.storage.put({ bucket: policy.b, key: policy.k, body: file.buffer, contentType: policy.ct });
  }

  @Public()
  @Put('put/:bucket/*key')
  @HttpCode(200)
  async putObject(@Param('bucket') bucket: string, @Param('key') parts: string | string[], @Query() q: { exp?: string; ct?: string; sig?: string }, @Req() req: Request): Promise<void> {
    const b = asBucket(bucket);
    const key = Array.isArray(parts) ? parts.join('/') : parts;
    if (!this.storage.verifyPut(b, key, q)) throw new AppError('FORBIDDEN', 'This upload link has expired or is not valid');
    const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim();
    if (type !== q.ct) throw new AppError('FORBIDDEN', 'The content type does not match the upload link');
    const body = await readBody(req, HARD_LIMIT);
    if (body.length < 1) throw new AppError('VALIDATION_FAILED', 'No file was sent');
    await this.storage.put({ bucket: b, key, body, contentType: q.ct! });
  }

  @Public()
  @Get(':bucket/*key')
  async file(@Param('bucket') bucket: string, @Param('key') parts: string | string[], @Query() q: { exp?: string; sig?: string; name?: string }, @Req() req: Request, @Res() res: Response): Promise<void> {
    const key = Array.isArray(parts) ? parts.join('/') : parts;
    const b = asBucket(bucket);
    if (!this.storage.verify(b, key, q)) throw new AppError('NOT_FOUND', 'This link has expired');
    const meta = await this.storage.head({ bucket: b, key });
    if (!meta) throw new AppError('NOT_FOUND', 'Not found');
    const body = await this.storage.get({ bucket: b, key });
    res.setHeader('content-type', meta.contentType ?? 'application/octet-stream');
    // Public files are cached like a CDN would; private ones only briefly.
    res.setHeader('cache-control', b === 'public' ? 'public, max-age=86400' : 'private, max-age=60');
    res.setHeader('accept-ranges', 'bytes');
    // Public files are meant to be shown on other sites too (a business's own storefront domain), as a CDN would allow.
    if (b === 'public') res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (q.name) res.setHeader('content-disposition', `attachment; filename="${q.name.replace(/[^\w.\-]/g, '_')}"`);
    // Byte ranges, as S3 serves them: browsers stream and loop videos with these instead of re-downloading the file.
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, body.length - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
      if (start >= body.length || start > end) {
        res.status(416).setHeader('content-range', `bytes */${body.length}`);
        res.end();
        return;
      }
      res.status(206).setHeader('content-range', `bytes ${start}-${end}/${body.length}`);
      res.send(body.subarray(start, end + 1));
      return;
    }
    res.send(body);
  }
}

/** Reads a raw request body (the PUT upload), refusing anything over the limit. */
function readBody(req: Request, limit: number): Promise<Buffer> {
  // A parser may already have consumed it (for example a JSON body); a file upload never has one.
  const parsed = (req as Request & { rawBody?: Buffer }).rawBody;
  if (parsed) return Promise.resolve(parsed);
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new AppError('VALIDATION_FAILED', 'The file is too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
