import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AvatarSave } from '../../services/api'
import type { AvatarCrop, AvatarUploadPolicy } from '../../services/avatarTypes'

const centered: AvatarCrop = { x: 0.5, y: 0.5, zoom: 1 }
const controls = ['zoom', 'x', 'y'] as const

export default function AvatarUploadPanel({ policy, busy, onSelection }: {
  policy: AvatarUploadPolicy
  busy: boolean
  onSelection: (selection: Extract<AvatarSave, { type: 'upload' }> | undefined) => void
}) {
  const { t } = useTranslation('profile')
  const [file, setFile] = useState<File>()
  const [preview, setPreview] = useState<{ url: string; width: number; height: number }>()
  const [crop, setCrop] = useState(centered)
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    const image = new window.Image()
    image.onload = () => {
      const { naturalWidth: width, naturalHeight: height } = image
      setLoading(false)
      if (!width || !height || width * height > policy.max_pixels || Math.max(width, height) > policy.max_dimension) {
        setError('uploadDimensions')
        return
      }
      setPreview({ url, width, height })
      onSelection({ type: 'upload', file, crop: centered })
    }
    image.onerror = () => {
      setLoading(false)
      setError('uploadFormat')
    }
    image.src = url
    return () => {
      image.onload = image.onerror = null
      URL.revokeObjectURL(url)
    }
  }, [file, onSelection, policy.max_dimension, policy.max_pixels])

  function choose(next?: File) {
    setPreview(undefined)
    setLoading(false)
    setCrop(centered)
    onSelection(undefined)
    if (!next || next.size > policy.max_bytes) {
      setFile(undefined)
      setError(next ? 'uploadTooLarge' : undefined)
      return
    }
    setError(undefined)
    setLoading(true)
    setFile(next)
  }

  const side = preview ? Math.max(1, Math.round(Math.min(preview.width, preview.height) / crop.zoom)) : 1
  const left = preview ? Math.round((preview.width - side) * crop.x) : 0
  const top = preview ? Math.round((preview.height - side) * crop.y) : 0

  return <fieldset disabled={busy} className="space-y-3">
    <legend className="sr-only">{t('avatar.upload')}</legend>
    <label className="inline-flex cursor-pointer">
      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
        choose(event.currentTarget.files?.[0])
        event.currentTarget.value = ''
      }} className="peer sr-only" />
      <span className="inline-flex min-h-11 items-center rounded-xl border border-[color:var(--border)] bg-[color:var(--accent)] px-3 text-sm font-semibold peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[color:var(--primary)] peer-disabled:opacity-50">
        {t('avatar.chooseFile')}
      </span>
    </label>
    {file && <p className="break-all text-xs font-semibold">{file.name}</p>}
    <p className="text-xs text-[color:var(--text-muted)]">{t('avatar.uploadHelp', { mb: policy.max_bytes / 1024 / 1024 })}</p>
    {loading && <p role="status" className="text-sm">{t('avatar.loadingPhoto')}</p>}
    {error && <p role="alert" className="text-sm font-semibold">{t(`avatar.${error}`)}</p>}
    {preview && <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)]">
      <div role="img" aria-label={t('avatar.cropPreview')} className="relative mx-auto aspect-square w-full max-w-36 overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[color:var(--accent)]">
        <img src={preview.url} alt="" draggable={false} className="absolute max-w-none select-none" style={{
          width: `${preview.width / side * 100}%`,
          height: `${preview.height / side * 100}%`,
          left: `${-left / side * 100}%`,
          top: `${-top / side * 100}%`,
        }} />
      </div>
      <div className="grid gap-2">
        {controls.map(control => {
          const zoom = control === 'zoom'
          return <label key={control} className="grid gap-1 text-sm font-semibold">
            {t(`avatar.crop.${control}`)}
            <input type="range" min={zoom ? 1 : 0} max={zoom ? policy.max_zoom : 1} step={0.01} value={crop[control]}
              disabled={!zoom && (control === 'x' ? preview.width : preview.height) === side}
              onChange={event => {
                const nextCrop = { ...crop, [control]: event.currentTarget.valueAsNumber }
                setCrop(nextCrop)
                if (file) onSelection({ type: 'upload', file, crop: nextCrop })
              }} className="min-h-6 w-full accent-[color:var(--primary)]" />
          </label>
        })}
      </div>
    </div>}
  </fieldset>
}
