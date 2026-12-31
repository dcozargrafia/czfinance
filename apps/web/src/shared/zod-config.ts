import { z } from 'zod';

// Zod compiles its object schemas with `Function` when it may, and trying is already against the content
// policy (`security-headers.ts`). Imported before any module that builds a schema.
z.config({ jitless: true });
