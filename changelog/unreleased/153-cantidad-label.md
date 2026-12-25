### Changed

- **"Cantidad" instead of "Monto" in Spanish** (PR #154, #153) — **Daniel Cózar** (`@dcozargrafia`): the amount label and every sentence that said "monto" or "importe" now use the same word. English does not change.

### Fixed

- **No more empty parentheses in a new transfer** (PR #154, #153) — **Daniel Cózar** (`@dcozargrafia`): the amount label read "Amount ()" until a source was chosen. It now adds the currency only once there is one, as in "Amount (EUR)".
