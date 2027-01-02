# Visit billing

Open **Visit billing** from the staff sidebar or /billing/visits.

## Workflow

1. An administrator configures tariffs in Visit billing. Use `consultation`, `bed_day` and `lab:<normalized_test_name>`. Lab names are lowercased and runs of non-alphanumeric characters become underscores. Prices are whole TSh.
2. Reception checks in an accepted appointment from Visit billing. Walk-in assignment opens the same kind of visit account automatically. IPD admission opens a separate account for that admission.
3. Consultation, lab orders and recorded vital readings create charges. A vital charge is priced from the per-measurement Test & vital fees under Admin → Charges & Fees (`lab:<normalized measurement>`), summing every recorded measurement. Missing tariffs leave charges pending; vital and lab charges wait for the matching admin fee instead of manual pricing. Adding or updating an admin fee immediately reprices pending lab and vital charges, and matching patient bills refresh on load. Dispenses and confirmed equipment procedures link their pharmacy bills to the encounter account. IPD bed charges accrue once per Tanzania calendar day when the account is opened, paid or closed.
4. Reception or an administrator records deposits and payments on the visit account. Each payment has a printable receipt. The balance and payment percentage are calculated from the account's charges and payments.
5. Complete the clinical appointment, then close its settled bill. For IPD, close the settled admission bill before discharge. Pharmacy bill statuses are synchronized at closure.

## Deployment and historical records

Back up the database and test the Prisma migration on a staging copy before deployment. Apply migrations with `npx prisma migrate deploy` from `frontend` and regenerate the Prisma client. Do not use `prisma db push`.

The migration imports active checked-in appointments and admissions, and charges and pharmacy payments with explicit encounter links. These accounts require an administrator to reconcile historical charges and receipts before further payments or closure. Completed historical visits and unlinked records remain in the legacy system. Review them manually before adding any missing charges. Do not enter the same payment twice.

## Acceptance checks

- Check in an appointment, create a walk-in and admit a patient. Confirm three separate accounts.
- Dispense medicines and confirm a procedure for each encounter. Order a lab test and verify the tariff or pending price.
- Record a deposit, retry the same payment reference, and confirm there is only one receipt.
- Verify a pending price or balance prevents closure. Settle and close the correct account, then discharge the IPD admission.
- Confirm a previous visit's balance does not block discharge of a different admission.

Refunds, insurer claim submission, and automatic reconciliation of records without encounter links are outside this workflow and require separate accounting procedures.
