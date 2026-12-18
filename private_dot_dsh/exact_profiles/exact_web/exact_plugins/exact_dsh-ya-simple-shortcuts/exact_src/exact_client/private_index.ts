/**
 * Browser half for the DSH WebUI gap shortcuts.
 *
 * The official @deepseek-ai/dsh-client-shortcuts system (ctx.shortcuts)
 * covers new session, session search, and other core actions. This plugin
 * contributes the actions the official system is missing:
 *
 * - Alt+A: cycle permission/access mode
 * - Alt+X: start a new session
 * - Alt+Up/Down: page the conversation between user messages
 * - Alt+Left/Right: cycle reasoning effort
 * - Ctrl+Up/Down: a tap jumps to the previous/next Project's first visible
 *   Session (no wrap, collapsed Projects skipped); holding the key steps
 *   through visible Session rows one at a time, without a Project jump first
 * - Enter/Escape: allow/reject the pending approval card, wherever focus is
 *   (the official card only listens from inside itself)
 *
 * These are registered as fixed inputs (registerFixed + observeFixedInput)
 * so they appear in the shortcut cheatsheet and participate in conflict
 * validation. Fixed inputs are required for arrow keys and Alt+A because
 * the official system reserves them from configurable commands, and Alt+X
 * because the official web default (Ctrl+Alt+N) is refused on Linux.
 *
 * Tab/Shift+Tab preset cycling stays as a local DOM handler: the official
 * system reserves Tab for focus navigation, so it cannot be registered
 * without breaking focus traversal. The handler is capture-phase and only
 * fires inside the composer, so it does not conflict with official
 * shortcut dispatch (which is bubble-phase and has no Tab binding).
 *
 * Fixed ids must not reuse an official command id: registerFixed throws on a
 * duplicate id, and that throw aborts every later registration in this
 * effect, which silently kills all of these shortcuts.
 */

interface ModelEffort {
  id: string
}

interface ModelInfo {
  id: string
  reasoning?: {
    efforts?: readonly ModelEffort[]
  }
}

interface ModelGroup {
  id: string
  models?: readonly ModelInfo[]
}

interface ModelDirectoryState {
  current: {
    provider: string
    model: string
    reasoningEffort?: string
  } | null
  groups?: readonly ModelGroup[]
}

interface ModelDirectory {
  store: {
    getSnapshot(): ModelDirectoryState
  }
  select(selection: {
    provider: string
    model: string
    reasoningEffort?: string
  }): Promise<void>
}

interface SessionSummaryRow {
  id: string
  parentId?: string
  origin?: string
  blank?: boolean
  updatedAt?: number
  retainedBy?: Readonly<Record<string, number>>
}

interface SessionListSnapshot {
  current?: string | null
  ids?: readonly string[]
  byId?: Readonly<Record<string, SessionSummaryRow>>
}

interface WorkspaceRow {
  workspaceId: string
  path: string
  title: string
  sessionIds: readonly string[]
}

interface WorkspaceListSnapshot {
  items?: readonly WorkspaceRow[]
  archivedSessionIds: readonly string[]
  pinnedSessionIds?: readonly string[]
}

interface ShortcutGesture {
  code: string
  control: boolean
  alt: boolean
  shift: boolean
  meta: boolean
  repeat: boolean
  composing: boolean
  defaultPrevented: boolean
}

interface ShortcutContext {
  region: 'page' | 'editable' | 'terminal'
  modal: string | null
  target: Element | null
}

type ShortcutFixedInput =
  | { type: 'keydown'; gesture: ShortcutGesture; context: ShortcutContext; consume(): void }
  | { type: 'reset' }

interface ShortcutFixedCommand {
  id: string
  label: () => string
  keys: readonly string[]
  bindings: readonly { code: string; modifiers: readonly string[] }[]
  group: 'application' | 'input' | 'menus' | 'approval'
}

interface Shortcuts {
  registerFixed(command: ShortcutFixedCommand): () => void
  observeFixedInput(listener: (input: ShortcutFixedInput) => void): () => void
}

