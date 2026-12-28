### Fixed

- **A bank connected again no longer offers a charge that is already inside a transfer** (PR #219, #191) — **Daniel Cózar** (`@dcozargrafia`):
  - Accepting it counted the money twice, in the movement and in the transfer. One that was already waiting in the inbox shows as recorded, and accepting it books nothing.
  - Undo on a transfer whose charge had been accepted again failed with a server error. Now the transfer goes, the movement you have stays, and the notice says so.
