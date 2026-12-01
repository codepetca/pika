# Mobile attendance scanner pilot

A signed-in pilot student opens Pika on a narrow touch screen while an enrolled class is accepting check-in. The scanner opens for a new check-in when the browser reports camera permission as granted and Classrooms is visible. Each eligible card has a scan button on the right. The class details beside it open Daily, where a full-width scan button appears above Daily Log while that class is accepting check-ins. Daily opens the scanner on a tap. Dismissal suppresses automatic reopening for the same check-in, and eligible scan actions stay available. Pointing at the QR opens Pika’s existing check-in flow. The standard phone camera remains available.

Default off. Use a server-side student allowlist for the pilot. Support the existing Classrooms variants for student-role accounts. Attendance window, QR proof, enrollment, poster confirmation, and final result stay with their current owners. Camera frames stay in the browser. Close the camera on dismissal, backgrounding, expiration, or QR handoff. Scheduled, closed, and confirmed states do not open the scanner.

## UI brief

Classrooms card action and near-fullscreen scanner. Reference the existing classroom cards and their attendance indicators, the joined classroom row’s separate action, Pattern Lab Modal Close, and the approved scanner mockup. The camera starts at the top edge of the rounded modal, with the close control over the top-left corner. The bottom panel reads **Scan Check-In** and **Position attendance QR in the frame**. Verify student mobile light and dark, desktop absence, and teacher absence. Inspect open and closed card states, manual entry, automatic entry with granted permission, dialog loading, active preview, permission failure, invalid QR, dismissal, and handoff. Shared dialog owns focus and keyboard behavior.

| Need | Existing candidate | Decision | Reason |
| --- | --- | --- | --- |
| Entry actions | IconButton, Button and existing classroom rows | reuse | The same scan-frame glyph identifies the card action and the labeled action above Daily Log |
| Scanner shell | ModalLayer and DialogCloseButton | reuse | Provides focus management and a shared close control positioned over the camera |
| Camera footer | Existing preview frame | extend | Uses Pika’s theme surfaces for the title and guidance beneath the camera |
| Preview and QR handling | Attendance feature | create | Live media lifecycle and attendance URL validation are feature-specific |
| Eligibility and check-in | Student attendance status and QR routes | reuse | Server rules remain authoritative |

Verify the URL allowlist against valid classroom, room, and poster routes plus deceptive URLs. Exercise Classrooms with a synthetic camera and controlled attendance responses in Playwright. Physical iPhone Safari and Android Chrome, then a named student cohort, are the pilot rollout checks. Keep test claims scoped to the devices and data actually used.

## Pilot operation

Enable `PIKA_MOBILE_ATTENDANCE_SCANNER_STUDENT_IDS` with a comma-separated list of the selected Pika student UUIDs at build and runtime. While the pilot is configured, Classrooms, classroom details, and the three student QR result routes allow same-origin camera use. Client navigation retains the source document's policy. Returning from a QR result preserves both camera access and Pika's in-memory check-in confirmation. Other entry points can still require the scanner's reload action. An empty setting disables the actions and restores the default camera policy to those routes.

The scanner uses browser-native QR detection where available, including Android Chrome. On iPhone Chrome and Safari it loads the approved jsQR fallback only when the scanner opens. Frame decoding stays on the device. The camera fills most of the browser viewport inside the scanner modal. Tapping an eligible card’s scan icon launches it, and closing a manually opened scanner returns focus to that icon. Verify an open live check-in, a dismissed scanner and subsequent visit, a completed check-in, and printed-poster confirmation on supported phones.

Local Playwright evidence uses the production Classrooms component with simulated attendance and camera input. The fallback scenario decodes real QR pixels from the simulated video stream and exercises the normal route handoff. It covers automatic opening for each new pending check-in with granted permission, manual entry when permission is unknown, dismissal and late-stream cleanup, an unrelated QR, and handoff to the canonical room entry. No physical device or live student is represented by these checks.