interface ShortcutScope {
  shortcuts: Shortcuts
  sessions: {
    list: {
      getSnapshot(): SessionListSnapshot
    }
  }
  modelDirectories?: {
    directoryFor(sessionId: string): ModelDirectory
  }
  workspaces?: {
    list: {
      getSnapshot(): WorkspaceListSnapshot
    }
  }
  uiWorkspace?: {
    startSession(workspaceId?: string): void
    openSession(sessionId: string): void
  }
  effect(callback: () => void | (() => void), name?: string): unknown
}

interface ClientContext {
  inject(
    services: readonly string[],
    callback: (scope: ShortcutScope) => void,
  ): unknown
}

export const name = 'dsh-ya-simple-shortcuts'

export const inject = [
  'shortcuts',
  'sessions',
  'modelDirectories',
  'uiWorkspace',
  'workspaces',
] as const

const DEEPSEEK_MODEL = { provider: 'magpie', model: 'auto/deepseek-v4.1-flash' }
const ASTRA_MODEL = { provider: 'magpie-responses', model: 'auto/gpt-6.3-astra' }

const COMPOSER_INPUT_SELECTOR = [
  '[data-composer-input]',
  '[data-input-scroll] textarea',
  'textarea[data-phase]',
  '[contenteditable="true"]',
  '[contenteditable][data-phase]',
].join(', ')

const ACCESS_MODE_ARIA_PREFIXES = ['访问模式', 'Access mode']

const APPROVAL_CARD_SELECTOR = '[data-approval-key]'
const QUESTION_CARD_SELECTOR = '[data-question-key]'
const QUESTION_OPTION_SELECTOR = '[data-option-row] button[role="radio"], [data-option-row] button[role="checkbox"]'
/** Surfaces that own Enter/Escape themselves: a text field, a menu, a modal. */
const APPROVAL_KEY_EXCLUSIONS = [
  'input, textarea, select, [contenteditable="true"], [contenteditable=""]',
  '[role="dialog"], [role="menu"], [role="listbox"]',
  '[data-shortcut-modal], [inert], iframe, .xterm',
].join(', ')

function flatModelList(groups: readonly ModelGroup[]): Array<{ provider: string; model: ModelInfo }> {
  const flat: Array<{ provider: string; model: ModelInfo }> = []
  for (const group of groups) {
    if (group.models === undefined) continue
    for (const model of group.models) flat.push({ provider: group.id, model })
  }
  return flat
}

function cycleEffort(scope: ShortcutScope, direction: number): void {
  const sessionId = currentSessionId(scope)
  if (sessionId === undefined) return

  let directory: ModelDirectory
  try {
    if (scope.modelDirectories === undefined) return
    directory = scope.modelDirectories.directoryFor(sessionId)
  } catch {
    return
  }

  const snapshot = directory.store.getSnapshot()
  const current = snapshot.current
  if (current === null) return

  const entry = flatModelList(snapshot.groups ?? []).find((item) => (
    item.provider === current.provider && item.model.id === current.model
  ))
  const efforts = entry?.model.reasoning?.efforts
  if (efforts === undefined || efforts.length === 0) return

  const choices: Array<string | undefined> = [undefined, ...efforts.map((effort) => effort.id)]
  let index = choices.findIndex((effort) => effort === current.reasoningEffort)
  if (index < 0) index = 0
  const next = choices[(index + direction + choices.length) % choices.length]
  const selection: { provider: string; model: string; reasoningEffort?: string } = {
    provider: current.provider,
    model: current.model,
  }
  if (next !== undefined) selection.reasoningEffort = next

  try {
    void directory.select(selection).catch(() => {})
  } catch {
    // The directory can disappear while a session is being switched.
  }
}

function modelEfforts(
  groups: readonly ModelGroup[] | undefined,
  target: { provider: string; model: string },
): readonly ModelEffort[] {
  const group = groups?.find((item) => item.id === target.provider)
  const model = group?.models?.find((item) => item.id === target.model)
  return model?.reasoning?.efforts ?? []
}

