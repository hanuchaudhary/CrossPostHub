import { useEffect, type RefObject } from 'react'
import { checkSeam, Stopped, type Act, type Script } from './act'
import type { Layout } from './looks'
import type { Point, Target } from './measure'
import type { Play, StageProps } from './stage'
import { isDev } from './util'

interface StageLoop<S> {
  still: boolean
  script: Script<S> | undefined
  makeAct: (signal: AbortSignal) => Act<S>
  play: Play
  layout: Layout
  initial: S
  cursor: StageProps<S>['cursor']
  rootRef: RefObject<HTMLDivElement | null>
  fitRef: RefObject<HTMLDivElement | null>
  cursorRef: RefObject<HTMLDivElement | null>
  pos: RefObject<Point>
  stateRef: RefObject<S>
  autoRef: RefObject<((p: Point) => void) | null>
  /** When the cursor last did something. */
  active: RefObject<number>
  /** When this loop began, whether the cursor has moved, and how long it waits first. */
  loopAt: RefObject<number>
  moved: RefObject<boolean>
  firstMove: RefObject<number | null>
  resetScene: () => void
  resetStage: (glide?: boolean) => void
  cancelReset: () => void
  resolve: (t: Target) => Point
  place: (p: Point) => void
  restAt: () => Target
}

/** Runs the script while the stage is on screen, and manages the idle cursor. */
export function useStageLoop<S extends object>({
  still, script, makeAct, play, layout, initial, cursor,
  rootRef, fitRef, cursorRef, pos, stateRef, autoRef, active, loopAt, moved, firstMove,
  resetScene, resetStage, cancelReset, resolve, place, restAt,
}: StageLoop<S>) {
  // Run the loop only while the stage is on screen and the tab is visible.
  useEffect(() => {
    const stage = rootRef.current!
    if (still || !script) {
      resetStage()
      stage.removeAttribute('data-offscreen')
      return cancelReset
    }
    // Cleanup only releases resources; it never schedules another reset.
    resetStage()
    const root = fitRef.current!
    let ctrl: AbortController | null = null
    let onScreen = false
    let hovering = false
    let done = false

    // Idle: a cursor waiting to start reads as a stuck one, so before its
    // first move it steps out of the shot. Once it has acted, resting to
    // watch the result is part of the story: only a long stillness fades it,
    // and never while it holds a press or rests on what it hovers.
    const idle = cursor?.idle ?? 4000
    const LEAD = 1200
    let idleTimer = 0
    let revealTimer = 0
    const watchIdle = () => {
      window.clearInterval(idleTimer)
      if (!cursor || idle === false) return
      active.current = performance.now()
      idleTimer = window.setInterval(() => {
        const el = cursorRef.current
        if (!el) return
        const now = performance.now()
        if (!moved.current) {
          // Later loops know when it moves and handle it in beginLoop
          if (firstMove.current === null && now - active.current > LEAD) el.setAttribute('data-idle', '')
          return
        }
        if (el.hasAttribute('data-pressed') || rootRef.current?.querySelector('[data-hover]')) active.current = now
        else if (now - active.current > idle) el.setAttribute('data-idle', '')
      }, 150)
    }
    const beginLoop = () => {
      loopAt.current = performance.now()
      moved.current = false
      window.clearTimeout(revealTimer)
      const el = cursorRef.current
      const wait = firstMove.current
      if (idle === false || !el || wait === null || wait <= LEAD) return
      // A long opening wait: out now, back in just before the first move
      el.setAttribute('data-idle', '')
      revealTimer = window.setTimeout(() => el.removeAttribute('data-idle'), wait - 400)
    }
    const unwatchIdle = () => {
      window.clearInterval(idleTimer)
      window.clearTimeout(revealTimer)
      loopAt.current = 0
      cursorRef.current?.removeAttribute('data-idle')
    }
    const finishIdle = () => {
      window.clearInterval(idleTimer)
      window.clearTimeout(revealTimer)
      // A completed once scene cannot move again. Keep a hovered/pressed
      // cursor visible, or finish its existing idle delay with one timeout.
      // There is no reason to poll the held ending forever.
      const el = cursorRef.current
      const held = () => el?.hasAttribute('data-pressed') || stage.querySelector('[data-hover]')
      if (!cursor || idle === false || !el || el.hasAttribute('data-idle') || held()) return
      const delay = (moved.current ? idle : LEAD) - (performance.now() - active.current)
      revealTimer = window.setTimeout(() => {
        if (!held()) el.setAttribute('data-idle', '')
      }, Math.max(0, delay))
    }

    const start = () => {
      if (ctrl || done || !onScreen || document.hidden) return
      if (play === 'hover' && !hovering) return
      cancelReset()
      if (cursor) place(resolve(restAt()))
      ctrl = new AbortController()
      const signal = ctrl.signal
      watchIdle()
      const act = makeAct(signal)
      ;(async () => {
        do {
          beginLoop()
          try {
            await script(act)
          } catch (e) {
            if (e instanceof Stopped) return
            // A real error in the script: report it once and stand the stage
            // down, so a later start() can run it again
            console.error('[stageshow] script error', e)
            ctrl = null
            unwatchIdle()
            return
          }
          if (play === 'loop' && isDev()) checkSeam(stateRef.current, initial, pos.current, cursor ? resolve(restAt()) : null)
        } while (play === 'loop' && !signal.aborted)
        // Once holds its end state for good; hover holds it until the pointer leaves.
        if (play === 'once' && !signal.aborted) {
          done = true
          finishIdle()
        }
      })()
    }
    const stop = (glide = false) => {
      unwatchIdle()
      if (!ctrl) return
      ctrl.abort()
      ctrl = null
      if (done) return
      resetScene()
      resetStage(glide)
    }

    const markOffscreen = () => stage.toggleAttribute('data-offscreen', !onScreen || document.hidden)
    markOffscreen()
    const io = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting
      // Off screen its CSS animations pause too, so nothing runs out of view
      markOffscreen()
      onScreen ? start() : stop()
    })
    io.observe(root)
    const onVisibility = () => {
      markOffscreen()
      document.hidden ? stop() : start()
    }
    document.addEventListener('visibilitychange', onVisibility)
    const enter = () => {
      hovering = true
      start()
    }
    const leave = () => {
      hovering = false
      stop(true)
    }
    if (play === 'hover') {
      root.addEventListener('pointerenter', enter)
      root.addEventListener('pointerleave', leave)
    }
    return () => {
      io.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      root.removeEventListener('pointerenter', enter)
      root.removeEventListener('pointerleave', leave)
      unwatchIdle()
      ctrl?.abort()
      ctrl = null
      autoRef.current = null
      cancelReset()
    }
  }, [still, script, makeAct, play, layout]) // eslint-disable-line react-hooks/exhaustive-deps
}
