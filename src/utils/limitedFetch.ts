/**
 * fetch for the cloud copy, with limits: a server that goes quiet must not hold a push or a pull for ever (#79).
 * Like the downloads of a save (#78), but without their limits per save: here the user asked for the whole project.
 */
export type FetchLimits = {
  /** Longest wait without news from the server, once the request is sent. */
  quietMs?: number;
  /** Slowest upload accepted, in bytes per second: fetch says nothing until it ends. */
  minUploadRate?: number;
  maxBytes?: number;
  /** Longest download, also of a server that sends a little all the time. */
  downloadMs?: number;
};

const bodySize = (body: BodyInit | null | undefined) => (typeof body === 'string' ? body.length : body instanceof Uint8Array ? body.byteLength : 0);

/** The body has arrived when this returns. */
export const limitedFetch = async (url: string, init: RequestInit = {}, { quietMs = 60_000, minUploadRate = 32 * 1024, maxBytes = 64 * 1024 * 1024, downloadMs = 60 * 60_000 }: FetchLimits = {}): Promise<Response> => {
  const controller = new AbortController();
  const { host } = new URL(url);
  const stop = () => controller.abort(new Error(`${host} did not answer in time.`));
  let timer = setTimeout(stop, quietMs + (bodySize(init.body) / minUploadRate) * 1000);
  let total: ReturnType<typeof setTimeout> | undefined;
  const tooLarge = () => new Error(`The file is larger than expected (${maxBytes} bytes).`);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (Number(response.headers.get('content-length')) > maxBytes) throw tooLarge();
    if (!response.body) return response;
    total = setTimeout(stop, downloadMs);
    let size = 0;
    let sizeAtCheck = 0;
    clearTimeout(timer);
    timer = setTimeout(stop, quietMs);
    const counted = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, output) => {
        size += chunk.byteLength;
        if (size > maxBytes) throw tooLarge();
        // A few bytes a minute are not news.
        if (size - sizeAtCheck >= 64 * 1024) {
          sizeAtCheck = size;
          clearTimeout(timer);
          timer = setTimeout(stop, quietMs);
        }
        output.enqueue(chunk);
      },
    }));
    const data = await new Response(counted).arrayBuffer();
    return new Response(data.byteLength ? data : null, { status: response.status, statusText: response.statusText, headers: response.headers });
  } catch (error) {
    controller.abort();
    throw error;
  } finally {
    clearTimeout(total);
    clearTimeout(timer);
  }
};