function selectModel(scope: ShortcutScope, target: { provider: string; model: string }): void {
  const sessionId = currentSessionId(scope)
  if (sessionId === undefined) return
  try {
    if (scope.modelDirectories === undefined) return
    const directory = scope.modelDirectories.directoryFor(sessionId)
    const snapshot = directory.store.getSnapshot()
    const current = snapshot.current
    // Re-picking the current route is a no-op in the UI's menu; selecting it
    // again without an effort would reset the reasoning level to the default.
    if (current?.provider === target.provider && current.model === target.model) return
    // Carry the level across a switch when the target advertises it, so the
    // button keeps the reasoning strength instead of falling back to default.
    const effort = current?.reasoningEffort
    const carries = effort !== undefined
      && modelEfforts(snapshot.groups, target).some((item) => item.id === effort)
    void directory.select(carries ? { ...target, reasoningEffort: effort } : target).catch(() => {})
  } catch {
    // The directory can disappear while a session is being switched.
  }
}

function currentSessionId(scope: ShortcutScope): string | undefined {
  const snapshot = scope.sessions.list.getSnapshot()
  const byId = snapshot.byId ?? {}
  let row = Object.values(byId).find((item) => (item.retainedBy?.mainView ?? 0) > 0)
  const seen = new Set<string>()
  while (row !== undefined
    && (row.origin === 'subagent' || row.origin === 'side')
    && row.parentId !== undefined
    && !seen.has(row.id)) {
    seen.add(row.id)
    row = byId[row.parentId]
  }
  return row?.id ?? snapshot.current ?? undefined
}

/**
 * The Session the shortcut is logically standing on, including a Session it
 * just opened whose main-view retention has not reached the snapshot yet, so
 * fast held-key repeats advance from the landing row instead of the old one.
 */
const PENDING_OPEN_TTL_MS = 2500
let pendingOpen: { observed: string | undefined; to: string; since: number } | undefined

function standingSessionId(scope: ShortcutScope): string | undefined {
  const snapshot = currentSessionId(scope)
  if (pendingOpen !== undefined) {
    if (snapshot !== pendingOpen.observed || Date.now() - pendingOpen.since > PENDING_OPEN_TTL_MS) {
      pendingOpen = undefined
    }
    else return pendingOpen.to
  }
  return snapshot
}

interface VisibleProject {
  key: string
  sessions: string[]
}

interface VisibleTree {
  projects: VisibleProject[]
  rows: string[]
}

function isShown(row: HTMLElement): boolean {
  return !row.hasAttribute('hidden') && row.getClientRects().length > 0
}

/** Rendered sidebar trees: visible Project headers and Session rows in DOM order. */
function sidebarTrees(): VisibleTree[] {
  const trees: VisibleTree[] = []
  for (const tree of document.querySelectorAll<HTMLElement>('[role="tree"]')) {
    const projects: VisibleProject[] = []
    const rows: string[] = []
    let current: VisibleProject | undefined
    for (const row of tree.querySelectorAll<HTMLElement>('[data-row-key]')) {
      if (!isShown(row)) continue
      const rowKey = row.dataset.rowKey ?? ''
      if (rowKey.startsWith('workspace:')) {
        const key = rowKey.slice('workspace:'.length)
        if (projects.some((project) => project.key === key)) {
          current = undefined
          continue
        }
        current = { key, sessions: [] }
        projects.push(current)
      } else if (rowKey.startsWith('session:')) {
        const id = rowKey.slice('session:'.length)
        if (rows.includes(id)) continue
        rows.push(id)
        current?.sessions.push(id)
      }
    }
    if (rows.length > 0) trees.push({ projects, rows })
  }
  return trees
}

/** The sidebar's rendered tree; a Project list when grouped, else a flat list. */
function sidebarTree(): VisibleTree | undefined {
  const trees = sidebarTrees()
  return trees.find((tree) => tree.projects.length > 0) ?? trees[0]
}

function projectKeyOf(scope: ShortcutScope, sessionId: string): string {
  const items = scope.workspaces?.list.getSnapshot().items ?? []
  const owning = items.find((workspace) => workspace.sessionIds.includes(sessionId))
  return owning?.workspaceId ?? ''
}

function openSession(scope: ShortcutScope, target: string, current: string | undefined): boolean {
  if (scope.uiWorkspace === undefined || target === current) return false
  try {
    pendingOpen = { observed: currentSessionId(scope), to: target, since: Date.now() }
    scope.uiWorkspace.openSession(target)
    return true
  } catch {
    pendingOpen = undefined
    return false
  }
}

