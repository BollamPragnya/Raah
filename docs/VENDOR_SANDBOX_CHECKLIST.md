# Vendor sandbox checklist (D4-8)

The SES, FCM and WhatsApp Cloud adapters (`backend/src/modules/notifications/infrastructure/providers.ts`) are written to
each vendor's documented API. Until each line below is ticked against a real sandbox account, treat the adapter as
unproven.

**Status: not run.** No sandbox credentials were available when this was written, so none of the live checks below have
been executed. What *has* been done: the adapters were reviewed against the vendors' documented behaviour, the defects
found were fixed, and the fixes are covered by unit tests with the vendor calls mocked
(`providers.spec.ts`). That proves the retry/stop decisions and request shapes, not that the vendor accepts them.

## How to run

```
cd backend
npx tsx scripts/vendor-sandbox-check.ts            # every configured vendor
npx tsx scripts/vendor-sandbox-check.ts ses        # one vendor
```

The script uses the real adapters and prints PASS / FAIL / SKIP per check. It never mails a real inbox (SES mailbox
simulator) and never delivers a push (FCM `validate_only`). Paste its output and the date into the **Result** column.

## Adapter defects fixed in this pass

| Vendor | Defect | Fix |
| --- | --- | --- |
| FCM | HTTP 429 (`QUOTA_EXCEEDED`) and 401 were treated as permanent, so the push was dropped instead of retried | Retried; only `UNREGISTERED`, `INVALID_ARGUMENT` and 4xx client errors stop |
| FCM | A failure to get an access token escaped as a raw error | Wrapped as a retryable `DeliveryError` |
| FCM | Any permanent push failure deleted the user's device token, including a wrong-sender (403) error | Only a token FCM reports as dead (`UNREGISTERED`, `INVALID_ARGUMENT`) is forgotten |
| FCM | No way to test without delivering | `FCM_VALIDATE_ONLY=true` sends with `validate_only` |
| WhatsApp | Graph API pinned to `v20.0`, which Meta retires about two years after release | `WHATSAPP_GRAPH_VERSION` (default `v23.0`) |
| WhatsApp | Template parameters with new lines, tabs, 4+ spaces or empty text are rejected by Meta (a customer name can contain any of these) | Parameters are cleaned before sending |
| WhatsApp | Load errors Meta returns on a 4xx (codes 130429, 131048, 131056, 80007 ...) were treated as permanent | Retried by error code |
| SES | `MailFromDomainNotVerified`, `NotFound` (missing configuration set) were retried until the queue gave up | Treated as permanent |

The WhatsApp retry-code list and the Graph version default come from Meta's published error-code table and release
schedule as I know them, and are the first things to confirm in the sandbox run.

## Checklist

Tick when the line passes in a real sandbox and record the date and who ran it.

### Amazon SES

Set up: a verified sender identity (`EMAIL_FROM`), the account in the SES sandbox or production, AWS credentials with
`ses:SendEmail`, optionally a configuration set (`SES_CONFIGURATION_SET`) with an SNS event destination.

| Done | Check | Result |
| --- | --- | --- |
| [ ] | Send to `success@simulator.amazonses.com` returns a message id | |
| [ ] | Send to `bounce@simulator.amazonses.com` is accepted | |
| [ ] | The bounce arrives at `POST /webhooks/ses` (SNS signature verified) and the log row becomes bounced | |
| [ ] | Send to `complaint@simulator.amazonses.com` is accepted and the complaint is recorded | |
| [ ] | An unverified sender fails as permanent (log row `FAILED`, no retry) | |
| [ ] | A burst above the sending rate is retried, not lost | |
| [ ] | An HTML email renders in Gmail and Outlook with the text part as the fallback | |

### Firebase Cloud Messaging

Set up: a service account with the Firebase Cloud Messaging API Admin role (`FCM_SERVICE_ACCOUNT_JSON`,
`FCM_PROJECT_ID`), and a device token from a build of the app (`FCM_TEST_TOKEN`).

| Done | Check | Result |
| --- | --- | --- |
| [ ] | Validate-only push to a real token is accepted | |
| [ ] | A real push (set `FCM_VALIDATE_ONLY=false`) shows on an Android and an iOS device | |
| [ ] | A malformed token is permanent and the token row is deleted | |
| [ ] | An uninstalled app's token returns `UNREGISTERED` and the token row is deleted | |
| [ ] | The `logId` in `data` reaches the app, so a tap can open the right screen | |

### WhatsApp Cloud API

Set up: a phone number id and a long-lived system-user token (`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_TOKEN`), your
own number added as a test recipient (`WHATSAPP_TEST_TO`), and an approved template (`WHATSAPP_TEST_TEMPLATE`, for
example Meta's `hello_world`).

| Done | Check | Result |
| --- | --- | --- |
| [ ] | The approved template reaches the test recipient | |
| [ ] | A template with parameters renders correctly, including a name with a new line in it | |
| [ ] | An unknown template name fails as permanent | |
| [ ] | A number that is not on WhatsApp fails as permanent (code 131026) | |
| [ ] | The status webhook (sent, delivered, read) updates the log row | |
| [ ] | `WHATSAPP_GRAPH_VERSION` is a version Meta still supports | |
