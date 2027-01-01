import { useState, type ImgHTMLAttributes } from 'react'
import { useTranslation } from 'react-i18next'

export function ShopPicture({ src, alt, className, ...rest }: ImgHTMLAttributes<HTMLImageElement>) {
  const [failed, setFailed] = useState<string>()
  const { t } = useTranslation('common')
  if (!src || src === failed) return <span className={'grid place-items-center bg-[color:var(--accent)] p-2 text-center text-sm ' + (className || '')}>
    {t('themeShop.imageUnavailable')}
  </span>
  return <img {...rest} src={src} alt={alt || ''} className={className} onError={() => setFailed(src)} />
}

export function ProductPreview({ image, copy, dark, pet = false, price, locale }: {
  image?: string; copy: { name: string; description: string }; dark: boolean; pet?: boolean
  price?: number; locale?: 'vi' | 'en'
}) {
  const { t } = useTranslation('common')
  return <div className="overflow-hidden [overflow-wrap:anywhere]">
    <div className="relative h-44 bg-[color:var(--accent)]">
      <ShopPicture src={image} alt={copy.name} className={'h-full w-full ' + (pet ? 'object-contain' : 'object-cover')} />
      {!pet && <div className={'absolute inset-0 ' + (dark ? 'bg-black/40' : 'bg-white/10')} />}
    </div>
    <div className="px-4 pt-4">
      <h2 className="font-semibold">{copy.name}</h2>
      <p className="mt-1 line-clamp-2 min-h-10 text-sm text-[color:var(--text-muted)]">{copy.description}</p>
      {price !== undefined && <p className="border-t border-[color:var(--border)] py-3 text-sm font-semibold">
        {t(price ? 'themeShop.points' : 'themeShop.free', { count: price, lng: locale })}
      </p>}
    </div>
  </div>
}