function switchProject(scope: ShortcutScope, direction: number): boolean {
  const tree = sidebarTree()
  if (tree === undefined) return false
  if (tree.projects.length === 0) return stepVisibleSession(scope, tree, direction)

  const stops = tree.projects
    .map((project, at) => ({ at, project }))
    .filter((entry) => entry.project.sessions.length > 0)
  if (stops.length === 0) return false

  const current = standingSessionId(scope)
  let from = tree.projects.findIndex((project) => current !== undefined && project.sessions.includes(current))
  if (from < 0 && current !== undefined) {
    const key = projectKeyOf(scope, current)
    from = tree.projects.findIndex((project) => project.key === key)
  }
  const stop = from < 0
    ? (direction > 0 ? stops[0] : stops[stops.length - 1])
    : (direction > 0
      ? stops.find((entry) => entry.at > from)
      : [...stops].reverse().find((entry) => entry.at < from))
  const target = stop?.project.sessions[0]
  return target === undefined ? false : openSession(scope, target, current)
}

function stepVisibleSession(scope: ShortcutScope, tree: VisibleTree, direction: number): boolean {
  const current = standingSessionId(scope)
  if (current === undefined) return false
  const at = tree.rows.indexOf(current)
  if (at < 0) return false
  const target = tree.rows[at + direction]
  return target === undefined ? false : openSession(scope, target, current)
}

function approvalCard(): HTMLElement | null {
  const cards = document.querySelectorAll<HTMLElement>(APPROVAL_CARD_SELECTOR)
  return cards.item(cards.length - 1)
}

function questionCard(): HTMLElement | null {
  const cards = document.querySelectorAll<HTMLElement>(QUESTION_CARD_SELECTOR)
  return cards.item(cards.length - 1)
}

function questionSubmit(card: HTMLElement): HTMLButtonElement | null {
  const buttons = Array.from(card.querySelectorAll<HTMLButtonElement>('button'))
    .filter((button) => !button.disabled && button.getAttribute('aria-haspopup') === null)
  return buttons.find((button) => {
    const role = button.getAttribute('role')
    return role !== 'radio' && role !== 'checkbox' && button.closest('[data-option-row]') === null
      && /^(\u63d0\u4ea4|\u786e\u8ba4|\u4e0b\u4e00\u9898|submit|next|continue)/i.test(button.textContent?.trim() ?? '')
  }) ?? null
}

function questionTargets(card: HTMLElement): HTMLElement[] {
  const options = Array.from(card.querySelectorAll<HTMLElement>(QUESTION_OPTION_SELECTOR))
    .filter((button) => !button.hasAttribute('disabled'))
  const submit = questionSubmit(card)
  return submit === null ? options : [...options, submit]
}

function stepQuestion(card: HTMLElement, direction: number): boolean {
  const targets = questionTargets(card)
  if (targets.length === 0) return false
  const active = document.activeElement instanceof Element ? document.activeElement : null
  const at = active === null ? -1 : targets.indexOf(active as HTMLElement)
  const next = at < 0
    ? (direction > 0 ? targets[0] : targets[targets.length - 1])
    : targets[at + direction]
  if (next === undefined || next === active) return false
  next.focus()
  return true
}

function onQuestionKeyDown(event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229 || event.defaultPrevented || event.repeat) return
  if (event.key !== 'Enter' && event.key !== ' ') return

  const card = questionCard()
  if (card === null || card.getAttribute('aria-busy') === 'true') return
  const target = event.target instanceof Element ? event.target : null
  if (target !== null && target.closest('textarea, [contenteditable="true"]') !== null) return

  const active = document.activeElement
  if (!(active instanceof HTMLElement) || !card.contains(active) || active.hasAttribute('disabled')) return

  // Shift+Enter (short OK press) toggles an option; plain Enter/Space (long OK
  // press) confirms via the submit button, or the focused option when no
  // submit row exists (plan review).
  if (event.shiftKey) {
    const option = active.closest<HTMLElement>(QUESTION_OPTION_SELECTOR)
    if (option === null) return
    event.preventDefault()
    event.stopPropagation()
    option.click()
    return
  }

  const choice = questionSubmit(card) ?? active.closest<HTMLElement>('button')
  if (choice === null) return
  event.preventDefault()
  event.stopPropagation()
  choice.click()
}

