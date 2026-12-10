// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { App } from './App'

test('displays the app name', () => {
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Birthday Photo Bingo' }).textContent).toBe('Birthday Photo Bingo')
})
