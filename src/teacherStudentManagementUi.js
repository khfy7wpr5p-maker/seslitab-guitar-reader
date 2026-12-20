import {
  canRenew, isActiveStudent, isPending, STUDENT_APP_URL,
} from './services/teacherStudentManagementController.js'

if (typeof globalThis.document !== 'undefined') {
  void import('./teacherStudentManagementUi.css')
}

let managementMountSequence = 0

function requiredController(controller) {
  for (const method of [
    'getViewModel',
    'refresh',
    'createInvitation',
    'copyInvitationLink',
    'revokeInvitation',
  ]) {
    if (typeof controller?.[method] !== 'function') {
      throw new TypeError(
        `controller must provide ${method}().`,
      )
    }
  }
  return controller
}

function textNode(root, tag, text, className = '') {
  const node = root.createElement(tag)
  node.textContent = text
  node.className = className
  return node
}

function metadataText(value) {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : '—'
}

const statusNames = new Map(Object.entries({
  ACTIVE: 'Aktif', INVITED: 'Davet bekliyor', ACTIVATING: 'Etkinleştiriliyor', INACTIVE: 'Pasif',
  PENDING: 'Bekliyor', ACCEPTED: 'Kabul edildi', EXPIRED: 'Süresi doldu', REVOKED: 'İptal edildi',
  ONLINE: 'Çevrimiçi', OFFLINE: 'Çevrimdışı', UNKNOWN: 'Bilinmiyor',
}))

function statusName(value) {
  return statusNames.get(value) ?? 'Bilinmiyor'
}

function studentSummary(row) {
  const name = metadataText(row?.displayNameOrNickname)
  if (row?.state === 'ACTIVE') return `${name} · Aktif · ${statusName(row.presenceState)}`
  if (row?.invitationStatus === 'EXPIRED') return `${name} · Davetin süresi doldu`
  if (row?.invitationStatus === 'REVOKED') return `${name} · Davet iptal edildi`
  return `${name} · ${statusName(row?.state)}`
}

function safeRows(viewModel) {
  return Array.isArray(viewModel?.rows)
    ? viewModel.rows
    : []
}

function toggleDisclosure(button, panel) {
  const expanded = button.getAttribute('aria-expanded') === 'true'
  const nextExpanded = !expanded
  button.setAttribute('aria-expanded', String(nextExpanded))
  panel.hidden = !nextExpanded
}

