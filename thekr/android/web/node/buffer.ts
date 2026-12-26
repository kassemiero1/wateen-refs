// The few Buffer features server.ts uses, over a string with one character per byte.
export class Buffer {
  constructor(private bytes: string) {}
  get length() { return this.bytes.length; }
  static from(text: string, encoding?: string) {
    if (encoding === 'latin1') return new Buffer(text);
    if (encoding === 'hex') return new Buffer(text.replace(/../g, (h) => String.fromCharCode(parseInt(h, 16))));
    return new Buffer(unescape(encodeURIComponent(text)));
  }
  static concat(list: Buffer[]) { return new Buffer(list.map((b) => b.bytes).join('')); }
  toString(encoding?: string) {
    if (encoding === 'hex') return this.bytes.replace(/[\s\S]/g, (c) => ('0' + c.charCodeAt(0).toString(16)).slice(-2));
    if (encoding === 'base64') return btoa(this.bytes);
    return decodeURIComponent(escape(this.bytes));
  }
  at(i: number) { return this.bytes.charCodeAt(i); }
}
