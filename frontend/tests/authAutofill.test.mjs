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
test('learner tabs reset autofill and admin sign-in submits only once to the dedicated handler', async () => {
  const state=[];let cursor=0;let resets=0
  const hooks={ useState:initial=>{const key=cursor++;if(!(key in state))state[key]=typeof initial==='function'?initial():initial;return[state[key],value=>{state[key]=value}]} }
  hooks.useRef = initial => ({current: initial})
  const form=()=>({register:name=>({name}),reset:()=>resets++,handleSubmit:fn=>fn,formState:{errors:{}}})
  const icon=()=>null
  const deps={react:{...React,...hooks},'react/jsx-runtime':jsx,'react-router-dom':{useNavigate:()=>()=>{}},'react-hook-form':{useForm:form},'lucide-react':{Eye:icon,EyeOff:icon,Loader2:icon},'framer-motion':{AnimatePresence:React.Fragment,motion:{form:'form'}},'../services/auth':{useAuth:()=>({login:async()=>{},register:async()=>{}})},'../utils/helpers':{isValidEmail:()=>true,isValidPassword:()=>true,isValidUsername:()=>true},'react-hot-toast':{default:{success:()=>{},error:()=>{}}},'react-i18next':{useTranslation:()=>({t:key=>key})},'../components/LanguageSwitcher':{default:()=>null},'../utils/getErrorMessage':{getErrorMessage:()=>''}}
  const exports={}
  for(const dependency of Object.values(deps)) if(dependency.default && Object.isExtensible(dependency)) dependency.__esModule=true
  deps['framer-motion'].AnimatePresence=({children})=>children
  deps['../services/api'] = { api: { post: async () => assert.fail('Unexpected change request') } }
  const source=readFileSync(new URL('../src/pages/Login.tsx',import.meta.url),'utf8')
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText,{exports,require:name=>{assert.ok(name in deps,name);return deps[name]},sessionStorage:{getItem:()=>null}})
  const render=(props={})=>{cursor=0;return exports.default(props)}
  const find=(node,label)=>{
    if(!React.isValidElement(node))return null
    if(label==='login-form' && node.props.onSubmit)return node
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

  deps['../services/auth'].useAuth = () => ({ login: async () => {
    throw { response: { data: { detail: 'password_change_required' } } }
  } })
  tree = render()
  await find(tree,'login-form').props.onSubmit({email:'new@example.com',password:'temporary'})
  html = renderToStaticMarkup(render())
  assert.match(html,/name="newPassword"/)
  assert.match(html,/name="repeatPassword"/)
  find(render(),'signUpTab').props.onClick()
  find(render(),'signInTab').props.onClick()
  const passwords = []
  deps['../services/auth'].useAuth = () => ({ login: () => assert.fail('Learner login called') })
  const adminTree = render({ admin: { email: 'admin@senpai.com', signIn: async password => passwords.push(password) } })
  const submit = find(adminTree, 'login-form').props.onSubmit
  const data = { email: 'learner@example.com', password: 'test-only' }
  await Promise.all([submit(data), submit(data)])
  assert.deepEqual(passwords, ['test-only'])
})