/**
 * The official card answers Enter/Escape only from a keydown its own root
 * receives, so the documented keys die whenever focus sits elsewhere. A
 * shortcut belongs to the page: press its own buttons instead, which keeps
 * the card's decision lock and disabled states authoritative.
 */
function onApprovalKeyDown(event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229 || event.defaultPrevented || event.repeat) return
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
  if (event.key !== 'Enter' && event.key !== 'Escape') return

  const card = approvalCard()
  if (card === null || card.getAttribute('aria-busy') === 'true') return

  const target = event.target instanceof Element ? event.target : null
  const excluded = target?.closest(APPROVAL_KEY_EXCLUSIONS) ?? null
  // A text field, menu or modal keeps its own keys — except the composer,
  // which the approval card itself replaces (and blocks) while it is pending.
  if (excluded !== null && excluded.closest('[data-composer-card]') === null) return
  // Focused inside the card: its own keydown handler owns the decision.
  if (target !== null && card.contains(target)) return

  const buttons = Array.from(card.querySelectorAll<HTMLButtonElement>('button'))
    .filter((button) => button.getAttribute('aria-haspopup') === null)
  const choice = event.key === 'Enter' ? buttons[1] : buttons[0]
  if (choice === undefined || choice.disabled) return

  event.preventDefault()
  event.stopPropagation()
  choice.click()
}

function markedIndex(items: readonly HTMLElement[]): number {
  const byAria = items.findIndex((item) => (
    item.getAttribute('aria-checked') === 'true'
    || item.getAttribute('aria-selected') === 'true'
  ))
  if (byAria >= 0) return byAria

  const byClass = items.findIndex((item) => Array.from(item.classList).some((name) => (
    /selected|checked|active|current/i.test(name)
  )))
  if (byClass >= 0) return byClass

  return items.findIndex((item) => item.querySelectorAll('svg').length > 1)
}

function cycleMenu(anchor: HTMLButtonElement, direction: number, fallbackLabel: string): boolean {
  anchor.click()

  requestAnimationFrame(() => {
    const menus = document.querySelectorAll<HTMLElement>('[role="menu"], [role="listbox"]')
    const menu = menus.item(menus.length - 1)
    if (menu === null) return

    const items = Array.from(
      menu.querySelectorAll<HTMLElement>('[role="menuitem"], [role="option"]'),
    )
    if (items.length === 0) return

    let index = markedIndex(items)
    if (index < 0 && fallbackLabel !== '') {
      index = items.findIndex((item) => item.textContent?.includes(fallbackLabel) === true)
    }
    if (index < 0) index = 0
    items[(index + direction + items.length) % items.length].click()
  })
  return true
}

function accessModeButton(): HTMLButtonElement | null {
  const buttons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-composer-card] button'),
  )
  return buttons.find((button) => {
    const label = button.getAttribute('aria-label') ?? ''
    return ACCESS_MODE_ARIA_PREFIXES.some((prefix) => label.startsWith(prefix))
  }) ?? null
}

function cyclePermission(): boolean {
  const button = accessModeButton()
  if (button === null) return false

  const label = (button.getAttribute('aria-label') ?? '')
    .replace(/^[^：:]*[：:]\s*/, '')
    .trim()
  return cycleMenu(button, 1, label)
}

function scrollToUser(direction: number): void {
  const scrollport = document.querySelector<HTMLElement>('[data-conversation-scroll]')
  if (scrollport === null) return

  const scrollportRect = scrollport.getBoundingClientRect()
  const offsets = Array.from(scrollport.querySelectorAll<HTMLElement>('[data-chat-anchor-key]'))
    .filter((row) => {
      if (row.hasAttribute('hidden')) return false
      const kind = row.dataset.chatFlowKind
      return kind === 'user' || kind === 'steering'
    })
    .map((row) => {
      const rect = row.getBoundingClientRect()
      return { row, top: rect.top - scrollportRect.top }
    })
  if (offsets.length === 0) return

  const marker = 80
  const epsilon = 1
  let target: HTMLElement | undefined
  if (direction < 0) {
    let best: { row: HTMLElement; top: number } | undefined
    for (const entry of offsets) {
      if (entry.top >= marker - epsilon) continue
      if (best === undefined || entry.top > best.top) best = entry
    }
    target = best?.row
  } else {
    let best: { row: HTMLElement; top: number } | undefined
    for (const entry of offsets) {
      if (entry.top <= marker + epsilon) continue
      if (best === undefined || entry.top < best.top) best = entry
    }
    target = best?.row
  }

  let newTop: number
  if (target === undefined) {
    newTop = direction < 0 ? 0 : scrollport.scrollHeight
  } else {
    newTop = scrollport.scrollTop + target.getBoundingClientRect().top - scrollportRect.top
  }
  if (typeof scrollport.scrollTo === 'function') scrollport.scrollTo({ top: newTop })
  else scrollport.scrollTop = newTop
}

