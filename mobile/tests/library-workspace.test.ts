import assert from 'node:assert/strict'
import test from 'node:test'
import { libraryRequestParams, validateDocument, emptyDocument, nextPageOffset } from '../src/features/library/logic'
import type { LibraryFilters } from '../src/api/types'

test('library modes, tags and all four sort orders reach API params and keep scope', () => {
  const filters:LibraryFilters={query:'日本語',document_type:'grammar',jlpt_level:'N5',scope:'mine',language:'vi',tag:' Ôn thi '}
  for(const mode of ['title','content','semantic'] as const) for(const sort of ['newest','oldest','alphabetical','alphabetical_desc'] as const){
    const params=libraryRequestParams({...filters,mode,sort},24,12)
    assert.equal(params.mode,mode);assert.equal(params.sort,sort);assert.equal(params.scope,'mine');assert.equal(params.tag,'Ôn thi');assert.equal(params.offset,24)
  }
})
test('personal tags enforce limits before saving and pagination uses server totals',()=>{
  const form={...emptyDocument,title:'Notes',content:'日本語'}
  assert.equal(validateDocument({...form,tags:'Ôn thi, Công việc'}).tags,undefined)
  assert.ok(validateDocument({...form,tags:'a'.repeat(41)}).tags)
  assert.ok(validateDocument({...form,tags:Array.from({length:11},(_,n)=>`tag${n}`).join(',')}).tags)
  assert.equal(nextPageOffset({items:[],offset:31,limit:24,total:31}),undefined)
})
