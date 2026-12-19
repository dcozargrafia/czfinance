/**
 * The slice of the R2 bucket the documents feature uses, spelled out so the Worker-only `R2Bucket`
 * name never reaches the AppType that apps/web type-checks. An R2Bucket satisfies it. `Key` is
 * `string` for one object; account deletion passes `string | string[]` to delete it in one call.
 */
export type DocumentBucket<Key extends string | string[] = string> = {
  put(key: string, value: Blob, options: { httpMetadata: { contentType: string } }): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream } | null>;
  delete(key: Key): Promise<void>;
};
