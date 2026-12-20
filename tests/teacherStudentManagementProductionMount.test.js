import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createFakeDocument,
} from './support/fakeTeacherPoolDom.js'

async function loadMount() {
  const module = await import(
    '../src/teacherStudentManagementProductionMount.js'
  ).catch(() => null)
  assert.equal(
    typeof module?.mountTeacherStudentManagementProduction,
    'function',
    'student management production mount must exist',
  )
  return module.mountTeacherStudentManagementProduction
}

function visibleText(node) {
  if (!node) return ''
  return [
    node.textContent,
    ...node.children.map(visibleText),
  ].join(' ')
}

function jsonResponse(status, body) {
  return Object.freeze({
    ok: status >= 200 && status < 300,
    status,
    async json() { return body },
  })
}

test('production mount fails closed without Account Service configuration and performs no network call', async () => {
  const mount = await loadMount()
  const root = createFakeDocument()
  const host = root.createElement('div')
  let fetchCalls = 0

  const handle = mount({
    root,
    host,
    baseUrl: '',
    async getIdToken() {
      throw new Error('must not request token')
    },
    async fetchImpl() {
      fetchCalls += 1
      throw new Error('must not fetch')
    },
    clipboard: { async writeText() {} },
  })

  assert.equal(handle.ok, false)
  assert.equal(
    handle.reason,
    'account-service-config-unavailable',
  )
  assert.equal(fetchCalls, 0)
  assert.match(
    visibleText(host),
    /Öğrenci yönetimi servisi yapılandırılmadı/,
  )

  handle.destroy()
  assert.equal(host.children.length, 0)
})

test('production mount loads teacher student-management rows with a fresh Firebase bearer token and no client authority IDs', async () => {
  const mount = await loadMount()
  const root = createFakeDocument()
  const host = root.createElement('div')
  const calls = []
  let tokenCalls = 0

  const handle = mount({
    root,
    host,
    baseUrl:
      'https://accounts.example.test/api/student-accounts/v1',
    async getIdToken() {
      tokenCalls += 1
      return `teacher-token-${tokenCalls}`
    },
    async fetchImpl(url, init) {
      calls.push({ url, init })
      return jsonResponse(200, {
        students: [{
          managementId: 'relationship-a',
          studentId: 'student-a',
          displayNameOrNickname: 'Ayşe',
          state: 'ACTIVE',
          invitationStatus: 'ACCEPTED',
          presenceState: 'ONLINE',
          lastOnlineAt: '2026-10-08T08:00:00.000Z',
          lastSessionAt: '2026-10-08T07:30:00.000Z',
          totalSessions: 7,
        }],
      })
    },
    clipboard: { async writeText() {} },
  })

  assert.equal(handle.ok, true)
  await handle.ready

  assert.equal(calls.length, 1)
  assert.equal(calls[0].init.method, 'GET')
  assert.equal(
    calls[0].init.headers.Authorization,
    'Bearer teacher-token-1',
  )
  assert.equal(calls[0].init.body, undefined)
  assert.doesNotMatch(
    JSON.stringify(calls[0]),
    /teacherId|studentId/i,
  )
  assert.match(visibleText(host), /Ayşe/)
  assert.match(visibleText(host), /Aktif/)
  assert.match(visibleText(host), /Çevrimiçi/)

  handle.destroy()
  assert.equal(host.children.length, 0)
})

test('student access controls stay on the correct row and never send account or assignment requests', async () => {
  const mount = await loadMount()
  const root = createFakeDocument()
  const host = root.createElement('div')
  const copied = []
  const calls = []
  const students = [
    { managementId: 'one', state: 'INVITED', invitationStatus: 'PENDING' },
    { managementId: 'two', state: 'ACTIVE', invitationStatus: 'ACCEPTED', studentId: 'student' },
    { managementId: 'three', state: 'INACTIVE', invitationStatus: 'REVOKED' },
  ]
  const handle = mount({
    root, host, baseUrl: 'https://accounts.example.test',
    async getIdToken() { return 'test' },
    async fetchImpl(url, init) {
      calls.push(init.method)
      return jsonResponse(200, { students })
    },
    clipboard: { async writeText(text) { copied.push(text) } },
  })
  await handle.ready
  const [pending, active, inactive] = host.querySelectorAll('.teacher-student-management__row')
  const button = (node, name) => node.querySelectorAll('button').find(b => b.textContent === name)
  const label = 'Giriş Bağlantısını Kopyala'
  assert.equal(button(pending, label), undefined)
  assert.equal(button(inactive, label), undefined)
  assert.equal(button(active, 'Daveti İptal Et'), undefined)
  await active.querySelector('button').dispatchEventAsync({ type: 'click' })
  assert.match(visibleText(active), /Şifremi unuttum/)
  await button(active, label).dispatchEventAsync({ type: 'click' })
  assert.deepEqual(copied, ['https://st-student-app.onrender.com/'])
  assert.match(visibleText(active), /Giriş bağlantısı kopyalandı/)
  assert.deepEqual(calls, ['GET'])
  handle.destroy()
  await button(active, label).dispatchEventAsync({ type: 'click' })
  assert.equal(copied.length, 1)
})

test('renewal confirms invalidation, uses the displayed revision once and reveals only a row-scoped copy action', async () => {
  const mount = await loadMount()
  const root = createFakeDocument()
  const host = root.createElement('div')
  const copied = []
  const calls = []
  let revision = 0
  const handle = mount({
    root, host, baseUrl: 'https://accounts.example.test',
    async getIdToken() { return 'test' },
    async fetchImpl(url, init) {
      calls.push([url, init.method, init.body])
      if (init.method === 'POST') {
        revision++
        return jsonResponse(200, {
          inviteId: 'one', revision, invitationLink: 'https://student.example/#/invite/NEW',
        })
      }
      return jsonResponse(200, { students: [
        { managementId: 'one', state: revision ? 'INVITED' : 'INACTIVE',
          invitationStatus: revision ? 'PENDING' : 'EXPIRED', invitationRevision: revision },
        { managementId: 'two', state: 'INVITED', invitationStatus: 'PENDING' },
      ] })
    },
    clipboard: { async writeText(text) { copied.push(text) } },
  })
  await handle.ready
  const rows = () => host.querySelectorAll('.teacher-student-management__row')
  const button = (node, name) => node.querySelectorAll('button').find(b => b.textContent === name)
  const click = node => node.dispatchEventAsync({ type: 'click' })
  await click(rows()[0].querySelector('button'))
  assert.equal(button(rows()[1], 'Daveti Yenile'), undefined)
  await click(button(rows()[0], 'Daveti Yenile'))
  await click(button(rows()[0], 'Vazgeç'))
  assert.equal(calls.length, 1)
  await click(button(rows()[0], 'Daveti Yenile'))
  const confirm = button(rows()[0], 'Yeni Bağlantı Oluştur')
  await Promise.all([click(confirm), click(confirm)])
  assert.equal(calls.length, 3)
  assert.deepEqual(calls[1], ['https://accounts.example.test/teacher/invitations/one/renew', 'POST', '{"revision":0}'])
  assert.equal(button(rows()[1], 'Bağlantıyı Kopyala'), undefined)
  assert.doesNotMatch(visibleText(host), /#\/invite\//)
  await click(button(rows()[0], 'Bağlantıyı Kopyala'))
  assert.deepEqual(copied, ['https://student.example/#/invite/NEW'])
  assert.equal(button(host, 'Bağlantıyı Kopyala'), undefined)
  handle.destroy()
})
