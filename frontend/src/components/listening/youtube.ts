export type Player = { destroy():void; seekTo(time:number,allow:boolean):void; playVideo():void; pauseVideo():void; getCurrentTime():number; getDuration():number; getAvailablePlaybackRates():number[]; setPlaybackRate(rate:number):void; getPlaybackRate():number }
type Youtube = { Player:new (element:HTMLElement,options:object)=>Player }
declare global { interface Window { YT?:Youtube; onYouTubeIframeAPIReady?:()=>void } }
let pending:Promise<Youtube>|undefined
export function loadYoutube():Promise<Youtube> {
 if(window.YT?.Player)return Promise.resolve(window.YT)
 if(pending)return pending
 pending=new Promise<Youtube>((resolve,reject)=>{
  const previous=window.onYouTubeIframeAPIReady
  const script=document.createElement('script')
  const cleanup=()=>{window.clearTimeout(timeout);if(window.onYouTubeIframeAPIReady===ready)window.onYouTubeIframeAPIReady=previous}
  const fail=()=>{cleanup();script.remove();reject(new Error('youtube_unavailable'))}
  const ready=()=>{try{previous?.()}finally{cleanup();if(window.YT?.Player)resolve(window.YT);else reject(new Error('youtube_unavailable'))}}
  const timeout=window.setTimeout(fail,15000)
  window.onYouTubeIframeAPIReady=ready
  script.src='https://www.youtube.com/iframe_api';script.async=true;script.onerror=fail;document.head.append(script)
 }).catch(error=>{pending=undefined;throw error})
 return pending
}

export function mountYoutubeFrame(container:HTMLElement,id:string,title:string):HTMLIFrameElement {
 const frame=document.createElement('iframe')
 frame.src=`https://www.youtube-nocookie.com/embed/${id}?enablejsapi=1&playsinline=1&origin=${encodeURIComponent(window.location.origin)}`
 frame.title=title;frame.className='h-full min-h-[200px] w-full';frame.referrerPolicy='strict-origin-when-cross-origin'
 frame.allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';frame.allowFullscreen=true
 container.replaceChildren(frame)
 return frame
}
