import { useLayoutEffect, useState } from 'react'
import { Check, Monitor, Moon, RotateCcw, Sun } from 'lucide-react'
import { toast } from 'sonner'
import { hexColor, preferences } from '../../packages/contracts'
import { Action, Button, Checkbox, Form, Input, Option, Select } from '../../packages/ui'
import { accents, selectedColor } from '../../packages/ui/accent'
import { api, refresh, run, usePreview, useWorkspace, type AppearancePrefs } from './store'

const modes = { Light: Sun, Dark: Moon, System: Monitor }

export function Appearance() {
  const { prefs } = useWorkspace()
  const preview = usePreview((s) => s.appearance)
  const current = preview ?? prefs
  const mono = current.accent === 'Mono'
  const color = selectedColor(current)
  const preset = Object.entries(accents).find(([, value]) => value === color)?.[0]
  const [hex, edit] = useState<string | null>(null)
  const invalid = hex !== null && !hexColor.safeParse('#' + hex.replace(/^#/, '')).success
  const [saving, setSaving] = useState(false)

  // Only preview appearance fields; workspace refreshes can still update everything else.
  function change(patch: Partial<AppearancePrefs>) {
    const { theme, accent, accentColor, density, typeface, coloredIcons } = current
    usePreview.setState({
      appearance: { theme, accent, accentColor, density, typeface, coloredIcons, ...patch },
    })
  }
  useLayoutEffect(() => () => usePreview.setState({ appearance: null }), [])

  function choose(value: string, monochrome = false) {
    edit(null)
    change({
      accent: monochrome ? 'Mono' : 'Forest',
      accentColor: value === accents.Forest ? undefined : value,
    })
  }

  return (
    <Form
      className="stack appearance"
      onSubmit={(e) => {
        e.preventDefault()
        if (invalid || saving) return
        setSaving(true)
        run(
          api
            .configure({ prefs: { ...prefs, ...preview } })
            .then(refresh)
            .then(() => toast.success('Appearance saved'))
            .finally(() => setSaving(false)),
        )
      }}
    >
      <h3>Appearance</h3>
      <div className="themeChoices" role="group" aria-label="Theme">
        {['Color', 'Monochrome'].map((name) => {
          const neutral = name === 'Monochrome'
          const selected = neutral === mono
          return (
            <Action
              key={name}
              className="themeChoice"
              aria-pressed={selected}
              onClick={() => choose(color, neutral)}
            >
              <span className="themeSample" aria-hidden="true">
                <span />
                <span />
              </span>
              <span className="row between">
                {name}
                {selected && <Check size={16} />}
              </span>
            </Action>
          )
        })}
      </div>
      <div className="modeChoices" role="group" aria-label="Mode">
        {preferences.shape.theme.options.map((theme) => {
          const Icon = modes[theme]
          return (
            <Button
              key={theme}
              type="button"
              variant="ghost"
              size="sm"
              aria-pressed={current.theme === theme}
              onClick={() => change({ theme })}
            >
              <Icon size={15} />
              {theme}
            </Button>
          )
        })}
      </div>
      {!mono && (
        <div className="accentEditor">
          <div className="row between">
            <strong className="row">
              Accent color <small>{preset ?? 'Custom'}</small>
            </strong>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              aria-label="Reset to Forest"
              onClick={() => choose(accents.Forest)}
            >
              <RotateCcw size={14} /> Reset
            </Button>
          </div>
          <div className="row wrap between">
            <div className="swatches" role="group" aria-label="Preset colors">
              {Object.entries(accents).map(([name, value]) => (
                <Action
                  key={name}
                  title={name}
                  aria-label={name}
                  aria-pressed={preset === name}
                  onClick={() => choose(value)}
                >
                  <span style={{ backgroundColor: value }} />
                </Action>
              ))}
            </div>
            <div className="row customColor">
              <Input
                type="color"
                aria-label="Custom accent color"
                value={color}
                onChange={(e) => choose(e.target.value)}
              />
              <Input
                aria-label="Accent HEX"
                aria-invalid={invalid}
                aria-describedby="accent-help"
                spellCheck={false}
                value={hex ?? color.toUpperCase()}
                onChange={(e) => {
                  const raw = e.target.value.trim()
                  const value = '#' + raw.replace(/^#/, '')
                  if (hexColor.safeParse(value).success) choose(value.toLowerCase())
                  edit(raw)
                }}
                onBlur={() => {
                  if (!invalid) edit(null)
                }}
              />
            </div>
          </div>
          <small id="accent-help" className={invalid ? 'formError' : undefined}>
            {invalid
              ? 'Enter six hex digits, for example #08704E.'
              : 'Shades adjust automatically for contrast in light and dark modes.'}
          </small>
        </div>
      )}
      <div className="row">
        {(['density', 'typeface'] as const).map((k) => (
          <label className="grow capitalize" key={k}>
            {k}
            <Select
              aria-label={k}
              value={current[k]}
              onValueChange={(choice) => change({ [k]: choice })}
            >
              {preferences.shape[k].removeDefault().options.map((o) => (
                <Option key={o}>{o}</Option>
              ))}
            </Select>
          </label>
        ))}
      </div>
      <label className="row">
        <Checkbox
          checked={!mono && !!current.coloredIcons}
          disabled={mono}
          onChange={(e) => change({ coloredIcons: e.target.checked })}
        />
        Use object colors for icons
      </label>
      <div className="row end appearanceFooter">
        <Button disabled={saving || invalid}>Save appearance</Button>
      </div>
    </Form>
  )
}
