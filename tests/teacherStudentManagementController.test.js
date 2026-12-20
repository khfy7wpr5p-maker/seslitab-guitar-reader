import assert from 'node:assert/strict'
import test from 'node:test'
import { createTeacherStudentManagementController } from '../src/services/teacherStudentManagementController.js'

async function loadFactory() {
  const module = await import(
    '../src/services/teacherStudentManagementController.js'
  ).catch(() => null)
  assert.equal(
    typeof module?.createTeacherStudentManagementController,
    'function',
    'teacher student management controller factory must exist',
  )
  return module.createTeacherStudentManagementController
}

function invitedRow(overrides = {}) {
  return Object.freeze({
    managementId: 'invite-a',
    studentId: null,
    displayNameOrNickname: 'Ayşe',
    state: 'INVITED',
    invitationStatus: 'PENDING',
    presenceState: 'UNKNOWN',
    lastOnlineAt: null,
    lastSessionAt: null,
    totalSessions: 0,
    ...overrides,
  })
}

test('controller keeps the one-time invitation link out of its view model and clears it after copy', async () => {
  const createController = await loadFactory()
  const copied = []
  const calls = []
  let rows = []

  const controller = createController({
    apiClient: {
      async createInvitation(input) {
        calls.push(['create', input])
        rows = [invitedRow()]
        return Object.freeze({
          inviteId: 'invite-a',
          displayNameOrNickname: 'Ayşe',
          email: 'ayse@example.test',
          expiresAt: '2026-10-15T00:00:00.000Z',
          state: 'INVITED',
          invitationLink:
            'https://student.example.test/#/invite/RAW_SECRET_TOKEN',
        })
      },
      async listStudents() {
        calls.push(['list'])
        return rows
      },
      async revokeInvitation() {
        throw new Error('unused')
      },
    },
    clipboard: {
      async writeText(value) {
        copied.push(value)
      },
    },
  })

  await controller.createInvitation({
    email: 'ayse@example.test',
    displayNameOrNickname: 'Ayşe',
  })

  const ready = controller.getViewModel()
  assert.equal(ready.invitationLinkReady, true)
  assert.equal(ready.rows.length, 1)
  assert.equal(ready.rows[0].presenceState, 'UNKNOWN')
  assert.doesNotMatch(
    JSON.stringify(ready),
    /RAW_SECRET_TOKEN|student\.example\.test/,
  )

  await controller.copyInvitationLink()
  assert.deepEqual(copied, [
    'https://student.example.test/#/invite/RAW_SECRET_TOKEN',
  ])
  assert.equal(
    controller.getViewModel().invitationLinkReady,
    false,
  )

  assert.deepEqual(calls[0], [
    'create',
    {
      email: 'ayse@example.test',
      displayNameOrNickname: 'Ayşe',
    },
  ])
  assert.deepEqual(calls[1], ['list'])
})

test('failed clipboard copy keeps the one-time invitation link available for retry without exposing it', async () => {
  const createController = await loadFactory()
  let copyAttempts = 0

  const controller = createController({
    apiClient: {
      async createInvitation() {
        return {
          inviteId: 'invite-a',
          invitationLink: 'https://student.example.test/#/invite/RAW_SECRET_TOKEN',
        }
      },
      async listStudents() {
        return [invitedRow()]
      },
      async revokeInvitation() {
        throw new Error('unused')
      },
    },
    clipboard: {
      async writeText() {
        copyAttempts += 1
        throw new Error('clipboard denied')
      },
    },
  })

  await controller.createInvitation({
    email: 'ayse@example.test',
    displayNameOrNickname: 'Ayşe',
  })

  await assert.rejects(
    controller.copyInvitationLink(),
    /copy unavailable/i,
  )
  assert.equal(copyAttempts, 1)
  assert.equal(
    controller.getViewModel().invitationLinkReady,
    true,
  )
  assert.doesNotMatch(
    JSON.stringify(controller.getViewModel()),
    /RAW_SECRET_TOKEN/,
  )
})

test('controller revokes only a known pending invitation then refreshes the management rows', async () => {
  const createController = await loadFactory()
  const revoked = []
  let rows = [invitedRow()]

  const controller = createController({
    apiClient: {
      async createInvitation() {
        throw new Error('unused')
      },
      async listStudents() {
        return rows
      },
      async revokeInvitation(inviteId) {
        revoked.push(inviteId)
        rows = [
          invitedRow({
            state: 'INACTIVE',
            invitationStatus: 'REVOKED',
          }),
        ]
        return { inviteId, status: 'REVOKED' }
      },
    },
    clipboard: { async writeText() {} },
  })

  await controller.refresh()
  await controller.revokeInvitation('invite-a')
  assert.deepEqual(revoked, ['invite-a'])
  assert.equal(
    controller.getViewModel().rows[0].invitationStatus,
    'REVOKED',
  )

  await assert.rejects(
    controller.revokeInvitation('invite-a'),
    /pending invitation/i,
  )
})

