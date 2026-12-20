export interface UserAvatar {
  avatar_type?: 'initials' | 'preset' | 'upload' | null
  avatar_code?: string | null
  avatar_color?: string | null
  avatar_updated_at?: string | null
  avatar_asset_path?: string | null
}

export type AvatarSelection = { type: 'initials'; color?: string } | { type: 'preset'; code: string }
export type AvatarCrop = { x: number; y: number; zoom: number }

export interface AvatarUploadPolicy {
  enabled: boolean
  max_bytes: number
  max_pixels: number
  max_dimension: number
  max_zoom: number
}

export interface AvatarCatalog {
  colors: string[]
  upload?: AvatarUploadPolicy
  presets: {
    code: string
    names: Record<'vi' | 'en' | 'ja', string>
    group: 'nature' | 'scenery' | 'objects'
    asset_path: string
    unlock: { kind: 'free' | 'badge' | 'shop'; key: string | null }
    unlocked: boolean
  }[]
}

export const avatarImagePath = (path: string | null | undefined) =>
  path && /^\/auth\/me\/avatar\/image\/[0-9a-f]{32}$/.test(path) ? path : null

const errorKeys: Readonly<Record<string, string>> = {
  avatar_locked: 'locked',
  avatar_invalid_selection: 'invalid',
  avatar_invalid_color: 'invalid',
  avatar_image_format: 'uploadFormat',
  avatar_image_dimensions: 'uploadDimensions',
  avatar_image_too_large: 'uploadTooLarge',
  avatar_upload_limit: 'uploadLimit',
  avatar_upload_disabled: 'uploadDisabled',
  avatar_upload_timeout: 'uploadTimeout',
}

export const avatarErrorKey = (detail: unknown) =>
  typeof detail === 'string' && Object.prototype.hasOwnProperty.call(errorKeys, detail) ? errorKeys[detail] : 'saveError'
