# Offline HRMS checks

Run from the Next.js project root. The tests use fictional records and do not read project environment files. Install the test tools outside the application to leave its dependencies unchanged.

```powershell
$tools = Join-Path $env:TEMP 'hrms77-synthetic'
npm install --prefix $tools --ignore-scripts --legacy-peer-deps @electric-sql/pglite@0.6.4 esbuild@0.28.2 playwright-core@1.66.1
$env:NODE_PATH = Join-Path $tools 'node_modules'
node tests/hrms/payroll.cjs
node tests/hrms/phase4.cjs
node tests/hrms/volume.cjs
node tests/hrms/transactions.cjs
node tests/hrms/settlement-route.cjs
node tests/hrms/screens.cjs
node tests/hrms/profile.cjs
```

- Payroll exercises the December 2026 calculation against stubbed query responses. It does not verify PostgREST filtering.
- Transactions requires both ignored files RUN-ME-77-payroll-lifecycle.sql and RUN-ME-78-payroll-review.sql in the project root. It creates a minimal in-memory schema and runs each migration twice, then checks both legacy and two-step payments, exclusions, rehire history and audited corrections. Real database policies, constraints and triggers may differ.
- Screens uses local Chrome with all requests intercepted. It checks component interactions and outgoing payloads for date reconciliation, WFH review, adjustments and employment actions.

- Profile checks all 11 record sections in Chrome, verifies the employee on a new claim and checks links between attendance, payroll, leave and exit. The navigation and data clients are simulated. Set HRMS_TEST_CSS to a compiled Next static chunks folder and HRMS_TEST_CAPTURE to an existing output folder for desktop and mobile screenshots.

The profile suite also opens the Payroll page with fictional runs. It checks previous exclusions, selected employee payment requests, mobile bulk review, attendance links and unchanged settled exits. The payroll suite includes multiple prior periods and a conflicting leave and attendance record. Resolve warnings against source records before approval.

## Phase 3.6 verification and recovery

SQL 78 requires 77 and replaces both server functions from 77. The synthetic schema now enforces the original mandatory resignation date before 78 runs. The new constraint requires dates for resignations. Test other exit types, self-settlement refusal, employee payment selection, partial payment, reopening and reconfirming, legacy draft guards and the review of approved periods.

Salary calculations use the verified parts of earlier employment plus the current period. Confirm the same salary, timing and deduction rules applied before including an old period. Exclude for separate reconciliation when payment was partial or terms changed. The missing-day review start date never suppresses recorded absences. Payroll approval still records EMIs once. Payment correction changes only the selected employee's payment record and linked reimbursements and payouts. No bank movement is performed.

### Rollback after use

Freeze payroll writes before reverting an application version. Inventory reviewed drafts, approved runs, employee payments, linked claims, reserved leave payouts, pending exclusions and EMI balances. Reconcile these against external transfer references. Keep a version of the reviewed payroll routes available to finish pending payments and corrections. Never mark a payment cleared just to allow rollback. Avoid reapplying 77 over 78. Legacy clients can make several separate writes and ignore individual errors. The database guards protect reviewed slips and reserved items but cannot make a legacy workflow transactional. Resume payroll only on a compatible release after reconciling the ledger and checking access. Keep the audit and payment history.

## Release checks still needed

Keep this branch local until the SQL and workflow are reviewed. The new writes depend on setup 77 and the proposed setup 78. Do not deploy the application changes independently of that setup. Compare the SQL with the installed schema, including exit types, checklist defaults, audit fields and payroll numeric precision. Verify access to payroll review details is limited to payroll administrators.

After authorization, test the integrated routes with a disposable Zz workspace. Check the employee profile and Exits in both directions, review assets and outstanding balances, verify completed exits preserve login access, and reconcile a draft with the attendance report. Recheck two concurrent approvals and changes between draft and approval. Confirm the final payslip is visible only to the intended employee. Remove the test workspace.

An adjustment is a signed after-tax amount. Settlement records a payment confirmed by an administrator. It does not transfer funds, recover assets or automatically clear loan balances. A rehire starts a new joining date and records the previous dates on the completed exit and in the employee audit history. Review any outstanding prior-period payroll before rehiring.

## Employee invitations

Use the same offline tools above. The SQL test requires the local-only RUN-ME-79-self-onboarding.sql in the project root. All three checks use fictional data.

```powershell
node tests/hrms/intake.cjs
node tests/hrms/intake-api.cjs
node tests/hrms/intake-screens.cjs
```

Before releasing, verify the migration in an isolated Supabase project with matching HR tables and test email delivery, login activation, document visibility, cross-workspace denial and approval cleanup. Keep staff dashboard access closed.
