// The Java side (Host.java). Every call is synchronous and passes plain strings.
export interface Host {
  listen(port: number): string;
  addresses(): string;
  takeRequest(id: number): string;
  head(id: number, status: number, headers: string): void;
  write(id: number, text: string): void;
  asset(id: number, path: string): void;
  end(id: number): void;
  randomHex(bytes: number): string;
  sha256Hex(text: string): string;
  pbkdf2Hex(password: string, salt: string, rounds: number, bytes: number): string;
  readFile(name: string): string | null;
  writeFile(name: string, text: string): string;
  hasAsset(path: string): boolean;
  device(): string;
  autoStartNeedsPermission(): boolean;
  openAutoStartSettings(): void;
  updateStatus(): string;
  checkUpdate(): void;
  startUpdate(): void;
  installApp(): void;
  working(): void;
}
export const host = (window as unknown as { ThekrHost: Host }).ThekrHost;
