# Admission to the first billing pilot

This is a server-side limit on new live trials and new checkout reservations. It grants no classroom access and does not turn on billing. Keep the live flags off and the list empty until the pilot and release are separately approved.

## Who can be invited

Verify the educator independently. Check the permanent Pika account ID, current teacher role, verified mailbox and ability to use the intended classroom experience with the entire class. Class membership, a school domain or a link is insufficient. Keep the approval record private. Do not put an invitation list, addresses or account IDs in Git, browser configuration, logs or PRs.

The private server setting `BILLING_LIVE_PILOT_TEACHER_IDS` accepts one to three comma-separated Pika UUIDs. A missing, empty, malformed, duplicate or oversized list closes new admission. The three-entry limit applies to the current configuration. It does not enforce a cumulative headcount across deployments. Replacing a participant or widening the group requires another rollout decision.

## What the application checks

- The existing authenticated teacher routes use the session subject. The trial and checkout paths recheck membership on a new request, independently of displayed options and the catalog.
- Unlisted accounts require no additional identity lookup. For listed accounts, verification requests only the matching ID from the pinned database with a teacher role and a non-null verification timestamp. A failed or inconclusive read declines admission. A status read only needs this check when the underlying system can offer a new action. Account status can also be requested from a classroom or on focus.
- An uninvited teacher receives no new offer. An existing trial or subscription retains its own access rules. Pending checkout status, recovery of a previously reserved operation, the customer portal, settlement and cancellation stay separate. The provider write pause still controls recovery writes.
- If the trial endpoint is open but the account fails invitation or verification, a bounded read checks the signed-in teacher and the exact operation ID against the trial record. A match returns only current access, with no new grant, offers or provisioning. A missing or unverifiable match is declined. Closing the application trial switch still disables the endpoint. Use subscription status to confirm access.
- Returning to the billing tab refreshes current status. When checkout is available and the catalog was empty, the page fetches the offers again. A superseded response cannot populate the selector.
- This is an application check. Existing service-only database functions enforce lifecycle, plan and operation constraints but do not receive the invitation list. Never expose those credentials or invoke admission directly. The verification read and the admission transaction are separate. Review any additional writer and recheck the database grants before rollout.

## Release and pause

Before enabling anything, follow the [billing foundation](stripe-billing-foundation.md) and [subscription policy](subscription-policy.md). Verify the deployed application revision, all reachable deployment aliases, audience, account coverage, effective flags, monitoring, classroom roster workflow and recovery. An older deployment may lack this check. Test a listed and unlisted account, a removed invitation, disabled global switches, blocked verification, and an existing customer using a previously reserved operation.

For an immediate stop, follow the approved procedure to close both database and application admission switches. Do not rely on editing an environment value to stop in-flight requests or earlier deployments. Confirm that new trials and reservations stop and that prior operations still reconcile. Review any request in progress when admission changed. Keep the separate provider and lifecycle controls in their authorized state.

Before rolling back to code without the pilot check, first verify admission is closed at the database and application. Never remove an existing entitlement or student work to reverse an invitation.
