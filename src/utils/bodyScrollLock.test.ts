// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest'
import { acquireBodyScrollLock } from './bodyScrollLock'

afterEach(() => {
  document.body.style.overflow = ''
})

describe('bodyScrollLock', () => {
  test('última trava restaura overflow anterior', () => {
    document.body.style.overflow = 'scroll'
    const releaseCart = acquireBodyScrollLock()
    const releaseLogin = acquireBodyScrollLock()

    expect(document.body.style.overflow).toBe('hidden')
    releaseCart()
    expect(document.body.style.overflow).toBe('hidden')
    releaseLogin()
    expect(document.body.style.overflow).toBe('scroll')
  })

  test('release repetido não altera overflow', () => {
    document.body.style.overflow = 'auto'
    const release = acquireBodyScrollLock()
    release()
    release()
    expect(document.body.style.overflow).toBe('auto')
  })
})
