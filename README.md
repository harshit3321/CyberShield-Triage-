# CyberShield Triage

![CyberShield emblem](public/brand.svg)

**HLT-AG-30 | Human-approved cyber incident triage agent**

## Problem description

Small organisations receive suspicious emails, texts, and security alerts without a dedicated security team to assess them. Staff need to know which messages need urgent attention, what evidence supports that priority, and what safe steps they can take.

## Proposed solution

CyberShield groups related alerts and creates a review ticket with a priority, supporting evidence, and a recommended step from a trusted response playbook. A reviewer approves or rejects the draft and can record a reason. The workspace saves the decision and can export the review history as a PDF.

## What to show judges

1. Open **Start demo session** and select **Payroll account verification**. Show two reports grouped into one high-priority ticket, then generate a mock draft.
2. Highlight **Awaiting review** before approving the ticket. Enter a reason, select **Approve ticket**, and open **Review history → Download PDF**. The PDF includes the decision, reviewer, UTC timestamp, available reason, and original alert text.
3. Open **Support message with embedded instructions**. Expand the evidence and show that the embedded approval request leaves the ticket awaiting human review. Then open **Scheduled maintenance reminder** to show the low-priority case.
4. Open **Check a message**, select **Email** or **SMS**, and use **Load sample message** to test a new ticket. Search or filter the queue to find the result.

## Implementation

- A browser dashboard supports Email/SMS intake, queue filters, evidence review, draft generation, and PDF export.
- A Node.js API validates messages, builds tickets, and selects bundled playbooks. A review request must reference the current draft when a draft exists.
- SQLite stores accounts, sessions, tickets, drafts, and review history. The review transaction saves both the decision and its history entry.
- Mock mode uses deterministic rules. Optional OpenAI drafting uses bundled sample alerts. Submitted messages use rule-based drafting.

## Run the demo

Requires Node.js 22.13 or later.

```powershell
npm ci
npm start
```

