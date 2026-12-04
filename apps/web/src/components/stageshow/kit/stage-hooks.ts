import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { clock } from './clock'
import type { Layout } from './looks'
import { EMPTY, sameRects, stageSpace, targetRectOf, type Rect } from './measure'
import type { StageProps } from './stage'

// The stage's measuring: how it fits its container, where its targets are,
// and when it is settled enough to let things transition.

export function useStageFit(fitRef: RefObject<HTMLDivElement | null>, width: number, compact: StageProps<object>['compact'], fillProp: boolean) {
  const [layout, setLayout] = useState<Layout>('wide')
  const [grows, setGrows] = useState(false)
  const [scale, setScale] = useState(1)
  const [inset, setInset] = useState(0)

  // Fit: pick the layout from the container width, then scale its design
  // size into it.
  useLayoutEffect(() => {
    const fit = fitRef.current
    if (!fit) return
    const measure = () => {
      const w = fit.clientWidth
      // A host that sizes the stage by something other than the screen (a
      // bento tile set by its row's height) marks a wrapper data-ss-wide to
      // keep the wide design, scaled, rather than the phone-width one
      const wide = !!fit.parentElement?.closest('[data-ss-wide]')
      const next: Layout = compact && !wide && w < compact.below ? 'compact' : 'wide'
      setLayout(next)
      // fill (or a host wrapper marked data-ss-fill) lets the stage grow past its design size, within reason
      const grow = fillProp || !!fit.parentElement?.closest('[data-ss-fill]')
      setGrows(grow)
      const dw = next === 'compact' ? compact!.width : width
      const s = Math.min(grow ? 2 : 1, w / dw)
      setScale(s)
      // A design narrower than its box (a compact layout, or a stage that has
      // stopped at its design size) sits in the middle of it, not at its left
      setInset(Math.max(0, (w - dw * s) / 2))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(fit)
    // Hosts can switch layout/fill policy without changing this box's
    // width. Observe only those attributes on its ancestors, not the scene.
    const hosts = new MutationObserver(measure)
    for (let host = fit.parentElement; host; host = host.parentElement) {
      hosts.observe(host, { attributes: true, attributeFilter: ['data-ss-wide', 'data-ss-fill'] })
    }
    return () => {
      ro.disconnect()
      hosts.disconnect()
    }
  }, [width, compact?.below, compact?.width, fillProp]) // eslint-disable-line react-hooks/exhaustive-deps

  return { layout, grows, scale, inset }
}

export function useTargetRects(rootRef: RefObject<HTMLDivElement | null>, scaleRef: RefObject<number>) {
  // Rects of every data-target, in stage pixels, refreshed after each commit.
  const [rects, setRects] = useState<Record<string, Rect>>({})
  const measureAll = useCallback(() => {
    const root = rootRef.current
    if (!root) return {}
    const out: Record<string, Rect> = {}
    const targets = root.querySelectorAll<HTMLElement>('[data-target]')
    if (!targets.length) return out
    const space = stageSpace(root, scaleRef.current)
    targets.forEach((el) => {
      out[el.dataset.target!] = targetRectOf(root, el, scaleRef.current, space)
    })
    return out
  }, [rootRef, scaleRef])
  // Something placed from rect() can itself be a target, and the two can
  // chase each other. Allow a few passes per frame, then wait for the next.
  const passes = useRef({ n: 0, frame: 0, owed: false })
  const remeasure = useCallback(() => {
    const p = passes.current
    if (!p.frame)
      p.frame = clock.layoutRaf(() => {
        p.n = 0
        p.frame = 0
        if (!p.owed) return
        p.owed = false
        const next = measureAll()
        setRects((prev) => (sameRects(prev, next) ? prev : next))
      })
    if (p.n >= 4) {
      p.owed = true
      return
    }
    p.n++
    const next = measureAll()
    setRects((prev) => (sameRects(prev, next) ? prev : next))
  }, [measureAll])
  useLayoutEffect(remeasure)
  useLayoutEffect(() => () => {
    clock.cancelLayoutRaf(passes.current.frame)
    passes.current = { n: 0, frame: 0, owed: false }
  }, [])
  // Things that slide or scale into place move after the commit that started
  // them, so measure again once they settle.
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    root.addEventListener('transitionend', remeasure)
    root.addEventListener('animationend', remeasure)
    return () => {
      root.removeEventListener('transitionend', remeasure)
      root.removeEventListener('animationend', remeasure)
    }
  }, [rootRef, remeasure])
  const rectFor = useCallback((name: string) => rects[name] ?? EMPTY, [rects])

  return { rectFor, remeasure }
}

export function useSettling(layout: Layout) {
  // Placing: until the first measurements (after fonts load) have painted,
  // and again after a wide/compact switch, nothing transitions. Otherwise
  // anything placed from rect() would visibly travel from 0,0 into place.
  const [settling, setSettling] = useState(true)
  useLayoutEffect(() => {
    setSettling(true)
    let live = true
    let frame = 0
    const release = () => {
      frame = clock.layoutRaf(() => {
        frame = clock.layoutRaf(() => live && setSettling(false))
      })
    }
    if (!document.fonts || document.fonts.status === 'loaded') release()
    else document.fonts.ready.then(() => live && release())
    return () => {
      live = false
      clock.cancelLayoutRaf(frame)
    }
  }, [layout])

  return settling
}
