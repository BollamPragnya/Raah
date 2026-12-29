// The only file other modules may import from wallet.
export { WalletModule } from './wallet.module';
export { LedgerService } from './application/ledger.service';
export { WalletService } from './application/wallet.service';

export { type PostArgs } from './application/ledger.service';
export { SYSTEM as LEDGER_ACCOUNTS, userAccount, entries as walletEntries, type LedgerLine } from './domain/ledger';
