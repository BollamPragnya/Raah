// The only file other modules may import from identity.
export { IdentityModule } from './identity.module';
export { IdentityDirectory, type UserContact } from './application/identity-directory.service';
export { ProfileService, type TravellerView } from './application/profile.service';
export { normalizePhone } from './domain/phone';

export { IdentityAccounts, type CreateLoginInput } from './application/accounts.service';