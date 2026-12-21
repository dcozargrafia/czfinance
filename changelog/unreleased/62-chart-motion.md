### Changed

- **Charts animate again, and stay still under reduced motion** (PR #120, #62) — **Daniel Cózar** (`@dcozargrafia`):
  - The balance, forecast and contact charts draw their lines in when they appear and move to their new shape when the range or the comparison changes, with the motion tokens' reveal timing.
  - With `prefers-reduced-motion` on, they paint their final state at once, and dashed lines keep their dash.