export function mountTeacherStudentManagementUi({
  root = globalThis.document,
  host,
  controller,
} = {}) {
  if (!root || typeof root.createElement !== 'function') {
    throw new TypeError('root must provide createElement().')
  }
  if (!host || typeof host.replaceChildren !== 'function') {
    throw new TypeError('host must provide replaceChildren().')
  }

  const trustedController = requiredController(controller)
  const mountId = ++managementMountSequence
  let destroyed = false

  function render(message = '', expandedManagementId = null) {
    if (destroyed) return

    const viewModel = trustedController.getViewModel()
    const rows = safeRows(viewModel)
    const section = root.createElement('section')
    section.className = 'teacher-student-management'
    section.setAttribute(
      'aria-label',
      'Öğrenci Yönetimi',
    )

    section.appendChild(
      textNode(root, 'h2', `Öğrenci Yönetimi · ${rows.length}`),
    )
    section.appendChild(
      textNode(
        root,
        'p',
        'Giriş yardımı veya davet işlemleri için öğrencinin adına dokunun.',
        'teacher-student-management__intro',
      ),
    )

    const actions = root.createElement('div')
    actions.className = 'teacher-student-management__actions'

    const invitePanelId = `teacher-student-invite-panel-${mountId}`
    const inviteToggle = textNode(
      root,
      'button',
      '+ Öğrenci Davet Et',
      'btn btn-primary teacher-student-management__invite-toggle',
    )
    inviteToggle.type = 'button'
    inviteToggle.setAttribute('aria-expanded', 'false')
    inviteToggle.setAttribute('aria-controls', invitePanelId)
    actions.appendChild(inviteToggle)

    const refresh = textNode(
      root,
      'button',
      'Yenile',
      'btn btn-secondary',
    )
    refresh.type = 'button'
    refresh.addEventListener('click', async () => {
      if (destroyed || section.parentElement !== host) return
      try {
        await trustedController.refresh()
        render('Öğrenci listesi yenilendi.')
      } catch {
        render('Öğrenci listesi yenilenemedi.')
      }
    })
    actions.appendChild(refresh)

    section.appendChild(actions)

    const form = root.createElement('form')
    form.id = invitePanelId
    form.className = 'teacher-student-management__invite-form'
    form.hidden = true

    const emailLabel = textNode(
      root,
      'label',
      'Öğrenci e-postası',
    )
    const email = root.createElement('input')
    email.name = 'email'
    email.type = 'email'
    email.required = true
    email.setAttribute('autocomplete', 'email')
    emailLabel.appendChild(email)

    const nameLabel = textNode(
      root,
      'label',
      'Ad / takma ad',
    )
    const displayName = root.createElement('input')
    displayName.name = 'displayNameOrNickname'
    displayName.type = 'text'
    displayName.required = true
    displayName.setAttribute('autocomplete', 'name')
    nameLabel.appendChild(displayName)

    const submit = textNode(
      root,
      'button',
      'Davet Oluştur',
      'btn btn-primary',
    )
    submit.type = 'submit'

    form.appendChild(emailLabel)
    form.appendChild(nameLabel)
    form.appendChild(submit)

    inviteToggle.addEventListener('click', () => {
      toggleDisclosure(inviteToggle, form)
    })

    form.addEventListener('submit', async (event) => {
      event?.preventDefault?.()
      if (destroyed || section.parentElement !== host || submit.disabled) return
      submit.disabled = true
      try {
        await trustedController.createInvitation({
          email: email.value,
          displayNameOrNickname: displayName.value,
        })
        const id = trustedController.getViewModel().invitationManagementId
        render(id ? 'Davet bağlantısı hazır.' : 'Daveti kontrol etmek için listeyi yenileyin.', id)
      } catch {
        render('Davet oluşturulamadı. Listeyi yenileyip mevcut davetleri kontrol edin.')
      }
    })

    section.appendChild(form)

    const status = textNode(
      root,
      'p',
      message,
      'teacher-student-management__status',
    )
    status.setAttribute('role', 'status')
    status.setAttribute('aria-live', 'polite')
    section.appendChild(status)

    const list = root.createElement('div')
    list.className = 'teacher-student-management__list'

    function renderAccess(details, row) {
      const id = row.managementId
      const feedback = textNode(root, 'p', '')
      feedback.setAttribute('role', 'status')
      const stale = () => destroyed || section.parentElement !== host
      function action(parent, label, run) {
        const button = textNode(root, 'button', label, 'btn btn-secondary')
        button.type = 'button'
        button.addEventListener('click', async () => {
          if (stale() || button.disabled) return
          button.disabled = true
          try { await run() } finally { button.disabled = false }
        })
        parent.appendChild(button)
        return button
      }

      if (isActiveStudent(row)) {
        details.appendChild(textNode(root, 'p',
          'Yeni davet gerekmez. Öğrenci aynı e-postayla giriş yapabilir. Şifresini hatırlamıyorsa giriş ekranında “Şifremi unuttum” seçeneğini kullanabilir.'))
        action(details, 'Giriş Bağlantısını Kopyala', async () => {
          try {
            await trustedController.copyStudentAppLink(id)
            feedback.textContent = 'Giriş bağlantısı kopyalandı. Öğrencinizle paylaşabilirsiniz.'
          } catch {
            feedback.textContent = `Kopyalanamadı. Giriş adresi ${STUDENT_APP_URL}`
          }
        })
      }

      if (isPending(row) && viewModel.invitationLinkReady && viewModel.invitationManagementId === id) {
        action(details, 'Bağlantıyı Kopyala', async () => {
          try {
            await trustedController.copyInvitationLink(id)
            render('Davet bağlantısı kopyalandı.', id)
          } catch {
            feedback.textContent = 'Davet bağlantısı kopyalanamadı. Yeniden deneyin.'
          }
        })
      }

      if (canRenew(row)) {
        const panel = root.createElement('div')
        panel.className = 'teacher-student-management__confirm'
        panel.hidden = true
        panel.id = details.id + '-renew'
        const toggle = action(details, 'Daveti Yenile', () => {
          toggleDisclosure(toggle, panel)
          if (!panel.hidden) cancel.focus?.()
        })
        toggle.setAttribute('aria-expanded', 'false')
        toggle.setAttribute('aria-controls', panel.id)
        panel.appendChild(textNode(root, 'p',
          'Eski bağlantı geçersiz olacak. Yeni bağlantıyı kopyalayıp öğrenciyle paylaşın. Otomatik e-posta gönderilmez.'))
        const cancel = action(panel, 'Vazgeç', () => {
          toggleDisclosure(toggle, panel)
          toggle.focus?.()
        })
        action(panel, 'Yeni Bağlantı Oluştur', async () => {
          toggle.disabled = cancel.disabled = true
          feedback.textContent = 'Davet yenileniyor…'
          try {
            const next = await trustedController.renewInvitation(id)
            render(next.invitationLinkReady
              ? 'Davet yenilendi. Bağlantıyı kopyalayıp paylaşın.'
              : 'Davet durumu değişti. Listeyi kontrol edin.', id)
          } catch {
            render('Davet yenileme sonucu doğrulanamadı. Listeyi yenileyip kontrol edin.', id)
          }
        })
        details.appendChild(panel)
      }
      details.appendChild(feedback)
    }

    rows.forEach((row, index) => {
      const article = root.createElement('article')
      article.className = 'teacher-student-management__row'

      const detailsId = `teacher-student-details-${mountId}-${index}`
      const summary = textNode(
        root,
        'button',
        studentSummary(row),
        'teacher-student-management__row-summary',
      )
      summary.type = 'button'
      const isExpanded = expandedManagementId !== null
        && row?.managementId === expandedManagementId
      summary.setAttribute('aria-expanded', String(isExpanded))
      summary.setAttribute('aria-controls', detailsId)
      article.appendChild(summary)

      const details = root.createElement('div')
      details.id = detailsId
      details.className = 'teacher-student-management__row-details'
      details.hidden = !isExpanded
      details.appendChild(
        textNode(root, 'p', `Durum: ${statusName(row?.state)}`),
      )
      details.appendChild(
        textNode(
          root,
          'p',
          `Bağlantı: ${statusName(row?.presenceState)}`,
        ),
      )
      details.appendChild(
        textNode(
          root,
          'p',
          `${Number.isSafeInteger(row?.totalSessions) ? row.totalSessions : 0} oturum`,
        ),
      )
      details.appendChild(
        textNode(
          root,
          'p',
          `Son çevrimiçi: ${metadataText(row?.lastOnlineAt)}`,
        ),
      )
      details.appendChild(
        textNode(
          root,
          'p',
          `Son oturum: ${metadataText(row?.lastSessionAt)}`,
        ),
      )
      details.appendChild(
        textNode(
          root,
          'p',
          `Davet: ${statusName(row?.invitationStatus)}`,
        ),
      )

      if (row?.managementId) renderAccess(details, row)

      if (isPending(row)) {
        const revoke = textNode(
          root,
          'button',
          'Daveti İptal Et',
          'btn btn-secondary',
        )
        revoke.type = 'button'
        revoke.addEventListener('click', async () => {
          try {
            if (destroyed || section.parentElement !== host) return
            await trustedController.revokeInvitation(
              row.managementId,
            )
            render('Davet iptal edildi.', row.managementId)
          } catch {
            render('Davet iptal edilemedi.', row.managementId)
          }
        })
        details.appendChild(revoke)
      }

      summary.addEventListener('click', () => {
        toggleDisclosure(summary, details)
      })

      article.appendChild(details)
      list.appendChild(article)
    })

    if (rows.length === 0) {
      list.appendChild(
        textNode(
          root,
          'p',
          'Henüz öğrenci kaydı yok.',
        ),
      )
    }

    section.appendChild(list)
    host.replaceChildren(section)
    if (expandedManagementId) {
      section.querySelector('[aria-expanded="true"]')?.focus?.()
    }
  }

  render()

  return Object.freeze({
    render,
    destroy() {
      if (destroyed) return
      destroyed = true
      host.replaceChildren()
    },
  })
}
