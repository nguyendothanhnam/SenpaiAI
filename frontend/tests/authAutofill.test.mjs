import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import React from 'react'
import * as jsx from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'

// Execute the actual form component with deterministic hooks and form adapters.
// This checks rendered input attributes and both tab event handlers.
test('login/register distinguish autofill and clear both forms on tab switches', () => {
  const state=[];let cursor=0;let resets=0
  const hooks={ useState:initial=>{const key=cursor++;if(!(key in state))state[key]=typeof initial==='function'?initial():initial;return[state[key],value=>{state[key]=value}]} }
  const form=()=>({register:name=>({name}),reset:()=>resets++,handleSubmit:fn=>fn,formState:{errors:{}}})
  const icon=()=>null
  const deps={react:{...React,...hooks},'react/jsx-runtime':jsx,'react-router-dom':{useNavigate:()=>()=>{}},'react-hook-form':{useForm:form},'lucide-react':{Eye:icon,EyeOff:icon,Loader2:icon},'framer-motion':{AnimatePresence:React.Fragment,motion:{form:'form'}},'../services/auth':{useAuth:()=>({login:async()=>{},register:async()=>{}})},'../utils/helpers':{isValidEmail:()=>true,isValidPassword:()=>true,isValidUsername:()=>true},'react-hot-toast':{default:{success:()=>{},error:()=>{}}},'react-i18next':{useTranslation:()=>({t:key=>key})},'../components/LanguageSwitcher':{default:()=>null},'../utils/getErrorMessage':{getErrorMessage:()=>''}}
  const exports={}
  for(const dependency of Object.values(deps)) if(dependency.default && Object.isExtensible(dependency)) dependency.__esModule=true
  deps['framer-motion'].AnimatePresence=({children})=>children
  const source=readFileSync(new URL('../src/pages/Login.tsx',import.meta.url),'utf8')
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText,{exports,require:name=>{assert.ok(name in deps,name);return deps[name]},sessionStorage:{getItem:()=>null}})
  const render=()=>{cursor=0;return exports.default({})}
  const find=(node,label)=>{
    if(!React.isValidElement(node))return null
    if(node.type==='button'&&node.props.children===label)return node
    for(const child of React.Children.toArray(node.props.children)){const result=find(child,label);if(result)return result}
    return null
  }
  let tree=render();let html=renderToStaticMarkup(tree)
  assert.match(html,/id="login-email"[^>]*autoComplete="username"/i)
  assert.match(html,/id="login-password"[^>]*autoComplete="current-password"/i)
  find(tree,'signUpTab').props.onClick()
  tree=render();html=renderToStaticMarkup(tree)
  assert.match(html,/id="register-username"[^>]*autoComplete="username"/i)
  assert.match(html,/id="register-email"[^>]*autoComplete="email"/i)
  assert.equal((html.match(/autoComplete="new-password"/gi)||[]).length,2)
  assert.ok(!html.includes('current-password'))
  assert.equal(resets,2)
  find(tree,'signInTab').props.onClick();render()
  assert.equal(resets,4)
})
