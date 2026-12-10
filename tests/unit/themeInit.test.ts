import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { THEME_INIT_SCRIPT } from '../../app/composables/useTheme'

// nuxt.config.ts carries a literal copy of the theme script for the browser-rendered
// pages' HTML shell (it can't import app code). Keep the two identical.
describe('theme init script', () => {
  it('nuxt.config.ts copy matches THEME_INIT_SCRIPT', () => {
    const config = readFileSync(resolve(process.cwd(), 'nuxt.config.ts'), 'utf8')
    expect(config).toContain(THEME_INIT_SCRIPT)
  })
})
