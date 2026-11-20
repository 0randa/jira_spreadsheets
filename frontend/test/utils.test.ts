import { expect, it } from 'vitest'
import { errorMessage } from '@/utils'

it('errorMessage uses the Error message, else the fallback, else the string', () => {
  expect(errorMessage(new Error('boom'), 'fallback')).toBe('boom')
  expect(errorMessage('plain', 'fallback')).toBe('fallback')
  expect(errorMessage('plain')).toBe('plain')
})
