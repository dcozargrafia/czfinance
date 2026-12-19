/** Stable map key for a source reference, e.g. "product:abc". */
export const sourceKey = (ref: { type: string; id: string }) => `${ref.type}:${ref.id}`;
