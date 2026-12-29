import { Global, Module } from '@nestjs/common';
import { ClamAvScanner, VIRUS_SCANNER } from './virus-scanner';

/** The virus scanner, shared by every module that accepts files (media, visa, partner KYC). */
@Global()
@Module({
  providers: [ClamAvScanner, { provide: VIRUS_SCANNER, useExisting: ClamAvScanner }],
  exports: [VIRUS_SCANNER],
})
export class FilesModule {}
