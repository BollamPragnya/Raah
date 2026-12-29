import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

/**
 * "No secrets in code or env files; all from Secrets Manager at task start."
 * When AWS_SECRETS_ID is set, the JSON secret is merged into process.env before
 * the Nest application is created. Existing env vars are not overridden so a
 * developer can still pin a value locally.
 */
export async function loadSecrets(): Promise<void> {
  const id = process.env.AWS_SECRETS_ID;
  if (!id) return;
  const client = new SecretsManagerClient({ region: process.env.AWS_REGION ?? 'ap-south-1' });
  const res = await client.send(new GetSecretValueCommand({ SecretId: id }));
  if (!res.SecretString) throw new Error(`Secret ${id} has no SecretString`);
  const values = JSON.parse(res.SecretString) as Record<string, string>;
  for (const [key, value] of Object.entries(values)) {
    if (process.env[key] === undefined) process.env[key] = String(value);
  }
}
