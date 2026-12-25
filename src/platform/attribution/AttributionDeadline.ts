/** A lost native callback must not hold checkout or consume a delivery slot indefinitely. */
export async function attributionDeadline<T>(work: PromiseLike<T> | T, milliseconds = 15_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([Promise.resolve(work), new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Attribution native acknowledgement timed out.')), milliseconds);
    })]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}
