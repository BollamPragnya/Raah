import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { ReviewMediaService } from '../application/review-media.service';
import { MediaKind } from '../domain/media-rules';

class UploadQuery {
  @IsIn(['REEL', 'PHOTO']) kind!: MediaKind;
  @IsOptional() @IsString() @MaxLength(140) caption?: string;
}
class StatusQuery {
  @IsOptional() @IsIn(['PENDING', 'APPROVED', 'REJECTED']) status?: string;
}
class DecideDto {
  @IsIn(['APPROVED', 'REJECTED']) verdict!: 'APPROVED' | 'REJECTED';
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

/** The request body is the file itself (Content-Type says what it is); it is capped while it streams in, not after. */
function readBody(req: Request, max: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (Number(req.header('content-length') ?? 0) > max) {
      req.resume(); // read and discard the upload so the client gets our answer instead of a dropped connection
      return reject(new AppError('VALIDATION_FAILED', `The file is larger than ${max / 1024 / 1024} MB`));
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    req.on('data', (c: Buffer) => {
      if (failed) return;
      size += c.length;
      if (size > max) {
        failed = true;
        chunks.length = 0;
        req.resume(); // drain and discard the rest
        return reject(new AppError('VALIDATION_FAILED', `The file is larger than ${max / 1024 / 1024} MB`));
      }
      chunks.push(c);
    });
    req.on('end', () => !failed && resolve(Buffer.concat(chunks)));
    req.on('error', (e) => !failed && reject(e));
  });
}

@ApiTags('reviews')
@ApiBearerAuth()
@Controller()
export class ReviewMediaController {
  constructor(private readonly media: ReviewMediaService) {}

  @Post('reviews/:id/media')
  @RateLimit({ name: 'review-media-upload', limit: 10, windowSeconds: 3600, by: ['user'] })
  async upload(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query() q: UploadQuery, @Req() req: Request) {
    const mime = (req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    const body = await readBody(req, this.media.maxBytes(q.kind));
    return this.media.upload(u.sub, id, q.kind, mime, body, q.caption);
  }

  @Get('reviews/:id/media')
  mine(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.media.mine(u.sub, id);
  }

  @Delete('reviews/media/:mediaId')
  @HttpCode(204)
  async remove(@CurrentUser() u: AuthUser, @Param('mediaId', ParseUUIDPipe) mediaId: string): Promise<void> {
    await this.media.remove(u.sub, mediaId);
  }

  @Roles('ADMIN', 'OPS_MANAGER', 'SUPPORT_AGENT')
  @Get('admin/reviews/media')
  queue(@Query() q: StatusQuery) {
    return this.media.queue(q.status);
  }

  @Roles('ADMIN', 'OPS_MANAGER', 'SUPPORT_AGENT')
  @Post('admin/reviews/media/:id/decide')
  @HttpCode(200)
  decide(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideDto) {
    return this.media.decide(a, id, dto.verdict, dto.note);
  }
}
