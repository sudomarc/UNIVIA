let mutationTail: Promise<void> = Promise.resolve();

/** Run local queue mutations one at a time, even when a previous mutation failed. */
export function serialiserMutation<T>(work: () => Promise<T>): Promise<T> {
  const result = mutationTail.then(work, work);
  mutationTail = result.then(() => undefined, () => undefined);
  return result;
}