function accessFixture() {
  const state = {
    rows: [invitedRow(), invitedRow({
      managementId: 'active-a', studentId: 'student-a',
      state: 'ACTIVE', invitationStatus: 'ACCEPTED',
    })],
    copied: [],
    revoked: [],
  }
  state.controller = createTeacherStudentManagementController({
    apiClient: state.client = {
      async listStudents() {
        if (state.offline) throw new Error('offline')
        return state.rows
      },
      async createInvitation() {
        return { inviteId: 'invite-a', invitationLink: 'https://student.example.test/#/invite/SECRET' }
      },
      async revokeInvitation(id) {
        state.revoked.push(id)
      },
    },
    clipboard: {
      async writeText(value) {
        state.copied.push(value)
        await state.wait
      },
    },
  })
  return state
}

test('active access is a public link only and does not consume the pending invitation', async () => {
  const { controller, copied } = accessFixture()
  await controller.createInvitation()
  await controller.copyStudentAppLink('active-a')
  assert.deepEqual(copied, ['https://st-student-app.onrender.com/'])
  for (const id of ['invite-a', 'outside']) {
    await assert.rejects(controller.copyStudentAppLink(id))
  }
  assert.equal(controller.getViewModel().invitationManagementId, 'invite-a')
  await assert.rejects(controller.copyInvitationLink('active-a'))
  await controller.copyInvitationLink('invite-a')
  assert.equal(copied.length, 2)
  assert.match(copied[1], /invite\/SECRET$/)
  assert.doesNotMatch(JSON.stringify(controller.getViewModel()), /SECRET/)
})

test('revoked, missing and accepted invitations cannot be copied after a refresh', async () => {
  for (const rows of [[], [invitedRow({ invitationStatus: 'REVOKED' })],
    [invitedRow({ state: 'ACTIVE', invitationStatus: 'ACCEPTED' })]]) {
    const state = accessFixture()
    await state.controller.createInvitation()
    state.rows = rows
    await state.controller.refresh()
    assert.equal(state.controller.getViewModel().invitationLinkReady, false)
    await assert.rejects(state.controller.copyInvitationLink('invite-a'))
    assert.deepEqual(state.copied, [])
  }
})

test('a successful revoke clears the link even if the list refresh fails', async () => {
  const state = accessFixture()
  await state.controller.createInvitation()
  state.offline = true
  await assert.rejects(state.controller.revokeInvitation('invite-a'))
  state.offline = false
  await state.controller.refresh()
  await assert.rejects(state.controller.copyInvitationLink('invite-a'))
  assert.deepEqual(state.copied, [])
})

test('a second click cannot copy the same invitation while the clipboard is busy', async () => {
  const state = accessFixture()
  await state.controller.createInvitation()
  const pending = Promise.withResolvers()
  state.wait = pending.promise
  const first = state.controller.copyInvitationLink('invite-a')
  const second = state.controller.copyInvitationLink('invite-a')
  pending.resolve()
  await first
  await assert.rejects(second)
  assert.equal(state.copied.length, 1)
})

test('renewal is scoped to eligible rows and never revokes then creates on failure', async () => {
  const state = accessFixture()
  const calls = []
  state.client.renewInvitation = async (id, revision) => {
    calls.push([id, revision])
    if (calls.length === 1) throw Object.assign(new Error('failed'), { code: 'CONFLICT' })
    state.rows = [invitedRow({ invitationRevision: 1 })]
    return { inviteId: id, revision: 1, invitationLink: 'https://student.example.test/#/invite/NEW' }
  }
  state.rows = [invitedRow({ invitationRevision: 0 }), state.rows[1]]
  await state.controller.createInvitation()
  for (const id of ['active-a', 'outside']) await assert.rejects(state.controller.renewInvitation(id))
  await assert.rejects(state.controller.renewInvitation('invite-a'))
  assert.equal(state.controller.getViewModel().invitationLinkReady, false)
  await state.controller.refresh()
  await state.controller.renewInvitation('invite-a')
  assert.deepEqual(calls, [['invite-a', 0], ['invite-a', 0]])
  assert.deepEqual(state.revoked, [])
  await state.controller.copyInvitationLink('invite-a')
  assert.deepEqual(state.copied, ['https://student.example.test/#/invite/NEW'])
})
