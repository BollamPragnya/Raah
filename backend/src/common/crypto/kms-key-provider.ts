import { DecryptCommand, EncryptCommand, KMSClient } from '@aws-sdk/client-kms';
import { KeyEncryptionProvider } from './field-cipher';

/** Prefix of a data key wrapped by KMS. A key wrapped by the local provider has none, which is how the two are told apart. */
export const KMS_PREFIX = 'kms.';

/** Binds every wrapped key to this use, so a ciphertext copied from another KMS purpose will not decrypt here. */
const CONTEXT = { purpose: 'anytymfly-field-encryption' };

/** The slice of the KMS client used here, so tests can stand in for it. */
export interface KmsLike {
  send(command: EncryptCommand | DecryptCommand): Promise<{ CiphertextBlob?: Uint8Array; Plaintext?: Uint8Array }>;
}

/**
 * Wraps each per-value data key with an AWS KMS key (the key never leaves KMS). The data key itself is generated
 * locally by FieldCipher, so KMS only ever sees 32 bytes per encrypted value, not the data.
 *
 * `legacy` unwraps keys written before KMS was switched on (local provider), so turning KMS on does not make
 * existing passport numbers unreadable. New keys are always wrapped with KMS.
 */
export class KmsKeyEncryptionProvider implements KeyEncryptionProvider {
  constructor(
    private readonly keyId: string,
    private readonly client: KmsLike,
    private readonly legacy?: KeyEncryptionProvider,
  ) {}

  static create(region: string, keyId: string, legacy?: KeyEncryptionProvider): KmsKeyEncryptionProvider {
    return new KmsKeyEncryptionProvider(keyId, new KMSClient({ region }) as unknown as KmsLike, legacy);
  }

  async wrap(dataKey: Buffer): Promise<string> {
    const res = await this.client.send(new EncryptCommand({ KeyId: this.keyId, Plaintext: dataKey, EncryptionContext: CONTEXT }));
    if (!res.CiphertextBlob) throw new Error('KMS returned no ciphertext');
    return KMS_PREFIX + Buffer.from(res.CiphertextBlob).toString('base64url');
  }

  async unwrap(wrapped: string): Promise<Buffer> {
    if (!wrapped.startsWith(KMS_PREFIX)) {
      if (!this.legacy) throw new Error('This value was encrypted with a local key and no FIELD_ENCRYPTION_KEY is configured to read it');
      return this.legacy.unwrap(wrapped);
    }
    const res = await this.client.send(
      new DecryptCommand({ KeyId: this.keyId, CiphertextBlob: Buffer.from(wrapped.slice(KMS_PREFIX.length), 'base64url'), EncryptionContext: CONTEXT }),
    );
    if (!res.Plaintext) throw new Error('KMS returned no plaintext');
    return Buffer.from(res.Plaintext);
  }
}
