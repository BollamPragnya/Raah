import { NotificationChannel } from '../../../common/queue/jobs';

export interface DefaultTemplate {
  key: string;
  channel: NotificationChannel;
  subject?: string;
  body: string;
  /**
   * India DLT: every SMS template must be registered with the operator and
   * carry its approved id. These are PLACEHOLDERS: replace them in the admin
   * (new version) with your registered ids before enabling a real SMS vendor.
   */
  dltTemplateId?: string;
}

const dlt = (k: string) => `DLT_PLACEHOLDER_${k.replace(/\./g, '_').toUpperCase()}`;

/** Installed (version 1) when the template table has no entry for a key/channel. */
export const DEFAULT_TEMPLATES: DefaultTemplate[] = [
  { key: 'auth.otp', channel: 'SMS', body: '{{code}} is your AnytymFly verification code. It is valid for {{minutes}} minutes. Do not share it with anyone.', dltTemplateId: dlt('auth.otp') },
  // Must match the approved Meta AUTHENTICATION template named auth_otp (language en) with a copy-code button.
  { key: 'auth.otp', channel: 'WHATSAPP', body: '{{code}} is your Raah verification code. It is valid for {{minutes}} minutes. Do not share it with anyone.' },

  { key: 'user.registered', channel: 'EMAIL', subject: 'Welcome to Raah', body: 'Hi {{user.name}},\n\nWelcome aboard! Your account is ready. Explore trips, plan with our consultants and book in minutes.\n\nTeam Raah' },

  { key: 'booking.confirmed', channel: 'EMAIL', subject: 'Booking {{ref}} confirmed', body: 'Hi {{user.name}},\n\nYour booking {{ref}} is confirmed. Total: {{totalPaise | inr}}.\n\nFind your itinerary under My Trips.\n\nTeam Raah' },
  { key: 'booking.confirmed', channel: 'SMS', body: 'Your AnytymFly booking {{ref}} is confirmed. Total {{totalPaise | inr}}. See My Trips for details.', dltTemplateId: dlt('booking.confirmed') },
  { key: 'booking.confirmed', channel: 'WHATSAPP', body: 'Your booking {{ref}} is confirmed. Total {{totalPaise | inr}}.' },
  { key: 'booking.confirmed', channel: 'PUSH', subject: 'Booking confirmed', body: '{{ref}} is confirmed. Tap to view your trip.' },

  { key: 'booking.fulfilled', channel: 'EMAIL', subject: 'Your documents for {{ref}} are ready', body: 'Hi {{user.name}},\n\nYour vouchers and tickets for booking {{ref}} are ready in My Trips.\n\nTeam Raah' },
  { key: 'booking.fulfilled', channel: 'WHATSAPP', body: 'Your travel documents for booking {{ref}} are ready in My Trips.' },
  { key: 'booking.fulfilled', channel: 'PUSH', subject: 'Documents ready', body: 'Your documents for {{ref}} are ready.' },

  { key: 'booking.cancelled', channel: 'EMAIL', subject: 'Booking {{ref}} cancelled', body: 'Hi {{user.name}},\n\nBooking {{ref}} has been cancelled. Refund: {{refundPaise | inr}}, to your original payment method within 10 working days.\n\nTeam Raah' },
  { key: 'booking.cancelled', channel: 'SMS', body: 'AnytymFly: booking {{ref}} is cancelled. Refund {{refundPaise | inr}} will reach you within 10 working days.', dltTemplateId: dlt('booking.cancelled') },
  { key: 'booking.cancelled', channel: 'WHATSAPP', body: 'Booking {{ref}} is cancelled. Refund: {{refundPaise | inr}} within 10 working days.' },
  { key: 'booking.cancelled', channel: 'PUSH', subject: 'Booking cancelled', body: '{{ref}} cancelled. Refund {{refundPaise | inr}} on its way.' },

  { key: 'booking.expired', channel: 'EMAIL', subject: 'Your booking {{ref}} expired', body: 'Hi {{user.name}},\n\nBooking {{ref}} was not paid in time and has been released. You can start again anytime.\n\nTeam Raah' },
  { key: 'booking.expired', channel: 'PUSH', subject: 'Booking expired', body: '{{ref}} was not paid in time. Tap to rebook.' },

  { key: 'booking.modified', channel: 'EMAIL', subject: 'Booking {{ref}} updated', body: 'Hi {{user.name}},\n\nYour booking {{ref}} has been updated. Price difference: {{deltaPaise | inr}}.\n\nTeam Raah' },
  { key: 'booking.modified', channel: 'PUSH', subject: 'Booking updated', body: '{{ref}} has been updated.' },

  { key: 'refund.processed', channel: 'EMAIL', subject: 'Refund of {{amountPaise | inr}} processed', body: 'Hi {{user.name}},\n\nWe have refunded {{amountPaise | inr}} to your original payment method. It may take 5-7 working days to appear.\n\nTeam Raah' },
  { key: 'refund.processed', channel: 'SMS', body: 'AnytymFly: refund of {{amountPaise | inr}} processed. It reflects in 5-7 working days.', dltTemplateId: dlt('refund.processed') },
  { key: 'refund.processed', channel: 'PUSH', subject: 'Refund processed', body: '{{amountPaise | inr}} refunded.' },

  { key: 'payment.balance_due', channel: 'EMAIL', subject: 'Balance of {{balanceRupees}} INR due on {{dueDate | date}}', body: 'Hi {{user.name}},\n\nThe balance for booking {{ref}} (INR {{balanceRupees}}) is due on {{dueDate | date}} - {{daysLeft}} day(s) to go. Pay from My Trips to keep your booking.\n\nTeam Raah' },
  { key: 'payment.balance_due', channel: 'SMS', body: 'AnytymFly: INR {{balanceRupees}} for booking {{ref}} is due on {{dueDate | date}}. Pay in My Trips.', dltTemplateId: dlt('payment.balance_due') },
  { key: 'payment.balance_due', channel: 'WHATSAPP', body: 'Balance of INR {{balanceRupees}} for booking {{ref}} is due on {{dueDate | date}}.' },
  { key: 'payment.balance_due', channel: 'PUSH', subject: 'Balance payment due', body: 'INR {{balanceRupees}} due on {{dueDate | date}} for {{ref}}.' },


  { key: 'flight.status_changed', channel: 'SMS', body: 'AnytymFly: flight {{flightKey}} is now {{status}}. {{detail}}', dltTemplateId: dlt('flight.status_changed') },
  { key: 'flight.status_changed', channel: 'PUSH', subject: 'Flight update', body: '{{flightKey}}: {{status}}. {{detail}}' },

  { key: 'review.invite', channel: 'EMAIL', subject: 'How was your trip?', body: 'Hi {{user.name}},\n\nWelcome back! We would love to hear how booking {{ref}} went. Your review helps other travellers.\n\nTeam Raah' },
  { key: 'review.invite', channel: 'PUSH', subject: 'How was your trip?', body: 'Tell us about {{ref}}.' },
  { key: 'ticket.replied', channel: 'EMAIL', subject: 'Update on your request {{number}}', body: 'Hi {{user.name}},\n\nOur team replied to your request {{number}}. Open Help in the app to read it and respond.\n\nTeam Raah' },
  { key: 'ticket.replied', channel: 'PUSH', subject: 'We replied', body: 'New reply on {{number}}.' },
  { key: 'ticket.opened', channel: 'EMAIL', subject: 'We got your request {{number}}', body: 'Hi {{user.name}},\n\nWe have received your request {{number}} and will respond within {{slaHours}} hour(s).\n\nTeam Raah' },
  { key: 'wallet.credited', channel: 'EMAIL', subject: '{{amountPaise | inr}} added to your wallet', body: 'Hi {{user.name}},\n\n{{amountPaise | inr}} has been added to your Raah wallet ({{reason}}). Use it on your next booking.\n\nTeam Raah' },
  { key: 'wallet.credited', channel: 'PUSH', subject: 'Wallet credited', body: '{{amountPaise | inr}} added ({{reason}}).' },

  { key: 'cart.abandoned', channel: 'EMAIL', subject: 'Still thinking it over?', body: 'Hi {{user.name}},\n\nYour trip is waiting in your cart. Prices and seats can change, so book soon.\n\nTeam Raah' },
  { key: 'cart.abandoned', channel: 'PUSH', subject: 'Your trip is waiting', body: 'Complete your booking before seats run out.' },

  { key: 'lead.assigned', channel: 'EMAIL', subject: 'New request {{reference}}: {{leadName}}', body: 'A new {{source}} request {{reference}} ({{leadName}}, about {{destination}}) is assigned to you. Please respond within {{minutes}} minutes.' },
  { key: 'lead.assigned', channel: 'PUSH', subject: 'New request {{reference}}', body: '{{leadName}} - {{destination}}. Respond within {{minutes}} min.' },
  { key: 'lead.sla_breached', channel: 'EMAIL', subject: 'Request {{reference}} needs attention', body: 'Request {{reference}} ({{leadName}}) has had no response for {{minutes}} minutes, or is waiting in a team queue. Please follow up or reassign.' },
  { key: 'lead.sla_breached', channel: 'PUSH', subject: 'Request {{reference}} needs attention', body: '{{leadName}}: no response for {{minutes}} min, or waiting in a queue.' },
  { key: 'lead.follow_up_due', channel: 'EMAIL', subject: 'Call back {{leadName}} ({{reference}})', body: '{{why}}. Please call {{leadName}} about request {{reference}} now.' },
  { key: 'lead.follow_up_due', channel: 'PUSH', subject: 'Follow-up due: {{reference}}', body: '{{why}}. Call {{leadName}} now.' },
  // Booking delivery (BookingNotifier): email carries the PDFs, WhatsApp the first one by link (template with a DOCUMENT header).
  { key: 'booking.advance_paid', channel: 'EMAIL', subject: 'Booking {{ref}} confirmed: advance received', body: 'Hi {{name}},\n\nWe have received your advance of INR {{amountRupees}} and your booking {{ref}} for {{title}} is confirmed. Your booking confirmation and payment receipt are attached.\n\nBalance due: INR {{balanceRupees}}. We will send you a secure payment link before it is due. Your itinerary and vouchers follow once the trip is fully paid.\n\nEverything is also in My Bookings.\n\nTeam Raah' },
  { key: 'booking.advance_paid', channel: 'WHATSAPP', body: 'Hi {{name}}, your Raah booking {{ref}} ({{title}}) is confirmed. Advance received: INR {{amountRupees}}. Balance due: INR {{balanceRupees}}. Your confirmation is attached.' },
  { key: 'booking.fully_paid', channel: 'EMAIL', subject: 'Booking {{ref}} fully paid', body: 'Hi {{name}},\n\nWe have received INR {{amountRupees}} and booking {{ref}} for {{title}} is now fully paid. Your receipt and tax invoice are attached.\n\nYour final itinerary and vouchers will reach you before your trip on {{travelFrom}}.\n\nTeam Raah' },
  { key: 'booking.fully_paid', channel: 'WHATSAPP', body: 'Hi {{name}}, booking {{ref}} ({{title}}) is fully paid: thank you. Payment received: INR {{amountRupees}}. Your receipt is attached.' },
  { key: 'booking.documents', channel: 'EMAIL', subject: 'Your travel documents for booking {{ref}}', body: 'Hi {{name}},\n\nYour travel documents for {{title}} ({{ref}}) are attached: your itinerary and vouchers ({{count}} documents). Please carry them, with a government photo ID, on your trip starting {{travelFrom}}.\n\nThey are also in My Bookings at any time.\n\nHave a wonderful trip!\nTeam Raah' },
  { key: 'booking.documents', channel: 'WHATSAPP', body: 'Hi {{name}}, your travel documents for Raah booking {{ref}} ({{title}}) are ready: itinerary attached; all vouchers are in your email and in My Bookings. Trip starts {{travelFrom}}.' },
  { key: 'booking.cancellation_note', channel: 'EMAIL', subject: 'Booking {{ref}} cancelled', body: 'Hi {{name}},\n\nYour booking {{ref}} for {{title}} has been cancelled. Your cancellation note is attached. Refund: INR {{refundRupees}}, to your original payment method within 10 working days.\n\nTeam Raah' },
  { key: 'booking.cancellation_note', channel: 'WHATSAPP', body: 'Hi {{name}}, Raah booking {{ref}} ({{title}}) is cancelled. Refund of INR {{refundRupees}} will reach your original payment method within 10 working days. Cancellation note attached.' },
  { key: 'booking.trip_reminder', channel: 'EMAIL', subject: 'Your trip starts {{travelFrom}}', body: 'Hi {{name}},\n\nYour trip {{title}} (booking {{ref}}) starts on {{travelFrom}}. Please carry a government photo ID (and passport and visa for international trips) and your vouchers from My Bookings.\n\nNeed help on the way? Call us any time on {{emergency}}.\n\nHave a wonderful trip!\nTeam Raah' },
  { key: 'booking.trip_reminder', channel: 'WHATSAPP', body: 'Hi {{name}}, your trip {{title}} (Raah booking {{ref}}) starts on {{travelFrom}}. Carry your photo ID and vouchers. Need help on the way? Call {{emergency}}.' },
  { key: 'payment.link', channel: 'EMAIL', subject: 'Pay the {{kind}} for booking {{ref}}', body: 'Hi {{name}},\n\nThank you for booking {{title}} with us. Please pay the {{kind}} of INR {{amountRupees}} for booking {{ref}} using this secure payment link:\n\n{{link}}\n\nThe link is valid until {{expires | date}}. You will receive a receipt as soon as the payment is made, and your booking is always in My Bookings.\n\nTeam Raah' },
  { key: 'payment.link', channel: 'WHATSAPP', body: 'Hi {{name}}, please pay the {{kind}} of INR {{amountRupees}} for your Raah booking {{ref}} ({{title}}): {{link}} (valid until {{expires | date}}).' },
  { key: 'lead.received', channel: 'SMS', body: 'AnytymFly: we have your request {{reference}}. A travel consultant will call you within {{minutes}} minutes of our working hours.', dltTemplateId: dlt('lead.received') },
  { key: 'lead.received', channel: 'EMAIL', subject: 'We have your request {{reference}}', body: 'Hi {{name}},\n\nThank you for asking about {{about}}. Your request reference is {{reference}}.\n\nA travel consultant will call you within {{minutes}} minutes (during our working hours). You can see and cancel your requests under My account > My requests.\n\nTeam Raah' },
  { key: 'ops.task_created', channel: 'EMAIL', subject: 'New operations task: {{title}}', body: 'A new operations task needs doing: {{title}} (booking {{bookingRef}}). See Admin > Operations tasks.' },
  { key: 'ops.task_created', channel: 'PUSH', subject: 'New operations task', body: '{{title}}' },
  { key: 'quote.published', channel: 'EMAIL', subject: 'Your Raah trip quote', body: 'Hi {{name}},\n\nYour travel consultant has prepared a quote: {{totalPaise | inr}}.\n\nReview and book: {{link}}\n\nValid until {{validUntil | date}}.\n\nTeam Raah' },
  { key: 'quote.published', channel: 'WHATSAPP', body: 'Hi {{name}}, your trip quote is ready: {{totalPaise | inr}}. Review and book: {{link}} (valid until {{validUntil | date}})' },

  { key: 'partner.confirmation_request', channel: 'EMAIL', subject: 'Booking {{bookingRef}}: please confirm', body: 'Hello {{partnerName}},\n\nA guest ({{leadGuest}}, {{guests}} guest(s)) has booked {{item}} from {{startDate}}.\n\nPlease confirm, decline or block dates: {{link}}\n\nWe will follow up if we do not hear back within 2 hours.' },
  { key: 'partner.confirmation_request', channel: 'WHATSAPP', body: 'Hello {{partnerName}}, booking {{bookingRef}}: {{item}} from {{startDate}} for {{guests}} guest(s). Confirm or decline: {{link}}' },
  { key: 'partner.alert', channel: 'EMAIL', subject: 'Partner alert: {{headline}}', body: '{{headline}} (booking {{ref}}). Open Ops > Bookings to follow up.' },
  { key: 'partner.alert', channel: 'PUSH', subject: 'Partner alert', body: '{{headline}} ({{ref}})' },

  { key: 'tenant.application_received', channel: 'EMAIL', subject: 'We received your application {{reference}}', body: 'Hello {{name}},\n\nThank you for applying to join Raah as a {{type}}. Your reference is {{reference}}. Our team will review it and get back to you.' },
  { key: 'tenant.application_changes', channel: 'EMAIL', subject: 'Changes needed for application {{reference}}', body: 'Hello {{name}},\n\nWe need a few changes before we can continue:\n\n{{note}}\n\nPlease update your application with reference {{reference}}.' },
  { key: 'tenant.application_rejected', channel: 'EMAIL', subject: 'Your Raah application {{reference}}', body: 'Hello {{name}},\n\nWe are unable to approve your application at this time.\n\nReason: {{note}}' },
  { key: 'tenant.application_approved', channel: 'EMAIL', subject: 'Your Raah application is approved', body: 'Hello {{name}},\n\nYour application {{reference}} is approved. We are setting up your business account and will send your sign-in invitation shortly.' },
  { key: 'tenant.invite', channel: 'EMAIL', subject: 'Set up your {{businessName}} account on Raah', body: 'Hello {{name}},\n\nYour business account for {{businessName}} is ready. Set your password and accept the agreement here (valid for {{days}} days):\n\n{{link}}\n\n{{agreementNote}}' },
  { key: 'partner.approved', channel: 'EMAIL', subject: 'Your Raah partner account is approved', body: 'Hello {{name}},\n\nYour partner account is approved. Sign in to the partner portal to add listings, set rates and manage your calendar.' },
  { key: 'partner.rejected', channel: 'EMAIL', subject: 'Your Raah partner application', body: 'Hello {{name}},\n\nWe could not approve your application yet.\n\nReason: {{note}}' },
  { key: 'partner.listing_decision', channel: 'EMAIL', subject: 'Your listing was {{outcome}}', body: 'Hello {{name}},\n\nYour listing was {{outcome}}. {{note}}' },
  { key: 'partner.rate_decision', channel: 'EMAIL', subject: 'Your rates were {{outcome}}', body: 'Hello {{name}},\n\nYour rates for {{range}} were {{outcome}}. {{note}}' },
  { key: 'partner.photos_decision', channel: 'EMAIL', subject: 'Your photos were {{outcome}}', body: 'Hello {{name}},\n\nYour photos of {{product}} were {{outcome}}. {{note}}' },
  { key: 'partner.settlement_paid', channel: 'EMAIL', subject: 'Settlement {{number}} paid', body: 'Hello {{name}},\n\nSettlement {{number}} of {{totalPaise | inr}} has been paid to your bank account. The statement is in your partner portal under Payouts.' },
  { key: 'loyalty.tier_up', channel: 'EMAIL', subject: 'You are now a {{tier}} member', body: 'Congratulations {{user.name}}! You have reached {{tier}} in Fly Points. You now earn more Fly Points on every trip and unlock member-only offers.' },
  { key: 'loyalty.tier_up', channel: 'PUSH', subject: 'Welcome to {{tier}}', body: 'You reached {{tier}}. More Fly Points on every trip and member-only offers await.' },
  { key: 'club.activated', channel: 'EMAIL', subject: 'Welcome to the Raah Club: {{number}}', body: 'Hi {{user.name}},\n\nYour {{plan}} membership has started. Your member number is {{number}} and your VIP benefits run until {{vipUntil}}.\n\nYour membership certificate, GST invoice and terms are in My Trips. If you change your mind, you can cancel within 7 days for a full refund, as long as you have not used any member benefit.' },
  { key: 'club.activated', channel: 'PUSH', subject: 'Membership started', body: '{{plan}} is active. Member number {{number}}.' },
  { key: 'club.place_given', channel: 'EMAIL', subject: 'You are a member through {{company}}', body: 'Hi {{user.name}},\n\n{{company}} has added you to its {{plan}} membership. Your member number is {{number}}.\n\nSign in to Raah with this mobile number to see your benefits under My membership. They apply to the trips you book from this account.' },
  { key: 'club.place_given', channel: 'PUSH', subject: 'Club membership', body: '{{company}} added you to {{plan}}: {{number}}.' },
  { key: 'club.yearly_fee_due', channel: 'EMAIL', subject: 'Your {{plan}} yearly fee is due on {{due}}', body: 'Hi {{user.name}},\n\nThe yearly fee of {{amountRupees}} INR for membership {{number}} is due on {{due}}. We have sent you a secure payment link to pay it. Your VIP benefits pause if it is not paid by then.' },
  { key: 'club.yearly_fee_due', channel: 'PUSH', subject: 'Yearly fee due', body: 'Your {{plan}} yearly fee of {{amountRupees}} INR is due on {{due}}.' },
  { key: 'loyalty.points_expiring', channel: 'EMAIL', subject: 'Your Fly Points expire on {{on}}', body: 'Hi {{user.name}},\n\n{{points}} of your Fly Points expire on {{on}}. Use them on your next booking: they are worth {{value}} and can pay up to {{sharePercent}}% of it at payment.\n\nSee them any time in your account under Fly Points.' },
  { key: 'loyalty.points_expiring', channel: 'PUSH', subject: 'Fly Points expiring', body: '{{points}} Fly Points expire on {{on}}. Use them on your next booking.' },
  { key: 'group.pay_link', channel: 'EMAIL', subject: '{{organiser}} invited you to pay your share of a trip', body: 'Hi {{memberName}},\n\n{{organiser}} is booking a trip ({{ref}}) and your share is {{amountPaise | inr}}.\n\nPay here before {{expiresAt | date}}: {{link}}\n\nIf nobody completes payment in time the seats are released and anything paid is refunded.' },
  { key: 'group.pay_link', channel: 'WHATSAPP', body: 'Hi {{memberName}}, {{organiser}} invited you to pay your share ({{amountPaise | inr}}) of trip {{ref}}. Pay here: {{link}}' },
  { key: 'booking.transferred_in', channel: 'EMAIL', subject: 'A trip was transferred to you', body: 'Booking {{ref}} has been transferred to your Raah account. You will find it under My Trips.' },
  { key: 'booking.transferred_in', channel: 'PUSH', subject: 'Trip transferred to you', body: 'Booking {{ref}} is now in My Trips.' },
  { key: 'booking.transferred_out', channel: 'EMAIL', subject: 'Your trip was transferred', body: 'Booking {{ref}} was transferred to another traveller. It is no longer in your account.' },
  { key: 'reviews.media_decision', channel: 'EMAIL', subject: 'Your review {{kind}} {{outcome}}', body: 'Thank you for sharing your trip. Your {{kind}} {{outcome}}. {{note}}' },
  { key: 'report.ready', channel: 'EMAIL', subject: 'Your {{report}} report is ready', body: 'Your {{report}} report is ready. Download it within 24 hours: {{link}}' },
  { key: 'finance.reconciliation_mismatch', channel: 'EMAIL', subject: 'Reconciliation mismatch: {{gateway}} {{day}}', body: 'The {{gateway}} settlement report for {{day}} has {{count}} line(s) that do not match our ledger. Review in Admin > Payments > Settlements.' },
];
