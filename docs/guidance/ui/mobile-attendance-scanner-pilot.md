# Mobile attendance scanner pilot

A signed-in pilot student opens Pika on a narrow touch screen while an enrolled class is accepting check-in. Classrooms offers **Scan to check in** before the classroom list. Pointing at the QR opens Pika’s existing check-in flow. An explicit device preference can open the scanner on later visits when camera permission is already granted. Dismissal suppresses automatic reopening for the same check-in, and the scan action stays available. The standard phone camera remains available.

Default off. Use a server-side student allowlist for the pilot. Support the existing Classrooms variants for student-role accounts. Attendance window, QR proof, enrollment, poster confirmation, and final result stay with their current owners. Camera frames stay in the browser. Close the camera on dismissal, backgrounding, expiration, or QR handoff. Scheduled, closed, and confirmed states do not open the scanner.

## UI brief

Classrooms action and scanner dialog. Reference the current Classrooms list, Pattern Lab Modal Close and Settings Switch, and the existing attendance result pages. The QR scan button is the primary signal. No new navigation, new status badge, or shared pattern. Verify student mobile light and dark, desktop absence, and teacher absence. Inspect pending, dialog loading, active preview, permission failure, invalid QR, dismissal, opt-in, and handoff. Shared dialog owns focus and keyboard behavior.

| Need | Existing candidate | Decision | Reason |
| --- | --- | --- | --- |
| Entry action | Button and PageContent | reuse | Scan is a single attendance action above the list |
| Scanner shell | DialogPanel | reuse | The dialog provides focus management and the shared close control |
| Opt-in | SettingsSwitchRow | reuse | Device preference is reversible |
| Preview and QR handling | Attendance feature | create | Live media lifecycle and attendance URL validation are feature-specific |
| Eligibility and check-in | Student attendance status and QR routes | reuse | Server rules remain authoritative |

Verify the URL allowlist against valid classroom, room, and poster routes plus deceptive URLs. Exercise Classrooms with a synthetic camera and controlled attendance responses in Playwright. Physical iPhone Safari and Android Chrome, then a named student cohort, are the pilot rollout checks. Keep test claims scoped to the devices and data actually used.

## Pilot operation

Enable `PIKA_MOBILE_ATTENDANCE_SCANNER_STUDENT_IDS` with a comma-separated list of the selected Pika student UUIDs at build and runtime. An empty setting disables the action and restores the default camera policy on the Classrooms document. Camera permission applies when Classrooms is opened as a document. If a student enters through client navigation from a page that blocks camera access, the scanner offers a Classrooms reload.

This version uses browser-native QR detection, which is available in Android Chrome and absent by default in iPhone Safari. Use Android Chrome for a first physical trial while any Safari decoder dependency is pending. Verify one open live check-in, one dismissed then reopened Classrooms visit, one closed or completed check-in, and the printed-poster confirmation. Compare the steps and first-success rate against the phone camera path using approved test accounts before enrolling students.

Local Playwright evidence uses the production Classrooms component with simulated attendance, media, and QR decoding. It covers opt-in, auto-open only for another pending check-in with granted permission, dismissal and late-stream cleanup, an unrelated QR, and handoff to the canonical room entry. No physical device or live student is represented by these checks.
