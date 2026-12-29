import { Injectable } from '@nestjs/common';
import { AuthUser } from '../../../common/auth/auth.types';
import { CaptureLeadInput, LeadService } from './lead.service';

/** What other modules (comms, customiser, search) use to feed the CRM. */
@Injectable()
export class CrmFacade {
  constructor(private readonly leads: LeadService) {}

  capture(input: CaptureLeadInput) {
    return this.leads.capture(input);
  }

  /** Post-booking work for the operations team (supplier confirmation ...): a task, never a sales lead. */
  createOpsTask(input: { kind: string; title: string; notes?: string; bookingId?: string; bookingRef?: string; userId?: string; phone?: string; dueAt?: Date }) {
    return this.leads.createTask(input);
  }

  /** Escalates late requests and routes queued ones (the scheduled job; the demo server calls it directly). */
  runSlaTimers() {
    return this.leads.runSlaTimers();
  }

  /** A lead the actor is allowed to see (policy enforced), for the AI copilot's context. */
  getLead(actor: AuthUser, leadId: string) {
    return this.leads.get(actor, leadId);
  }
}
