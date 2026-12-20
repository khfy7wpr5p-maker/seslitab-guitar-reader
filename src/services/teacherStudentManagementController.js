function requiredMethods(value, methods, label) {
  for (const method of methods) {
    if (typeof value?.[method] !== 'function') {
      throw new TypeError(
        `${label} must provide ${method}().`,
      )
    }
  }
  return value
}

function boundedRows(value) {
  if (!Array.isArray(value)) {
    throw new TypeError(
      'student management rows must be an array.',
    )
  }
  return Object.freeze([...value])
}

function requiredText(value, label, maxLength = 2048) {
  if (typeof value !== 'string') {
    throw new TypeError(`${label} must be a non-empty string.`)
  }
  const normalized = value.trim()
  if (
    normalized.length === 0 ||
    normalized.length > maxLength
  ) {
    throw new TypeError(`${label} must be a bounded non-empty string.`)
  }
  return normalized
}

function publicErrorCode(error) {
  const code = error?.code
  return typeof code === 'string' && code.length <= 64
    ? code
    : 'SERVICE_UNAVAILABLE'
}

export function createTeacherStudentManagementController({
  apiClient,
  clipboard = globalThis.navigator?.clipboard,
} = {}) {
  const client = requiredMethods(
    apiClient,
    [
      'createInvitation',
      'listStudents',
      'revokeInvitation',
    ],
    'apiClient',
  )
  const trustedClipboard = requiredMethods(
    clipboard,
    ['writeText'],
    'clipboard',
  )

  let rows = Object.freeze([])
  let loading = false
  let errorCode = null
  let pending = null
  let busy = false

  function getViewModel() {
    return Object.freeze({
      rows, loading, errorCode,
      invitationLinkReady: pending !== null && !busy && isPending(listed(pending.id)),
      invitationManagementId: pending?.id ?? null,
    })
  }

  function listed(id) {
    const matches = rows.filter(row => row?.managementId === id)
    return matches.length === 1 ? matches[0] : null
  }

  async function exclusive(operation) {
    if (busy) throw new Error('Student management is busy.')
    busy = true
    try {
      await operation()
    } finally {
      busy = false
    }
    return getViewModel()
  }

  async function loadRows() {
    loading = true
    errorCode = null
    try {
      rows = boundedRows(await client.listStudents())
      if (pending) {
        const row = listed(pending.id)
        if (!isPending(row) || (row.invitationRevision ?? 0) !== pending.revision) pending = null
      }
    } catch (error) {
      rows = Object.freeze([])
      errorCode = publicErrorCode(error)
      throw error
    } finally {
      loading = false
    }
  }

  function refresh() {
    return exclusive(loadRows)
  }

  function remember(result, revision) {
    pending = {
      id: requiredText(result?.inviteId, 'inviteId', 160),
      link: requiredText(result?.invitationLink, 'invitationLink', 4096),
      revision,
    }
  }

  function changeInvitation(operation) {
    return exclusive(async () => {
      errorCode = null
      try {
        await operation()
        await loadRows()
      } catch (error) {
        errorCode = publicErrorCode(error)
        throw error
      }
    })
  }

  function createInvitation({ email, displayNameOrNickname } = {}) {
    return changeInvitation(async () => {
      const result = await client.createInvitation({ email, displayNameOrNickname })
      remember(result, 0)
    })
  }

  function renewInvitation(id) {
    return changeInvitation(async () => {
      const row = listed(id)
      if (!canRenew(row)) throw new Error('Invitation renewal unavailable.')
      if (pending?.id === id) pending = null
      const result = await client.renewInvitation(id, row.invitationRevision)
      if (result?.inviteId !== id || result.revision !== row.invitationRevision + 1) {
        throw new Error('Unexpected renewal result.')
      }
      remember(result, result.revision)
    })
  }

  function copyInvitationLink(id = pending?.id) {
    return exclusive(async () => {
      if (!pending || pending.id !== id || !isPending(listed(id))) {
        throw new Error('Invitation copy unavailable.')
      }
      try {
        await trustedClipboard.writeText(pending.link)
      } catch {
        throw new Error('Invitation copy unavailable.')
      }
      pending = null
    })
  }

  function copyStudentAppLink(id) {
    return exclusive(async () => {
      if (!isActiveStudent(listed(id))) throw new Error('Student access unavailable.')
      await trustedClipboard.writeText(STUDENT_APP_URL)
    })
  }

  function revokeInvitation(id) {
    return changeInvitation(async () => {
      const row = listed(id)
      if (!isPending(row)) throw new Error('Pending invitation is not available.')
      await client.revokeInvitation(id, row.invitationRevision)
      if (pending?.id === id) pending = null
    })
  }

  return Object.freeze({
    refresh, createInvitation, renewInvitation, copyInvitationLink,
    copyStudentAppLink, revokeInvitation, getViewModel,
  })
}

export const STUDENT_APP_URL = 'https://st-student-app.onrender.com/'

export function isPending(row) {
  return row?.state === 'INVITED' && row.invitationStatus === 'PENDING' && !row.studentId
}

export function canRenew(row) {
  return Number.isSafeInteger(row?.invitationRevision) && row.invitationRevision >= 0 &&
    (isPending(row) || (row.state === 'INACTIVE' && row.invitationStatus === 'EXPIRED' && !row.studentId))
}

export function isActiveStudent(row) {
  return row?.state === 'ACTIVE' && row.invitationStatus === 'ACCEPTED' && Boolean(row.studentId)
}
