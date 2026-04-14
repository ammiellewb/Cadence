import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react'
import { getBridge, BridgeCategory } from './bridge'

interface CategoriesContextValue {
  categories: BridgeCategory[]
  setCategories: (cats: BridgeCategory[]) => void
  getColor: (name?: string | null) => string
}

const CategoriesContext = createContext<CategoriesContextValue>({
  categories: [],
  setCategories: () => {},
  getColor: () => '#8C8C8C'
})

export function CategoriesProvider({ children }: { children: ReactNode }) {
  const [categories, setCategories] = useState<BridgeCategory[]>([])

  useEffect(() => {
    getBridge().getCategories().then(setCategories)
  }, [])

  function getColor(name?: string | null): string {
    if (!name) return '#8C8C8C'
    return categories.find(c => c.name === name)?.color ?? '#8C8C8C'
  }

  return (
    <CategoriesContext.Provider value={{ categories, setCategories, getColor }}>
      {children}
    </CategoriesContext.Provider>
  )
}

export function useCategories(): CategoriesContextValue {
  return useContext(CategoriesContext)
}
