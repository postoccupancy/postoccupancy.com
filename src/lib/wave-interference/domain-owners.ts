/** Map a previous ownership texture's layer indices to this frame by source identity.
 * A retired layer's old index must never accidentally refer to its successor. */
export function remapDomainOwners(previous: readonly object[], current: readonly object[]): Int32Array {
  return Int32Array.from(previous, key => current.indexOf(key));
}
