import { DynamicModule, Global, Module } from '@nestjs/common';
import { LocalObjectStorage } from './local-object-storage';
import { LocalStorageController } from './local-storage.controller';
import { OBJECT_STORAGE } from './object-storage';
import { S3ObjectStorage } from './s3-object-storage';

/**
 * Production and staging always store files in S3: nothing there can fall back to the server's disk, and
 * STORAGE_DRIVER=local is refused. Local disk is for development and tests only, without AWS credentials
 * (STORAGE_DRIVER=local forces it, =s3 forbids it), so nothing that stores a file (invoices, vouchers, media)
 * is blocked on a laptop.
 */
export function usesLocalStorage(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV === 'production' || env.NODE_ENV === 'staging') {
    if (env.STORAGE_DRIVER === 'local') throw new Error(`STORAGE_DRIVER=local is not allowed when NODE_ENV=${env.NODE_ENV}: uploads must go to S3`);
    return false;
  }
  if (env.STORAGE_DRIVER) return env.STORAGE_DRIVER === 'local';
  return (env.NODE_ENV ?? 'development') === 'development' && !env.AWS_ACCESS_KEY_ID && !env.S3_ENDPOINT;
}

@Global()
@Module({})
export class StorageModule {
  static forRoot(): DynamicModule {
    return usesLocalStorage()
      ? {
          module: StorageModule,
          controllers: [LocalStorageController],
          providers: [LocalObjectStorage, { provide: OBJECT_STORAGE, useExisting: LocalObjectStorage }],
          exports: [OBJECT_STORAGE],
        }
      : {
          module: StorageModule,
          providers: [S3ObjectStorage, { provide: OBJECT_STORAGE, useExisting: S3ObjectStorage }],
          exports: [OBJECT_STORAGE],
        };
  }
}
