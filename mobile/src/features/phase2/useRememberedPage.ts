import {useEffect,useState} from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
export function useRememberedPage(userId?:number) {
 const key=`grammar-patterns-page:${userId || 'guest'}`
 const [page,setPage]=useState(1),[size,setSize]=useState(15),[loaded,setLoaded]=useState('')
 useEffect(()=>{let alive=true;setLoaded('');void AsyncStorage.getItem(key).then(raw=>{
  if(!alive)return
  try {const value=JSON.parse(raw||'{}');setPage(Number.isInteger(value.page)&&value.page>0?value.page:1);setSize([10,15,20].includes(value.size)?value.size:15)}catch{setPage(1);setSize(15)}
 }).catch(()=>undefined).finally(()=>{if(alive)setLoaded(key)});return()=>{alive=false}},[key])
 useEffect(()=>{if(loaded===key)void AsyncStorage.setItem(key,JSON.stringify({page,size})).catch(()=>undefined)},[loaded,key,page,size])
 return {page,setPage,size,setSize}
}
