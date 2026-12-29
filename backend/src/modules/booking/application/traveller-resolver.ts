import { AppError } from '../../../common/errors/app-error';
import { ProfileService } from '../../identity';

export interface TravellerInput {
  travellerId?: string;
  firstName?: string;
  lastName?: string;
  dob?: string;
  gender?: string;
  nationality?: string;
  passportNumber?: string;
  passportExpiry?: string;
}

export interface ResolvedTraveller {
  travellerId?: string;
  firstName: string;
  lastName: string;
  dob: string;
  gender?: string;
  nationality?: string;
  passportNumberEnc?: string;
  passportExpiry?: string;
}

/**
 * Saved travellers are looked up, inline ones validated and their passport encrypted. Shared by new bookings and modifications.
 * A passport is never required, international trips included: checkout does not ask for one at present (see the privacy policy),
 * and the team collects travel documents after booking when a supplier needs them.
 */
export async function resolveTravellerInputs(profile: ProfileService, userId: string, inputs: TravellerInput[]): Promise<ResolvedTraveller[]> {
  const savedIds = inputs.filter((t) => t.travellerId).map((t) => t.travellerId!);
  const saved = savedIds.length ? await profile.getForBooking(userId, savedIds) : [];
  const out: ResolvedTraveller[] = [];
  for (const t of inputs) {
    if (t.travellerId) {
      const s = saved.find((x) => x.id === t.travellerId);
      if (!s) throw new AppError('VALIDATION_FAILED', 'Saved traveller not found');
      out.push({
        travellerId: s.id,
        firstName: s.firstName,
        lastName: s.lastName,
        dob: s.dob.toISOString().slice(0, 10),
        gender: s.gender ?? undefined,
        nationality: s.nationality ?? undefined,
        passportNumberEnc: s.passportNumberEnc ?? undefined,
        passportExpiry: s.passportExpiry?.toISOString().slice(0, 10),
      });
    } else {
      if (!t.firstName || !t.lastName || !t.dob) throw new AppError('VALIDATION_FAILED', 'Each traveller needs a first name, last name and date of birth');
      out.push({
        firstName: t.firstName,
        lastName: t.lastName,
        dob: t.dob,
        gender: t.gender,
        nationality: t.nationality,
        passportNumberEnc: t.passportNumber ? await profile.encryptPassport(t.passportNumber) : undefined,
        passportExpiry: t.passportExpiry,
      });
    }
  }
  return out;
}
