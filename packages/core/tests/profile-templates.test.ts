import { describe, expect, it } from 'vitest'
import { chooseProfileTemplate, templateBundle } from '../src/profile-templates.js'

describe('chooseProfileTemplate', () => {
  it('picks web when the plugin needs webServer', () => {
    const fit = chooseProfileTemplate(['webServer', 'sessions'])
    expect(fit.template).toBe('web')
    expect(fit.missing).toEqual([])
    expect(fit.unavailable).toEqual([])
  })

  it('defaults to sdk when nothing is injected (unload stays observable)', () => {
    expect(chooseProfileTemplate([]).template).toBe('sdk')
  })

  it('picks acp for a service only acp provides', () => {
    const fit = chooseProfileTemplate(['acpAppStartup'])
    expect(fit.template).toBe('acp')
    expect(fit.missing).toEqual([])
  })

  it('picks headless for a service only headless provides', () => {
    expect(chooseProfileTemplate(['headlessStartup']).template).toBe('headless')
  })

  it('reports a service that no template provides', () => {
    const fit = chooseProfileTemplate(['computerUse'])
    expect(fit.missing).toEqual(['computerUse'])
    expect(fit.unavailable).toEqual(['computerUse'])
  })

  it('reports a service another plugin would provide', () => {
    const fit = chooseProfileTemplate(['costMeter'])
    expect(fit.missing).toEqual(['costMeter'])
    expect(fit.unavailable).toEqual(['costMeter'])
  })

  it('honours an explicitly requested template and reports its gaps', () => {
    const fit = chooseProfileTemplate(['webServer'], 'sdk')
    expect(fit.template).toBe('sdk')
    expect(fit.missing).toEqual(['webServer'])
    expect(fit.reason).toContain('显式指定')
  })

  it('does not flag base services as missing', () => {
    const fit = chooseProfileTemplate(['sessions', 'tools', 'llm', 'fs'])
    expect(fit.missing).toEqual([])
  })

  it('picks the template with the fewest gaps when services conflict', () => {
    // web 给 webServer，acp 给 acpAppStartup；两者不能同时满足。
    const fit = chooseProfileTemplate(['webServer', 'acpAppStartup'])
    expect(['web', 'acp']).toContain(fit.template)
    expect(fit.missing).toHaveLength(1)
  })
})

describe('templateBundle', () => {
  it('maps each template to its extra bundle', () => {
    expect(templateBundle('web')).toBe('@deepseek-ai/dsh-web-app')
    expect(templateBundle('sdk')).toBe('@deepseek-ai/dsh-sdk-app')
    expect(templateBundle('sdk-minimal')).toBeUndefined()
  })
})
