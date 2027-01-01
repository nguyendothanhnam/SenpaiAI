import {
  createRoomClient, roomPath, roomRequestId, roomSocketUrl, watchRoom, type RoomResponse, type RoomSnapshot,
} from '../../../../shared-games/room'
import { api } from '../../services/api'

export const activeBrowserRoom = () => api.get<{ code: string | null }>(`${roomPath}/active`, { timeout: 8000 })
  .then(response => response.data.code)

export function createBrowserRoomClient() {
  return createRoomClient({
    send: request => api.post<RoomResponse>(`${roomPath}/actions`, request, { timeout: 10000 }).then(response => response.data),
    read: (code, since) => api.get<RoomSnapshot>(`${roomPath}/${code}`, { params: { since, wait: 8 }, timeout: 12000 })
      .then(response => response.data),
    watch: (code, stream) => watchRoom(
      () => new WebSocket(roomSocketUrl(api.defaults.baseURL ?? '/api', window.location.origin, code)),
      async () => localStorage.getItem('access_token'), stream,
    ),
    schedule: (task, delay) => { const timer = setTimeout(task, delay); return () => clearTimeout(timer) },
    now: () => performance.now(),
    requestId: () => globalThis.crypto?.randomUUID?.() ?? roomRequestId(),
  })
}

export function roomOptionShortcut(event: KeyboardEvent, count: number) {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return undefined
  const target = event.target as Partial<Element> | null
  if (target?.closest?.('input, textarea, select, [contenteditable], [role="textbox"], [role="dialog"]')) return undefined
  if (!/^[1-9]$/.test(event.key)) return undefined
  const option = Number(event.key) - 1
  return option < count ? option : undefined
}

export function roomGridCell(bounds: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, x: number, y: number, size: number, clamp = false) {
  if (!bounds.width || !bounds.height || !size || !Number.isFinite(x) || !Number.isFinite(y)) return undefined
  const col = Math.floor((x - bounds.left) * size / bounds.width)
  const row = Math.floor((y - bounds.top) * size / bounds.height)
  if (clamp) return { row: Math.max(0, Math.min(size - 1, row)), col: Math.max(0, Math.min(size - 1, col)) }
  if (row >= 0 && col >= 0 && row < size && col < size) return { row, col }
}

export function imeConfirmation(event: Pick<KeyboardEvent, 'key' | 'isComposing' | 'keyCode'>, composing: boolean) {
  return event.key === 'Enter' && (composing || event.isComposing || event.keyCode === 229)
}

export function roomInviteUrl(location: string, code: string) {
  const url = new URL(location)
  url.search = new URLSearchParams({ code }).toString()
  url.hash = ''
  return url.href
}