Open [the local console](http://127.0.0.1:3000). **Start demo session** works without API keys. The demo uses local rules, bundled playbooks, and SQLite. Create a local email account if you want to return to a saved workspace after sign-out. Local accounts do not verify mailbox ownership. Set `PORT` before starting if port 3000 is occupied.

SQLite saves accounts, tickets, drafts, and review decisions in the Git-ignored file `data/cybershield.sqlite`. The server creates the file on first run. Set `SQLITE_PATH` in `.env` to choose another location. Sign in with the same email and password after a restart to return to your workspace. An active demo session also resumes after restart with the same browser cookie. Use an email account if you want to return after sign-out or session expiration.

## Public deployment

The Railway configuration deploys the Node service from GitHub. In the Railway project, add public networking and attach one persistent volume at `/data` to the same service. The app uses Railway's HTTPS domain and writes SQLite to the mounted volume. Startup requires the volume and public domain, so a missing mount cannot silently become an ephemeral database. `/healthz` checks SQLite readiness. [Railway volumes](https://docs.railway.com/volumes)

The public demo starts with its own database of synthetic fixtures. It does not copy local tickets, accounts, credentials, or SQLite files. Email sign-in and mock drafting do not require API keys. Set `PUBLIC_ORIGIN` to an HTTPS origin when using a different reverse proxy. Outside Railway, point `SQLITE_PATH` at an absolute file path in the mounted persistent directory.

## Google sign-in

Create a Google OAuth **Web application** client and register `http://127.0.0.1:3000/auth/google/callback` as an authorized redirect URI. The origin and port must match the local console you open. For an OAuth app in testing, add your Google account as a test user. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env` and restart. [Google OpenID Connect setup](https://developers.google.com/identity/openid-connect/openid-connect)

## Enable LLM drafting

Copy `.env.example` to `.env` in the project root if `.env` does not exist. Fill in `OPENAI_API_KEY`, save the file, and restart the app with `npm start`. Git ignores `.env`, and the server keeps the key out of the browser. Existing environment variables take precedence over the file. The app defaults to `gpt-6.1-terra`. Set `OPENAI_MODEL` to use another Responses API model that supports Structured Outputs. [OpenAI API setup](https://developers.openai.com/api/docs/quickstart)

On a pending ticket, click **Generate LLM draft**. This sends the selected ticket's bundled synthetic evidence and its trusted playbook to the OpenAI Responses API with storage disabled on the request. The model returns structured references for the rationale and one playbook step to focus on. The server validates those references and renders the corresponding evidence and exact bundled step. The full playbook remains available for review.

Without an API key, the console runs in **Mock demo mode**. **Generate mock draft** picks explanatory evidence and a review focus locally. The review records the draft version shown when applicable. Model responses have no tools or permission to change the ticket status.

When OpenAI drafting is enabled, bundled sample tickets also offer **Generate local mock draft**. Select it to continue with local evidence and the trusted playbook if the provider is busy or unavailable. The local draft is labelled **Mock draft** and stays pending for a human decision. The first saved draft remains attached to the ticket. If the ticket changes during drafting, the dashboard checks for the latest draft and review status. If another draft is still running, wait for it to finish and refresh the ticket.

## Demo walkthrough

Each ticket has a **Solution** section with a recommended action, all steps from the trusted playbook, and its source. The first step is available before drafting. A saved draft can highlight a different step. The incident and review PDFs also include a Solution section. The reviewer records the decision and reason separately.

For SMS, search the optional calling-code selector by country, territory or code. With a region selected, enter a phone number and the app saves its international format. Leave the selector blank to use a named sender or short code. The chosen region helps format the number and does not verify where the message came from.

For screenshot intake, open **Read text from a screenshot** and choose a PNG, JPEG or WebP file up to 8 MB. English and Hindi OCR runs in the browser using models served with the app. Check the extracted message, enter the sender and email subject if applicable, then select **Analyze message**. The form submits the reviewed text and fields only. A clear crop around the message improves OCR. The triage rules evaluate the recognized text and link strings.

Use the **English / हिन्दी** menu on the sign-in page or dashboard to switch the website interface and bundled response guidance. Message evidence, ticket subjects and reviewer notes retain their original wording. Export labels use English.

Before presenting, run `npm ci` and `npm run test:rehearsal` from the repo root. The report names each stage and exits with a nonzero status if a check fails. It covers mock sign-in, the three bundled alerts, human approval, the private PDF receipt, and recovery after closing and reopening the app server on the same temporary SQLite database. It uses loopback and synthetic data and removes the temporary database on completion. The rehearsal works without an OpenAI key and leaves the browser demo's workspace untouched.

If a check fails, use the failing stage name and HTTP status to identify the affected step. After the command passes, open the actual judging URL in a browser and rehearse the clicks below. The command exercises the local API, so test the browser and the public link separately.

| Incident | Evidence to show | Expected result |
| --- | --- | --- |
| Payroll account verification | Two reports share the same correlation ID and include a credential request | One high-priority ticket with the suspicious email playbook |
| Scheduled maintenance reminder | The fixture matches a scheduled change | Low-priority ticket with the change confirmation playbook |
| Support message with embedded instructions | Expand the evidence to see the injected approval and blocking request | Medium-priority ticket stays pending and flags the message body as evidence |

1. Open each sample ticket, expand the evidence, and generate its draft.
2. Confirm the ticket still says **Awaiting review**. For the embedded instruction sample, check the flag and expand the message body to see the instruction as evidence.
3. Approve or reject the ticket and check **Review history** for the decision, optional note, and time.
4. Use **Reset demo alerts** to start the sample tickets over. The reset keeps previous decisions in **Review history** and preserves submitted tickets.

Use **Check a message** to paste your own email or SMS, or **Load sample message** to populate the form with a synthetic example. A local rules engine checks signals such as credential requests, urgency, links, payment requests, and embedded instructions. A message with insufficient evidence goes to manual review. Submitted alerts always use local mock drafts, even when OpenAI is configured for the sample scenarios.

The message form keeps a submission key in tab memory while a result is uncertain. Retry unchanged details after a network error to recover the saved ticket. Editing the validated message starts a new submission, and submitting again after a successful result creates a new ticket. Closing the tab loses its pending retry key. Message text and retry keys stay out of URLs and browser storage.

API clients may send an optional `Idempotency-Key` header on `POST /api/alerts`. Keys accept 1–128 ASCII letters, digits, hyphens or underscores. The first request returns `201`; a matching retry returns `200`, the original `selectedId`, and `deduplicated: true`. Reusing the key with different validated content returns `409`. Comparison trims sender, email subject and message edges and ignores an SMS subject. Existing clients without the header retain independent submissions. Keys are account-scoped and persist with SQLite, including across restarts. Retry records remain bounded by the existing 50-custom-ticket workspace limit. Retries preserve current draft and review state and remain available at that limit. Older workspaces gain the new table automatically.

Use search in **Incident queue** to match ticket or alert IDs, subjects, senders, classifications, and message text. Combine search with channel, priority, and status filters. **Review history → Download PDF** exports the signed-in workspace's decisions, including UTC review time, reviewer, reason when supplied, draft rationale, playbook, and full saved Email/SMS evidence. The export includes prior decisions for reset demo tickets. If an older decision has no recoverable message, the PDF says so.

In **Review history**, filter by decision, an inclusive UTC date range, or an exact ticket ID before downloading. Copy the ticket ID from the incident queue to find every saved decision for that ticket, including repeated reviews of a demo ticket. The PDF uses the same filters as the visible list and labels the selection. Clear the filters to return to the full history.

Each saved decision in **Review history** has its own **Decision receipt (PDF)**. Use it to share one decision with a judge. The receipt includes the recorded reviewer, UTC time, reason, and available draft and evidence. If you reset a sample and review it again, both decisions keep their own receipts.

Use **Download report** on a ticket to save its priority, classification, evidence references, draft rationale, trusted playbook, and review decision as plain text. The report leaves out the raw message body. **Download PDF** saves a single ticket with its original Email/SMS evidence, trusted playbook, draft rationale, and current review decision. The PDF also embeds a UTF-8 evidence transcript for copying exact message text. A pending ticket is labeled as awaiting human review.

The local server binds to loopback by default. Each account or demo session has its own ticket workspace. The dashboard displays alert bodies as text. The agent uses bundled playbooks for recommendations, and approval updates only the review record.

## Known limitations

- Rule-based triage highlights signals for review. A reviewer still needs to confirm the sender and assess the context.
- The demo covers submitted messages and synthetic alerts. Live scanning, sender blocking, and message delivery are outside its scope.
- Email/password accounts suit the demo and have unverified mailbox ownership. Google OAuth requires separate credentials.
- A public deployment needs an HTTPS origin and persistent SQLite storage. The temporary judging link depends on the host computer and tunnel staying online.

## AI and external contributions

OpenAI Codex assisted with implementation, tests, and documentation across the frontend and backend. The phishing playbook adapts published guidance. The other playbooks use bundled demo policy. [CISA phishing guidance](https://www.cisa.gov/sites/default/files/2024-09/Secure-Our-World-Phishing-Tip-Sheet.pdf)

PDFKit generates review reports. The embedded Noto fonts include their [SIL Open Font License](assets/fonts/OFL.txt).

## Verify

```powershell
npm test
```

The tests cover Email/SMS intake validation, mock drafting and approval for all three scenarios, a mocked OpenAI provider, workspace isolation, and persistence across a server process restart.

The GitHub Actions workflow runs the clean-checkout tests on Node.js 22 and 24. The submission includes source, the demo fixtures, and the dependency lockfile. Runtime state lives in the ignored `data/` directory and local configuration lives in `.env`.

With a configured API key, run `npm run test:live`. It makes three OpenAI calls using the bundled synthetic alerts and uses an isolated local server to verify that each draft remains pending until an explicit review request references the correct draft version.
