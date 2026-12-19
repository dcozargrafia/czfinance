import type { PocketParent } from './pocket-rules';

/** A product as the set-aside rule reads it; a cash wallet has no type and is never set aside. */
type SetAsideProduct = { type: string };

/** The product a pocket lives in, as the rule reads it: the same view `pocketCreateError` takes. */
type SetAsideParent = Pick<PocketParent, 'type'>;

const SET_ASIDE_TYPES = ['savings', 'investment'];

/**
 * True when the product's money is set aside: it counts in patrimonio (everything the user owns)
 * but not in disponible (what can still be spent).
 *
 * A savings or investment product sets money aside by its own type. A pocket does not carry a type
 * of its own, so it sets money aside only when the product it lives inside does; a pocket is one
 * level deep (design D14), so the parent is the whole answer. `parent` is null when the caller knows
 * the product has none. Derived, never stored: it reads the type the user already chose.
 */
export const isSetAside = (product: SetAsideProduct | null, parent: SetAsideParent | null = null): boolean => {
  if (product === null) return false;
  if (SET_ASIDE_TYPES.includes(product.type)) return true;
  return product.type === 'pocket' && parent !== null && SET_ASIDE_TYPES.includes(parent.type);
};
