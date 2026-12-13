// Retry just the failed file once. Three's FileLoader exposes the HTTP response
// on its error. A network failure from fetch has no response and is a TypeError.
export async function retryAsset(request) {
  try { return await request(); }
  catch (error) {
    const status = error?.response?.status;
    const transient = status == null ? error instanceof TypeError :
      status === 408 || status === 429 || (status >= 500 && status < 600);
    if (!transient) throw error;
    await new Promise((resolve) => setTimeout(resolve, 300));
    return request();
  }
}
