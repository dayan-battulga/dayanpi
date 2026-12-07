// The live seat's response (/api/people/<username>/live, app.build_frame_part): multipart/x-mixed-replace JPEGs, each
// part's headers with its Content-Length, read as the bytes arrive.

const HEADER_END = [13, 10, 13, 10]; // the blank line after a part's headers
const LENGTH = /content-length:\s*(\d+)/i;

function findHeaderEnd(bytes: Uint8Array): number {
  let found = -1;
  for (let at = 0; found < 0 && at + HEADER_END.length <= bytes.length; at++) {
    found = HEADER_END.every((byte, offset) => bytes[at + offset] === byte) ? at : -1;
  }
  return found;
}

export class MultipartFrames {
  private pending: Uint8Array<ArrayBuffer> = new Uint8Array(0);
  private readonly decoder = new TextDecoder();

  // The whole JPEGs this chunk completes; a part can come in any number of chunks.
  push(chunk: Uint8Array): Uint8Array<ArrayBuffer>[] {
    const joined = new Uint8Array(this.pending.length + chunk.length);
    joined.set(this.pending);
    joined.set(chunk, this.pending.length);
    this.pending = joined;
    const frames: Uint8Array<ArrayBuffer>[] = [];
    for (let frame = this.takeFrame(); frame !== null; frame = this.takeFrame()) {
      frames.push(frame);
    }
    return frames;
  }

  // The next whole JPEG off the front, or null until its last byte is in. The CRLF after a part is left on the next
  // one's headers, which only the length is read from.
  private takeFrame(): Uint8Array<ArrayBuffer> | null {
    const headerEnd = findHeaderEnd(this.pending);
    const length = headerEnd < 0 ? null : LENGTH.exec(this.decoder.decode(this.pending.subarray(0, headerEnd)));
    const start = headerEnd + HEADER_END.length;
    const end = length == null ? Infinity : start + Number(length[1]);
    let frame: Uint8Array<ArrayBuffer> | null = null;
    if (end <= this.pending.length) {
      frame = this.pending.slice(start, end);
      this.pending = this.pending.slice(end);
    }
    return frame;
  }
}
