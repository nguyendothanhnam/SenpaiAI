export interface TokenStorage {
  get(): Promise<string | null>
  set(token: string): Promise<void>
  remove(): Promise<void>
  getRefresh?(): Promise<string | null>
  setRefresh?(token: string | null): Promise<void>
}
