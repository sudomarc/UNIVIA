export type HeadResponse = Pick<Response, "ok">;
export type HeadRequest = (
  url: string,
  init: { method: "HEAD"; signal: AbortSignal }
) => Promise<HeadResponse>;

/** Probe the backend itself instead of trusting the device's network indicator. */
export async function probeServerAvailability(
  url: string,
  requestHead: HeadRequest,
  timeoutMs = 7000
): Promise<boolean> {
  const controller = new AbortController();
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timeoutHandle = setTimeout(() => {
      controller.abort();
      reject(new Error("server_probe_timeout"));
    }, timeoutMs);
  });

  try {
    const response = await Promise.race([
      requestHead(url, { method: "HEAD", signal: controller.signal }),
      deadline,
    ]);
    return response.ok;
  } catch {
    return false;
  } finally {
    if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
  }
}
