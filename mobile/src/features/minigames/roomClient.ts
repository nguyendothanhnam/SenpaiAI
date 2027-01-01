import { createRoomClient, roomPath, roomSocketUrl, watchRoom, type RoomResponse, type RoomSnapshot } from '@games/room'
import { api } from '../../api/services'
import { apiConfiguration } from '../../config/env'
import { secureToken } from '../../storage/secureToken'

export {
  availableRoomLevel, canStartRoom, createRoomCommand, firstCorrectOnReveal, firstCorrectSeat, initialRoomSettings,
  normalizeInviteCode, roomQuestionView, validInviteCode, type RoomSettings,
} from '@games/room-play'

export const activeRoom = () => api.get<{ code: string | null }>(`${roomPath}/active`, { timeout: 8000 }).then(response => response.data.code)

export function createExpoRoomClient() {
  return createRoomClient({
    send: request => api.post<RoomResponse>(`${roomPath}/actions`, request, { timeout: 10000 }).then(response => response.data),
    read: (code, since) => api.get<RoomSnapshot>(`${roomPath}/${code}`, { params: { since, wait: 8 }, timeout: 12000 }).then(response => response.data),
    watch: (code, stream) => watchRoom(
      () => new WebSocket(roomSocketUrl(apiConfiguration.url, apiConfiguration.origin, code)),
      () => secureToken.get(), stream,
    ),
    schedule: (task, delay) => { const timer = setTimeout(task, delay); return () => clearTimeout(timer) },
    now: () => performance.now(),
  })
}
