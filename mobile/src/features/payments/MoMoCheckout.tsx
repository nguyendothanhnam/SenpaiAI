import { useEffect, useRef, useState } from 'react'
import { Image, Linking, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { timeLeft, walletSession, type OrderDetail } from '../../../../frontend/src/features/payments/logic'
import { AppText, Button, Card, Muted, Title } from '../../components/ui'
import { openWallet } from './client'

export function MoMoCheckout({order, recheck, checking}: {
  order:OrderDetail; recheck:()=>void; checking:boolean
}) {
  const {t} = useTranslation('payments')
  const [now, setNow] = useState(Date.now)
  const [broken,setBroken] = useState(false)
  const [error,setError] = useState(false)
  const [busy,setBusy] = useState(false)
  const current = useRef<OrderDetail | null>(order)
  const lock = useRef(false)
  const left = timeLeft(order.expires_at,now)
  const active = !!left
  useEffect(()=>{
    if (!active) return
    const id = setInterval(()=>setNow(Date.now()),1000)
    return ()=>clearInterval(id)
  },[active])
  useEffect(()=>{
    current.current = order
    return ()=>{current.current=null}
  },[order])
  const session = walletSession(order,now)
  async function launch(browserOnly=false) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError(false)
    try {
      const opened = await openWallet(order, Linking, () => current.current?.redirect === order.redirect, browserOnly)
      if (!opened && current.current) recheck()
    } catch {
      if (current.current) setError(true)
    } finally {
      lock.current = false
      if (current.current) setBusy(false)
    }
  }
  if (!left) return <Muted>{t('wallet.ended')}</Muted>
  if (!session) return <Muted>{t('wallet.noSession')}</Muted>
  return <Card>
    <Title>{t('wallet.title')}</Title>
    <AppText style={{fontWeight:'700',fontVariant:['tabular-nums']}}>{t('wallet.remaining')} {left}</AppText>
    <Button variant="primary" disabled={busy} title={t(session.link ? 'wallet.launch' : 'wallet.browser')}
      onPress={()=>void launch()}/>
    {session.link && <Button disabled={busy} title={t('wallet.browser')} onPress={()=>void launch(true)}/>}
    {error && <AppText accessibilityRole="alert">{t('wallet.cannotOpen')}</AppText>}
    <Button disabled={checking || busy} title={checking ? t('checking') : t('wallet.paid')} onPress={recheck}/>
    <Muted>{t('wallet.verify')}</Muted>
    {session.qr && !broken ? <>
      <Muted>{t('wallet.another')}</Muted>
      <View style={{width:'100%',maxWidth:300,aspectRatio:1,alignSelf:'center',backgroundColor:'white',borderRadius:12}}>
        <Image accessibilityLabel={t('wallet.image')} source={{uri:session.qr}} resizeMode="contain"
          fadeDuration={0} style={{width:'100%',height:'100%'}} onError={()=>setBroken(true)}/>
      </View>
      <Muted>{t('wallet.open')} {t('wallet.scan')}</Muted>
    </> : <Muted>{t('wallet.noQr')}</Muted>}
  </Card>
}
