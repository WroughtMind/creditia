import type { RenderBackend } from '../src/protocol.ts';

export function serve(
  input: AsyncIterable<Buffer | string | Uint8Array>,
  output: NodeJS.WritableStream,
  backend: RenderBackend,
): Promise<void>;