function cyclePreset(direction: number): boolean {
  const seat = document.querySelector<HTMLButtonElement>(
    '[data-slot="conversation.hero.agentPreset"] button[aria-haspopup="menu"]',
  )
  if (seat === null) return false
  return cycleMenu(seat, direction, seat.textContent?.trim() ?? '')
}

function isComposerTarget(target: EventTarget | null): boolean {
  const candidates = [
    target instanceof Element ? target : null,
    document.activeElement instanceof Element ? document.activeElement : null,
  ]
  return candidates.some((candidate) => {
    if (candidate === null) return false
    const input = candidate.closest(COMPOSER_INPUT_SELECTOR)
    return input !== null && input.closest('[data-composer-card]') !== null
  })
}

function isAltOnly(gesture: ShortcutGesture): boolean {
  return gesture.alt && !gesture.control && !gesture.shift && !gesture.meta
}

function isControlOnly(gesture: ShortcutGesture): boolean {
  return gesture.control && !gesture.alt && !gesture.shift && !gesture.meta
}

function isModelGesture(gesture: ShortcutGesture, code: string): boolean {
  return gesture.code === code
    && gesture.control && gesture.alt && gesture.shift && !gesture.meta
}

function composerInput(): HTMLElement | null {
  return document.querySelector<HTMLElement>(COMPOSER_INPUT_SELECTOR)
}

function composerEmpty(): boolean {
  const input = composerInput()
  if (input === null) return false
  if (input instanceof HTMLTextAreaElement) return input.value.trim().length === 0
  return (input.textContent ?? '').trim().length === 0
}

function toggleLatestStepProcess(): boolean {
  const groups = document.querySelectorAll<HTMLElement>('[data-step-process]')
  const latest = groups.item(groups.length - 1)
  if (latest === null) return false
  const button = latest.querySelector<HTMLButtonElement>('button[aria-expanded][data-process-activity]')
  if (button === null) return false
  button.click()
  return true
}

function focusComposer(): boolean {
  if (approvalCard() !== null || questionCard() !== null) return false
  for (const input of document.querySelectorAll<HTMLElement>(COMPOSER_INPUT_SELECTOR)) {
    if (input.getAttribute('contenteditable') !== 'true') continue
    if (input.closest('[data-composer-card]') === null) continue
    try {
      input.focus({ preventScroll: true })
    } catch {
      return false
    }
    return document.activeElement === input
  }
  return false
}

function isEditableTarget(target: EventTarget | null): boolean {
  const element = target instanceof Element
    ? target
    : document.activeElement instanceof Element ? document.activeElement : null
  return element?.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]') != null
}

function queuePresent(): boolean {
  return document.querySelector('[data-queue-dock]') !== null
}

function onCtrlEnterToggle(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || !event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return
  if (event.isComposing || event.keyCode === 229 || event.defaultPrevented) return
  if (!isEditableTarget(event.target)) {
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) focusComposer()
    return
  }
  // A queued draft owns Ctrl+Enter: leave it to the composer's steering path.
  if (event.repeat || !composerEmpty() || queuePresent()) return
  if (toggleLatestStepProcess()) {
    event.preventDefault()
    event.stopPropagation()
  }
}

function startSession(scope: ShortcutScope): boolean {
  if (scope.uiWorkspace === undefined) return false
  try {
    scope.uiWorkspace.startSession()
    return true
  } catch {
    return false
  }
}

interface GapShortcutStatus {
  fixed: string[]
  last: string
  calls: number
}

declare global {
  var __dshGapShortcuts: GapShortcutStatus | undefined
}

function status(): GapShortcutStatus {
  return globalThis.__dshGapShortcuts
    ?? (globalThis.__dshGapShortcuts = { fixed: [], last: '', calls: 0 })
}

