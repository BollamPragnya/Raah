import { Global, Module } from '@nestjs/common';
import { FieldCipher, keyEncryptionProviderToken } from './field-cipher';

@Global()
@Module({
  providers: [keyEncryptionProviderToken, FieldCipher],
  exports: [FieldCipher, keyEncryptionProviderToken],
})
export class CryptoModule {}
