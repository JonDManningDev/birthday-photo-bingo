import {useLayoutEffect, useState, type ComponentProps} from 'react'

export function detailHref(id: string) {
  return '#space=' + encodeURIComponent(id)
}

function currentRoute() {
  const hash = new URLSearchParams(window.location.hash.slice(1))
  const view = hash.get('view')
  return {leaderboard: view === 'leaderboard', spaceId: view === 'leaderboard' ? null : hash.get('space'), picker: view === 'upload'}
}

export function useGameNavigation() {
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

  function open(href: string) {
    history.pushState({boardRoute: true}, '', href)
    setRoute(currentRoute())
  }

  function returnToBoard() {
    if (route.leaderboard) open(boardHref)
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
