import { createContext, useContext } from 'react'

/** Opens the ⌘K search palette (from the TopBar's search button). */
export const SearchContext = createContext<() => void>(() => {})

export const useOpenSearch = (): (() => void) => useContext(SearchContext)
