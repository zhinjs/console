import test from 'node:test'
import assert from 'node:assert/strict'
import { isReadDenied, readErrorSummary, readFailureKind, shouldShowMissingEnv } from '../console-ui/src/utils/read-error.mjs'
test('HTTP and RPC permission errors identify missing authority rather than connection problems',()=>{
 for(const error of ['HTTP 403','Demo RPC forbidden: env:list']) assert.match(readErrorSummary(error,'配置'),/当前身份无权读取配置/)
 assert.doesNotMatch(readErrorSummary('EISDIR','配置'),/无权/)
})
test('unknown and failed env reads never claim missing file or automatic creation',()=>{
 for(const state of [{loaded:false,exists:false,dirty:false,readFailed:true},{loaded:true,exists:undefined,dirty:false,readFailed:false},{loaded:true,exists:false,dirty:false,readFailed:true}]) assert.equal(shouldShowMissingEnv(state),false)
 assert.equal(shouldShowMissingEnv({loaded:true,exists:false,dirty:false,readFailed:false}),true)
})
test('a failed request is denied by its HTTP status or Host code, not by its words',()=>{
 const failure=(message,details)=>Object.assign(new Error(message),{code:'SERVER_ERROR',details})
 assert.match(readErrorSummary(failure('没有操作权限',{httpStatus:403}),'配置'),/当前身份无权读取配置/)
 assert.match(readErrorSummary(failure('没有操作权限',{serverCode:'forbidden'}),'配置'),/当前身份无权读取配置/)
 assert.equal(isReadDenied(failure("ENOENT: no such file, open '403.html'",{httpStatus:400})),false)
 assert.equal(isReadDenied(failure('无权读取',{httpStatus:400})),true,'a refusal sent with another status still counts')
 assert.match(readErrorSummary(failure('x',{httpStatus:503,serverCode:'instance_unavailable'}),'配置'),/由 Zhin 实例提供/)
})
test('a failed read keeps 重试 unless the identity may not read it',()=>{
 const failure=(message,details,code='SERVER_ERROR')=>Object.assign(new Error(message),{code,details})
 assert.equal(readFailureKind(failure('没有操作权限',{httpStatus:403})),'forbidden')
 assert.equal(readFailureKind(failure('Invalid or missing token',{httpStatus:401,serverCode:'unauthorized'})),'error')
 assert.equal(readFailureKind(failure('REST request failed',{httpStatus:403},'MESSAGE_ERROR')),'forbidden')
 assert.equal(readFailureKind(failure('REST request failed',{httpStatus:502},'MESSAGE_ERROR')),'error')
 assert.equal(readFailureKind(failure('REST request failed',{},'MESSAGE_ERROR')),'error')
})
