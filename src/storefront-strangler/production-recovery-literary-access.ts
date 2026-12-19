import { isShelfTerritory } from "./territory-shelf";
// A private, request-local capability. No HTTP header, user input or Worker
// binding can mint an entry in this map. Never use this for delivery or commerce.
const scopes = new WeakMap<object, { productId: string; territory: string }>();

export function mintRecoveryLiteraryRead(productId: string, territory: string): object {
  if (
    !/^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(productId) ||
    !isShelfTerritory(territory)
  )
    throw Error("recovery_literary_scope_invalid");
  const capability = Object.freeze({});
  scopes.set(capability, { productId, territory });
  return capability;
}

export function hasRecoveryLiteraryRead(
  capability: unknown,
  productId: string,
  territory: string,
): boolean {
  if (!capability || typeof capability !== "object") return false;
  const scope = scopes.get(capability);
  return scope?.productId === productId && scope.territory === territory;
}
