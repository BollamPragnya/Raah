import { Module } from '@nestjs/common';
import { MediaPipelineService } from './application/media-pipeline.service';
import { MediaResizeProcessor } from './infrastructure/media-resize.processor';
import { MediaController } from './presentation/media.controller';
import { TenantMediaController } from './presentation/tenant-media.controller';

@Module({
  controllers: [MediaController, TenantMediaController],
  providers: [MediaPipelineService, MediaResizeProcessor],
  exports: [MediaPipelineService, MediaResizeProcessor],
})
export class MediaModule {}