/**
 * Tap and hold share Ctrl+↑/↓: a press released before HOLD_DELAY_MS is a
 * tap and jumps to the adjacent Project's first visible Session; holding
 * steps one visible Session row at HOLD_STEP_INTERVAL_MS without a Project
 * jump first. Timer-driven because OS key repeat is both late and too fast
 * to stop on one row.
 */
const HOLD_DELAY_MS = 300
const HOLD_STEP_INTERVAL_MS = 300

interface HoldPress {
  code: string
  direction: number
  delay: ReturnType<typeof setTimeout> | undefined
  repeat: ReturnType<typeof setInterval> | undefined
  stepping: boolean
  held: boolean
}
let holdPress: HoldPress | undefined

function stopHold(): void {
  if (holdPress === undefined) return
  if (holdPress.delay !== undefined) clearTimeout(holdPress.delay)
  if (holdPress.repeat !== undefined) clearInterval(holdPress.repeat)
  holdPress = undefined
}

function stepHeldSession(scope: ShortcutScope, direction: number): void {
  const tree = sidebarTree()
  if (tree !== undefined) stepVisibleSession(scope, tree, direction)
}

function startHold(scope: ShortcutScope, code: string, direction: number): void {
  stopHold()
  const press: HoldPress = {
    code, direction, delay: undefined, repeat: undefined, stepping: false, held: false,
  }
  holdPress = press
  press.delay = setTimeout(() => {
    press.delay = undefined
    if (holdPress !== press) return
    press.stepping = true
    stepHeldSession(scope, direction)
    press.repeat = setInterval(() => {
      if (holdPress === press) stepHeldSession(scope, direction)
    }, HOLD_STEP_INTERVAL_MS)
  }, HOLD_DELAY_MS)
}

function isModifierCode(code: string): boolean {
  return code.startsWith('Control') || code.startsWith('Alt')
    || code.startsWith('Shift') || code.startsWith('Meta')
}

function releaseHold(scope: ShortcutScope, code: string): void {
  const press = holdPress
  if (press === undefined) return
  if (code !== press.code && !isModifierCode(code)) return
  stopHold()
  if (!press.stepping && !press.held) switchProject(scope, press.direction)
}

function onFixedInput(scope: ShortcutScope, input: ShortcutFixedInput): void {
  if (input.type === 'reset') return
  const { gesture, context } = input
  status().calls += 1
  status().last = gesture.code
  if (gesture.defaultPrevented || gesture.composing) return
  if (context.modal !== null || context.region === 'terminal') return

  if (isControlOnly(gesture) && (gesture.code === 'ArrowUp' || gesture.code === 'ArrowDown')) {
    const question = questionCard()
    if (question !== null) {
      if (!gesture.repeat) stepQuestion(question, gesture.code === 'ArrowUp' ? -1 : 1)
      input.consume()
      return
    }
    input.consume()
    if (gesture.repeat) {
      if (holdPress?.code === gesture.code) holdPress.held = true
    } else {
      startHold(scope, gesture.code, gesture.code === 'ArrowUp' ? -1 : 1)
    }
    return
  }

  if (gesture.repeat) return

  if (isModelGesture(gesture, 'KeyY')) {
    input.consume()
    selectModel(scope, DEEPSEEK_MODEL)
    return
  }
  if (isModelGesture(gesture, 'KeyN')) {
    input.consume()
    selectModel(scope, ASTRA_MODEL)
    return
  }

  if (!isAltOnly(gesture)) return

  if (gesture.code === 'KeyA') {
    if (cyclePermission()) input.consume()
  } else if (gesture.code === 'KeyX') {
    if (startSession(scope)) input.consume()
  } else if (gesture.code === 'ArrowUp') {
    input.consume()
    scrollToUser(-1)
  } else if (gesture.code === 'ArrowDown') {
    input.consume()
    scrollToUser(1)
  } else if (gesture.code === 'ArrowLeft') {
    input.consume()
    cycleEffort(scope, -1)
  } else if (gesture.code === 'ArrowRight') {
    input.consume()
    cycleEffort(scope, 1)
  }
}

