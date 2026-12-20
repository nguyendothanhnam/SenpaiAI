import { useEffect, useState } from 'react'
import { UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useQuery } from 'react-query'
import { authAPI, type UserAvatar } from '../services/api'
import { avatarImagePath } from '../services/avatarTypes'
import { initialColors } from './avatarColors'

const sizes = {
  small: 'size-8 rounded-full text-xs',
  menu: 'size-9 rounded-full text-sm',
  card: 'size-14 rounded-2xl text-3xl sm:size-20 sm:text-4xl',
  tile: 'size-10 rounded-xl text-lg',
}

export default function Avatar({ user, size = 'menu', decorative = false }: {
  user?: UserAvatar & { username?: string }
  size?: keyof typeof sizes
  decorative?: boolean
}) {
  const { t } = useTranslation('profile')
  const [failedPath, setFailedPath] = useState<string>()
  const path = user?.avatar_asset_path
  const privatePath = user?.avatar_type === 'upload' ? avatarImagePath(path) : null
  const { data: image } = useQuery(['auth', 'avatar-image', privatePath],
    () => privatePath ? authAPI.getAvatarImage(privatePath).then(response => response.data) : undefined,
    { enabled: Boolean(privatePath), retry: false, staleTime: 60_000, cacheTime: 60_000 })
  const [objectUrl, setObjectUrl] = useState<{ path: string; url: string }>()
  useEffect(() => {
    if (!privatePath || !image) return
    const url = URL.createObjectURL(image)
    setObjectUrl({ path: privatePath, url })
    return () => URL.revokeObjectURL(url)
  }, [image, privatePath])
  const preset = user?.avatar_type === 'preset' && path && /^\/avatars\/[a-z0-9-]{1,32}\.webp$/.test(path)
    ? `${import.meta.env.BASE_URL}${path.slice(1)}` : null
  const asset = path !== failedPath && (preset || (objectUrl?.path === privatePath ? objectUrl.url : null))
  const defaultColor = size === 'card'
    ? 'bg-[color:var(--accent)] text-[color:var(--text)]'
    : 'bg-[color:var(--primary)] text-[color:var(--primary-contrast)]'
  const color = initialColors[user?.avatar_color ?? 'theme'] || defaultColor
  const initial = Array.from(user?.username?.trim() || '')[0]?.toUpperCase()

  return <span
    role={decorative ? undefined : 'img'}
    aria-hidden={decorative || undefined}
    aria-label={decorative ? undefined : user?.username ? t('avatar.label', { username: user.username }) : t('avatar.preview')}
    className={`grid shrink-0 place-items-center overflow-hidden border border-[color:var(--border)] font-bold ${sizes[size]} ${color}`}
  >
    {asset && path
      ? <img key={path} src={asset} alt="" className="size-full object-cover" onError={() => setFailedPath(path)} />
      : initial || <UserRound className="size-1/2" aria-hidden="true" />}
  </span>
}
