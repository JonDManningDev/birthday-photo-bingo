import {useLayoutEffect, useRef, useState, type ComponentProps} from 'react'

export function openHostControls() {
  window.location.hash = 'view=host'
}

export function resetGameRoute() {
  history.replaceState(null, '', window.location.pathname + window.location.search)
}

export function detailHref(id: string) {
  return '#space=' + encodeURIComponent(id)
}

export function uploadHref(id: string) {
  return detailHref(id) + '&view=upload'
}

function currentRoute() {
  const hash = new URLSearchParams(window.location.hash.slice(1))
  const view = hash.get('view')
  return {host: view === 'host', leaderboard: view === 'leaderboard', spaceId: view === 'leaderboard' || view === 'host' ? null : hash.get('space'), picker: view === 'upload'}
}

export function useGameNavigation(signedIn = false) {
  const [route, setRoute] = useState(currentRoute)
  const boardHref = window.location.pathname + window.location.search

  useLayoutEffect(() => {
    const followHistory = () => {
      const next = currentRoute()
      if (next.spaceId && !history.state?.boardRoute) {
        // A shared challenge or picker link gets the same parent destinations as a board visit.
        history.replaceState(null, '', boardHref)
        const detail = detailHref(next.spaceId)
        history.pushState({boardRoute: true}, '', detail)
        if (next.picker) history.pushState({boardRoute: true}, '', detail + '&view=upload')
      }
      setRoute(next)
    }
    followHistory()
    window.addEventListener('popstate', followHistory)
    window.addEventListener('hashchange', followHistory)
    return () => {
      window.removeEventListener('popstate', followHistory)
      window.removeEventListener('hashchange', followHistory)
    }
  }, [boardHref])

  const wasSignedIn = useRef(signedIn)
  useLayoutEffect(() => {
    if (wasSignedIn.current && !signedIn && route.host) {
      history.replaceState(null, '', boardHref)
      setRoute(currentRoute())
    }
    wasSignedIn.current = signedIn
  }, [signedIn, route.host, boardHref])

  function open(href: string) {
    // A resumed draft still has a detail page between the picker and the board.
    const target = new URLSearchParams(href.slice(1))
    const space = target.get('space')
    if (space && target.get('view') === 'upload' && !route.spaceId) {
      history.pushState({boardRoute: true}, '', detailHref(space))
    }
    history.pushState({boardRoute: true}, '', href)
    setRoute(currentRoute())
  }

  function returnToBoard() {
    if (route.leaderboard || route.host) open(boardHref)
    else if (route.spaceId) history.go(route.picker ? -2 : -1)
  }

  return {route, boardHref, open, returnToBoard, returnToDetail: () => history.back()}
}

export function RouteLink({href, navigate, ...props}: Omit<ComponentProps<'a'>, 'onClick' | 'href'> & {
  href: string, navigate: (href: string) => void,
}) {
  return <a {...props} href={href} onClick={event => {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    navigate(href)
  }} />
}

export type GameNavigation = ReturnType<typeof useGameNavigation>