function onKeyDown(scope: ShortcutScope, event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229) return
  if (!event.repeat) stopHold()
  if (event.repeat) return

  const key = (event.key || event.code).toLowerCase()

  if (key === 'tab' && isComposerTarget(event.target)) {
    if (cyclePreset(event.shiftKey ? -1 : 1)) event.preventDefault()
  }
}

function onKeyUp(scope: ShortcutScope, event: KeyboardEvent): void {
  releaseHold(scope, event.code ?? '')
}

export function apply(ctx: ClientContext): void {
  ctx.inject(inject, (scope) => {
    scope.effect(() => {
      const fixed = (id: string, label: string, keys: string[], bindings: ShortcutFixedCommand['bindings']): (() => void) => {
        const dispose = scope.shortcuts.registerFixed({
          id,
          label: () => label,
          keys,
          bindings,
          group: 'application',
        })
        status().fixed.push(id)
        return dispose
      }

      const disposePermission = fixed('permission.cycle', '切换访问模式', ['Alt+A'], [
        { code: 'KeyA', modifiers: ['alt'] },
      ])
      const disposeSession = fixed('gap.session.new', '新建会话', ['Alt+X'], [
        { code: 'KeyX', modifiers: ['alt'] },
      ])
      const disposePaging = fixed('conversation.page', '按用户消息翻页', ['Alt+↑', 'Alt+↓'], [
        { code: 'ArrowUp', modifiers: ['alt'] },
        { code: 'ArrowDown', modifiers: ['alt'] },
      ])
      const disposeEffort = fixed('reasoning-effort.cycle', '切换推理强度', ['Alt+←', 'Alt+→'], [
        { code: 'ArrowLeft', modifiers: ['alt'] },
        { code: 'ArrowRight', modifiers: ['alt'] },
      ])
      const disposeSwitch = fixed('session.switch', '轻按切换项目 / 按住逐会话', ['Ctrl+↑', 'Ctrl+↓'], [
        { code: 'ArrowUp', modifiers: ['control'] },
        { code: 'ArrowDown', modifiers: ['control'] },
      ])
      const disposeDeepSeek = fixed('model.select.deepseek', '切换模型：DeepSeek V4.1 Flash', ['Ctrl+Alt+Shift+Y'], [
        { code: 'KeyY', modifiers: ['control', 'alt', 'shift'] },
      ])
      const disposeAstra = fixed('model.select.astra', '切换模型：GPT-6.3 Astra', ['Ctrl+Alt+Shift+N'], [
        { code: 'KeyN', modifiers: ['control', 'alt', 'shift'] },
      ])

      const offFixed = scope.shortcuts.observeFixedInput((input) => {
        onFixedInput(scope, input)
      })

      const handler = (event: KeyboardEvent) => onKeyDown(scope, event)
      document.addEventListener('keydown', handler, true)

      const keyUpHandler = (event: KeyboardEvent) => onKeyUp(scope, event)
      document.addEventListener('keyup', keyUpHandler, true)

      const pointerHandler = () => { stopHold() }
      document.addEventListener('pointerdown', pointerHandler, true)

      const blurHandler = () => { stopHold() }
      window.addEventListener('blur', blurHandler)

      const approvalHandler = (event: KeyboardEvent) => onApprovalKeyDown(event)
      document.addEventListener('keydown', approvalHandler, true)

      const questionHandler = (event: KeyboardEvent) => onQuestionKeyDown(event)
      document.addEventListener('keydown', questionHandler, true)

      const ctrlEnterHandler = (event: KeyboardEvent) => onCtrlEnterToggle(event)
      document.addEventListener('keydown', ctrlEnterHandler, true)

      return () => {
        stopHold()
        disposePermission()
        disposeSession()
        disposePaging()
        disposeEffort()
        disposeSwitch()
        disposeDeepSeek()
        disposeAstra()
        offFixed()
        document.removeEventListener('keydown', handler, true)
        document.removeEventListener('keyup', keyUpHandler, true)
        document.removeEventListener('pointerdown', pointerHandler, true)
        window.removeEventListener('blur', blurHandler)
        document.removeEventListener('keydown', approvalHandler, true)
        document.removeEventListener('keydown', questionHandler, true)
        document.removeEventListener('keydown', ctrlEnterHandler, true)
      }
    }, 'dsh-ya-simple-shortcuts: gap shortcuts')
  })
}
